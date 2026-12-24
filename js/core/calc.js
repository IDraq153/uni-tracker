// js/core/calc.js
// Cálculos puros de notas (sin DOM ni estado): redondeo, nota necesaria en el final y en el mérito.

/** La universidad redondea la nota final al entero: desde .5 sube (12.75 → 13, 12.5 → 13, 12.49 → 12). */
export function roundFinal(value) {
  return Number.isFinite(value) ? Math.floor(value + 0.5 + 1e-9) : value;
}

/** Redondea hacia arriba a `decimals` decimales, sin que el error de coma flotante suba de más. */
export function ceilTo(value, decimals) {
  const f = 10 ** decimals;
  return Math.ceil(value * f - 1e-7) / f;
}

export const isGraded = (e) => e.status === 'calificada' && Number.isFinite(e.grade);

/**
 * Cuál de las evaluaciones pendientes es "el final": la que se llame así; si no, la de fecha
 * más lejana; si ninguna tiene fecha, la última de la lista. Devuelve la evaluación o null.
 */
export function pickFinal(evals) {
  const pending = evals.filter((e) => !isGraded(e));
  if (!pending.length) return null;
  const named = pending.filter((e) => /final/i.test(e.name ?? ''));
  // Orden estable: con la misma fecha (o sin fecha) gana la que está más abajo
  const latest = (list) => list.reduce((best, e) => ((e.date || '') >= (best.date || '') ? e : best));
  return latest(named.length ? named : pending);
}

/**
 * Nota mínima (en pasos de 0.1) en una evaluación de peso `weight` % para que la nota final
 * REDONDEADA llegue a `goal`, teniendo ya `points` puntos del resto.
 * Devuelve { state: 'secured' | 'needed' | 'unreachable', grade }.
 */
export function neededExam({ points, weight, goal }) {
  const meets = (grade) => roundFinal(points + (grade * weight) / 100) >= goal;
  if (meets(0)) return { state: 'secured', grade: 0 };
  for (let tenth = 1; tenth <= 200; tenth += 1) {
    if (meets(tenth / 10)) return { state: 'needed', grade: tenth / 10 };
  }
  return { state: 'unreachable', grade: null };
}

/**
 * Puntos ya fijos de un curso sin contar la evaluación `finalId`: lo calificado más
 * las notas supuestas de las otras pendientes (`assumed[id]`).
 */
export function pointsWithout(evals, finalId, assumed = {}) {
  return evals.reduce((total, e) => {
    if (e.id === finalId) return total;
    const grade = isGraded(e) ? e.grade : Number(assumed[e.id]) || 0;
    return total + (grade * (Number(e.weight) || 0)) / 100;
  }, 0);
}

/** Promedio ponderado por créditos: [{ credits, value }] -> número o null. */
export function weightedMean(rows) {
  const credits = rows.reduce((t, r) => t + r.credits, 0);
  return credits > 0 ? rows.reduce((t, r) => t + r.value * r.credits, 0) / credits : null;
}

/**
 * Menor nota final entera del curso elegido con la que el mérito llega a `target`.
 *  - base: ciclos anteriores [{ ppp, credits }] (se usan los 2 últimos)
 *  - others: otros cursos del ciclo [{ credits, value: nota final esperada }]
 *  - credits: créditos del curso elegido
 * Devuelve { final: 0..20 | null, merit: mérito con esa nota (o con 20 si no alcanza) }.
 */
export function neededFinalForMerit({ base, others, credits, target }) {
  const prev = base.slice(-2).map((c) => ({ credits: c.credits, value: c.ppp }));
  const cycleCredits = others.reduce((t, r) => t + r.credits, credits);
  const meritAt = (final) => weightedMean([...prev, { credits: cycleCredits, value: weightedMean([...others, { credits, value: final }]) }]);
  for (let final = 0; final <= 20; final += 1) {
    const merit = meritAt(final);
    if (merit >= target - 1e-9) return { final, merit };
  }
  return { final: null, merit: meritAt(20) };
}
