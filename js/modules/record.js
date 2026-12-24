// js/modules/record.js
// Página "Rendimiento": récord académico (PPA y PPP por ciclo), orden de mérito
// (promedio de los últimos 3 ciclos) y proyección del ciclo en curso.

import { getState, update } from '../core/store.js';
import { uid, esc, sum, round, clamp, toNumber, validateGrade, validatePositive } from '../core/utils.js';
import { icon, toast, openModal, confirmDialog, field } from '../core/ui.js';
import { cycleStats, courseStats, roundFinal } from './courses.js';
import { pageHead, lineChart } from '../core/visual.js';

const CYCLE_RE = /^\d{4}-[0-3]$/;

/** Ciclos ordenados del más antiguo al más reciente. */
function sortedCycles(record) {
  const list = [...record.cycles].sort((a, b) => a.cycle.localeCompare(b.cycle));
  // Si el último ciclo ya cerró con tus notas, su PPP y PPA se calculan con ellas
  // (el PPA = acumulado anterior y este PPP, ponderados por créditos).
  const model = list.length > 1 ? cycleModel(getState().courses) : null;
  const last = list[list.length - 1];
  if (model && model.open <= 0 && last.credits === model.credits) {
    const ppp = Math.round(model.pppAt(0) * 100) / 100;
    const before = list[list.length - 2];
    const prevCredits = sum(list.slice(0, -1), (c) => c.credits);
    const ppa = Math.round(((before.ppa * prevCredits + ppp * last.credits) / (prevCredits + last.credits)) * 100) / 100;
    list[list.length - 1] = { ...last, ppp, ppa };
  }
  return list;
}

/** Ciclos del récord ya con el último ciclo recalculado (para usar en toda la app). */
export function recordCycles(state = getState()) {
  return sortedCycles(state.record);
}

/** Cantidad de ciclos que la universidad promedia para el orden de mérito. */
export const MERIT_CYCLES = 3;

/** Promedio ponderado por créditos de los PPP de los últimos 3 ciclos (orden de mérito). */
export function meritAverage(cycles) {
  const window = cycles.slice(-MERIT_CYCLES);
  const credits = sum(window, (c) => c.credits);
  if (window.length < MERIT_CYCLES || !credits) return null;
  return { value: sum(window, (c) => c.ppp * c.credits) / credits, cycles: window, credits };
}

/** "2026-1" -> "2026-2", "2026-2" -> "2027-1" */
function nextCycle(cycle) {
  const [year, term] = cycle.split('-').map(Number);
  return term >= 2 ? `${year + 1}-1` : `${year}-${term + 1}`;
}

/** Primer nombre para los mensajes, o cadena vacía. */
export function userName(state = getState()) {
  return String(state.settings.userName ?? '').trim().split(/\s+/)[0] ?? '';
}
const withName = (state, sentence) => {
  const name = userName(state);
  return name ? `${esc(name)}, ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}` : sentence;
};

/** Ciclos seguidos (hasta el último) en los que el PPA subió. */
function risingStreak(cycles) {
  let streak = 0;
  for (let i = cycles.length - 1; i > 0 && cycles[i].ppa > cycles[i - 1].ppa; i -= 1) streak += 1;
  return streak;
}

/** Lectura en palabras del historial: tendencia, carrera vs. generales y por qué importa. */
function recordInsight(state, cycles) {
  if (cycles.length < 2) return '';
  const first = cycles[0];
  const last = cycles[cycles.length - 1];
  const streak = risingStreak(cycles);
  const lines = [];

  if (streak === cycles.length - 1) {
    lines.push(withName(state, `Tu PPA subió en todos tus ciclos: de ${first.ppa.toFixed(2)} en ${esc(first.cycle)} a ${last.ppa.toFixed(2)} hoy. Vas mejorando de forma constante, no por un ciclo suelto.`));
  } else if (streak > 0) {
    lines.push(withName(state, `Tu PPA lleva ${streak} ${streak === 1 ? 'ciclo' : 'ciclos'} seguidos subiendo y hoy está en ${last.ppa.toFixed(2)}.`));
  } else {
    lines.push(withName(state, `En ${esc(last.cycle)} tu PPA no subió. Un ciclo con PPP sobre ${last.ppa.toFixed(2)} lo vuelve a levantar.`));
  }

  const general = cycles.filter((c) => /general/i.test(c.program));
  const career = cycles.filter((c) => c.program && !/general/i.test(c.program));
  if (general.length && career.length) {
    const avg = (list) => sum(list, (c) => c.ppp * c.credits) / sum(list, (c) => c.credits);
    const diff = avg(career) - avg(general);
    if (diff > 0.3) {
      lines.push(`Desde que entraste a la carrera tu PPP promedia ${avg(career).toFixed(2)}, ${diff.toFixed(1)} puntos más que en Estudios Generales (${avg(general).toFixed(2)}): los cursos de tu especialidad son donde mejor rindes.`);
    }
  }

  const lift = last.ppp - last.ppa;
  lines.push(lift > 0
    ? `Mientras tu PPP siga por encima de tu PPA (hoy ${last.ppp.toFixed(2)} contra ${last.ppa.toFixed(2)}), el acumulado seguirá subiendo. Un PPA alto pesa cuando postulas a becas, intercambios o prácticas que piden promedio mínimo.`
    : `Tu último PPP quedó por debajo de tu PPA, por eso el acumulado bajó un poco. Un ciclo sobre ${last.ppa.toFixed(2)} lo recupera.`);

  return `<div class="insight">${icon('info')}<div>${lines.map((l) => `<p>${l}</p>`).join('')}</div></div>`;
}

function delta(value, decimals = 2) {
  if (value === null || Math.abs(value) < 0.005) return '<span class="muted small">igual</span>';
  const up = value > 0;
  return `<span class="small ${up ? 'tone-ok' : 'muted'} nowrap">${up ? '▲' : '▼'} ${Math.abs(value).toFixed(decimals)}</span>`;
}

/* ---------------------------------- Indicadores ---------------------------------- */

function kpiRow(state, cycles) {
  const last = cycles[cycles.length - 1];
  const previous = cycles[cycles.length - 2] ?? null;
  const merit = meritAverage(cycles);
  const meritBefore = meritAverage(cycles.slice(0, -1));
  const best = Math.max(...cycles.map((c) => c.ppp));
  const credits = sum(cycles, (c) => c.credits);
  const goal = Number(state.settings.careerCredits) || 0;
  const kpi = (ico, hue, label, value, sub, extra = '') => `
    <div class="kpi" style="--kpi:var(--h-${hue})">
      <span class="kpi-ico">${icon(ico)}</span>
      <div class="grow"><p class="kpi-label">${label}</p><p class="kpi-value num">${value}</p><p class="kpi-sub">${sub}</p>${extra}</div>
    </div>`;
  return `
    <section class="kpis col-12" data-sec="Resumen">
      ${kpi('trend', 'blue', 'PPA acumulado', last.ppa.toFixed(2), previous ? `${delta(last.ppa - previous.ppa)} desde ${esc(previous.cycle)}` : `hasta ${esc(last.cycle)}`)}
      ${kpi('award', 'violet', 'Promedio de mérito', merit ? merit.value.toFixed(2) : '—',
        merit ? `${state.record.ranking ? esc(state.record.ranking) : 'Últimos 3 ciclos'}${meritBefore ? `, ${delta(merit.value - meritBefore.value)}` : ''}` : 'Necesitas 3 ciclos')}
      ${kpi('cap', 'green', `PPP de ${esc(last.cycle)}`, last.ppp.toFixed(2), last.ppp >= best ? '<span class="tone-ok">Tu mejor ciclo</span>' : `Tu mejor: ${best.toFixed(2)}`)}
      ${goal
        ? kpi('list', 'orange', 'Avance de carrera', `${round(credits, 1)} <small class="kpi-of">de ${goal}</small>`,
          `${Math.min(100, Math.round((credits / goal) * 100))}% aprobado, faltan ${Math.max(0, round(goal - credits, 1))} créditos`,
          `<div class="kpi-bar"><span style="width:${Math.min(100, (credits / goal) * 100)}%"></span></div>`)
        : kpi('list', 'orange', 'Créditos aprobados', String(round(credits, 1)),
          `en ${cycles.length} ${cycles.length === 1 ? 'ciclo' : 'ciclos'}. <a class="link-inline" href="#/ajustes">Define tu meta</a>`)}
    </section>`;
}

/* ------------------------------------ Historial ------------------------------------ */

/** Cómo leer el gráfico, con tus propios números. */
function historyReading(cycles) {
  if (cycles.length < 2) return '';
  const first = cycles[0];
  const last = cycles[cycles.length - 1];
  const best = cycles.reduce((a, c) => (c.ppp > a.ppp ? c : a), cycles[0]);
  const above = last.ppp >= cycles[cycles.length - 2].ppa;
  return `
    <ul class="reading">
      <li><span class="dot" style="--course:var(--chart-2)"></span><span>Tu PPA pasó de <b class="num">${first.ppa.toFixed(2)}</b> a <b class="num">${last.ppa.toFixed(2)}</b> desde ${esc(first.cycle)}.</span></li>
      <li><span class="dot" style="--course:var(--chart-1)"></span><span>Tu mejor ciclo fue <b>${esc(best.cycle)}</b> con <b class="num">${best.ppp.toFixed(2)}</b>.</span></li>
      <li><span class="dot" style="--course:var(--text-3)"></span><span>${above
        ? 'Cuando la línea azul queda encima de la naranja, ese ciclo sube tu PPA.'
        : 'Cuando la línea azul queda debajo de la naranja, ese ciclo baja un poco tu PPA.'}</span></li>
    </ul>`;
}

function historyCard(state, cycles) {
  const merit = meritAverage(cycles);
  return `
    <section class="card col-7" data-sec="Historial">
      <div class="card-head"><div><h2>Historial por ciclo</h2>
        <p class="sub">Pasa el mouse por un ciclo para ver sus números</p></div></div>
      ${lineChart({
        labels: cycles.map((c) => c.cycle),
        series: [
          { name: 'PPP', long: 'PPP: tu nota de ese ciclo', color: 'var(--chart-1)', values: cycles.map((c) => c.ppp) },
          { name: 'PPA', long: 'PPA: tu promedio de toda la carrera', color: 'var(--chart-2)', values: cycles.map((c) => c.ppa) },
        ],
        ariaLabel: 'PPP y PPA por ciclo',
      })}
      ${historyReading(cycles)}
      <div class="table-wrap" style="margin-top:14px">
        <table class="table">
          <thead><tr>
            <th>Ciclo</th><th class="t-right">PPP</th><th class="t-right">PPA</th><th class="t-right">Mérito</th>
            <th class="t-right">Créditos</th><th></th>
          </tr></thead>
          <tbody>
            ${[...cycles].reverse().map((c, index, list) => {
              const before = list[index + 1];
              const position = cycles.indexOf(c);
              const meritThen = meritAverage(cycles.slice(0, position + 1));
              return `
                <tr>
                  <td title="${esc(c.program || '')}"><b>${esc(c.cycle)}</b>${merit && merit.cycles.includes(c) ? ' <span class="tag tag-accent" title="Cuenta para tu orden de mérito">mérito</span>' : ''}</td>
                  <td class="t-right num"><b>${c.ppp.toFixed(2)}</b> ${before ? delta(c.ppp - before.ppp) : ''}</td>
                  <td class="t-right num">${c.ppa.toFixed(2)}</td>
                  <td class="t-right num soft">${meritThen ? meritThen.value.toFixed(2) : '—'}</td>
                  <td class="t-right num soft">${round(c.credits, 1)}</td>
                  <td class="t-actions">
                    <button class="icon-btn" data-action="record-edit" data-id="${esc(c.id)}" aria-label="Editar ciclo ${esc(c.cycle)}" title="Editar">${icon('edit')}</button>
                    <button class="icon-btn danger" data-action="record-delete" data-id="${esc(c.id)}" aria-label="Eliminar ciclo ${esc(c.cycle)}" title="Eliminar">${icon('trash')}</button>
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      <details class="explain"><summary>¿Qué significan PPP, PPA y mérito?</summary>
        <p class="meaning"><b>PPP</b>: promedio ponderado de un ciclo. <b>PPA</b>: promedio ponderado de toda tu carrera hasta ese ciclo.
          <b>Mérito</b>: promedio de tus últimos 3 ciclos, del que sale tu puesto en el orden de mérito.</p>
        ${recordInsight(state, cycles)}
      </details>
    </section>`;
}

/* ------------------------------ Predicción del ciclo ------------------------------ */
// PPP del ciclo = promedio de las notas finales de los cursos ponderado por créditos.
// Nota final de un curso = puntos ya ganados + (nota en lo pendiente × peso pendiente).
// Si promedias X en todo lo que falta: PPP(X) = Σ créditos × (puntos + X × pendiente) ÷ Σ créditos.


/** Modelo del ciclo en curso a partir de los cursos registrados. */
export function cycleModel(courses) {
  const rows = courses
    .map((course) => ({ credits: Number(course.credits) || 0, stats: courseStats(course) }))
    .filter((r) => r.credits > 0 && r.stats.totalWeight > 0);
  const credits = sum(rows, (r) => r.credits);
  if (!credits) return null;

  const fixed = sum(rows, (r) => r.credits * r.stats.points);
  const open = sum(rows, (r) => r.credits * (r.stats.pendingWeight / 100));
  // El PPP usa la nota final de cada curso ya redondeada al entero (12.5 o más sube)
  const pppAt = (x) => sum(rows, (r) => r.credits * roundFinal(r.stats.points + (x * r.stats.pendingWeight) / 100)) / credits;
  // Ritmo actual: cada curso saca en lo pendiente lo mismo que su promedio actual
  const general = cycleStats(courses).average ?? 14;
  const pace = sum(rows, (r) => r.credits * roundFinal(r.stats.points + (r.stats.average ?? general) * r.stats.pendingWeight / 100)) / credits;
  /** Nota que hay que promediar en lo pendiente para que el PPP llegue a `target`. */
  const neededFor = (target) => (open > 0 ? (target * credits - fixed) / open : null);
  return { credits, open, pppAt, pace, neededFor, min: pppAt(0), max: pppAt(20) };
}

/**
 * Ciclos que sirven de base para predecir. Si el ciclo en curso ya está en tu récord
 * (mismos créditos que tus cursos) y aún tiene evaluaciones pendientes, se saca de la
 * base para no contarlo dos veces.
 */
export function baseCycles(state) {
  const cycles = sortedCycles(state.record);
  const model = cycleModel(state.courses);
  const last = cycles[cycles.length - 1];
  if (model && model.open > 0 && cycles.length > 1 && last.credits === model.credits) {
    return { cycles: cycles.slice(0, -1), label: last.cycle };
  }
  return { cycles, label: last ? nextCycle(last.cycle) : '' };
}

function ppaWith(state, ppp, credits) {
  const { cycles } = baseCycles(state);
  const accumulated = sum(cycles, (c) => c.credits);
  const last = cycles[cycles.length - 1];
  return (last.ppa * accumulated + ppp * credits) / (accumulated + credits);
}

function neededText(value) {
  if (value === null) return '<span class="muted">sin evaluaciones pendientes</span>';
  if (value <= 0) return '<b class="tone-ok">ya asegurado</b>';
  if (value > 20) return '<b class="muted">fuera de alcance</b>';
  const tone = value <= 14 ? 'tone-ok' : 'tone-warn';
  return `<b class="num ${tone}">${value.toFixed(2)}</b> en lo pendiente`;
}

function scenarioHTML(state, model, x) {
  const ppp = model.pppAt(x);
  const ppa = ppaWith(state, ppp, model.credits);
  const { cycles } = baseCycles(state);
  const last = cycles[cycles.length - 1];
  const merit = meritAverage([...cycles, { cycle: 'actual', ppp, credits: model.credits }]);
  const meritNow = meritAverage(cycles);
  return `
    <div class="predict-out">
      <div><p class="stat-label">PPP estimado del ciclo</p><p class="stat-value md">${ppp.toFixed(2)}</p>
        <p class="small" style="margin-top:4px">${delta(ppp - last.ppp)} <span class="muted">frente a ${esc(last.cycle)}</span></p></div>
      <div><p class="stat-label">PPA al cerrar el ciclo</p><p class="stat-value md">${ppa.toFixed(2)}</p>
        <p class="small" style="margin-top:4px">${delta(ppa - last.ppa)} <span class="muted">frente a hoy</span></p></div>
      ${merit ? `<div><p class="stat-label">Promedio de 3 ciclos (mérito)</p><p class="stat-value md">${merit.value.toFixed(2)}</p>
        <p class="small" style="margin-top:4px">${meritNow ? `${delta(merit.value - meritNow.value)} <span class="muted">frente a hoy</span>` : ''}</p></div>` : ''}
    </div>
    <details class="explain"><summary>¿Qué significa?</summary><p class="meaning">${scenarioMeaning(state, model, x, ppp, ppa, last)}</p></details>`;
}

/** Qué significaría ese escenario, en palabras. */
function scenarioMeaning(state, model, x, ppp, ppa, last) {
  const { cycles } = baseCycles(state);
  const streak = risingStreak(cycles);
  const keep = model.neededFor(last.ppa);
  const best = Math.max(...cycles.map((c) => c.ppp));

  if (Math.abs(ppa - last.ppa) < 0.005) {
    return withName(state, `Con ${x.toFixed(1)} en lo que falta tu PPA se queda prácticamente igual (${ppa.toFixed(2)}). Es el punto de equilibrio: por encima sube, por debajo baja.`);
  }
  if (ppa >= last.ppa) {
    const extra = ppp >= best
      ? ` y además sería tu mejor ciclo (${ppp.toFixed(2)} supera tu récord de ${best.toFixed(2)})`
      : '';
    return withName(state, `Con ${x.toFixed(1)} en lo que falta tu PPA sube a ${ppa.toFixed(2)}${streak ? `: serían ${streak + 1} ciclos seguidos mejorando` : ''}${extra}.`);
  }
  const gap = keep !== null && keep <= 20 && keep - x >= 0.05 ? ` Para no retroceder te basta promediar ${keep.toFixed(2)}, ${(keep - x).toFixed(1)} más que en este escenario.` : '';
  return withName(state, `Con ${x.toFixed(1)} tu PPA bajaría a ${ppa.toFixed(2)} (${(last.ppa - ppa).toFixed(2)} menos)${streak ? ` y se cortaría tu racha de ${streak} ciclos subiendo` : ''}.${gap}`);
}

/* ------------------------------- Dónde enfocarte ------------------------------- */

/**
 * Cuánto se mueve el PPP por cada punto extra en lo pendiente de un curso:
 * créditos del curso × peso pendiente ÷ créditos del ciclo.
 */
function focusCard(state, cols = 'col-5') {
  const model = cycleModel(state.courses);
  const totalCredits = model?.credits ?? 0;
  const rows = state.courses
    .map((course) => ({ course, stats: courseStats(course) }))
    .filter((r) => r.stats.pendingWeight > 0 && totalCredits)
    .map((r) => ({ ...r, impact: (r.course.credits * r.stats.pendingWeight / 100) / totalCredits }))
    .sort((a, b) => b.impact - a.impact);
  const name = userName(state);

  return `
    <section class="card ${cols}" data-sec="Este ciclo">
      <div class="card-head"><div><h2>Dónde enfocarte</h2>
        <p class="sub">Un punto más aquí mueve más tu PPP</p></div></div>
      ${rows.length ? `
        <div class="list">
          ${rows.slice(0, 5).map(({ course, stats, impact }) => `
            <a class="list-row" href="#/cursos/${encodeURIComponent(course.id)}">
              <span class="dot" style="--course:var(--h-${esc(course.color)})"></span>
              <div class="grow">
                <p class="title">${esc(course.name)}</p>
                <p class="muted small">${course.credits} créditos, ${round(stats.pendingWeight, 1)}% por rendir</p>
              </div>
              <span class="nowrap"><b class="num">+${impact.toFixed(2)}</b> <span class="muted small">por punto</span></span>
            </a>`).join('')}
        </div>
        <p class="muted small" style="margin-top:8px">2 puntos más en lo que falta de ${esc(rows[0].course.name)} suben tu PPP ${(rows[0].impact * 2).toFixed(2)}.</p>`
        : '<div class="empty"><strong>Nada pendiente</strong>Ya rendiste todas las evaluaciones registradas de este ciclo.</div>'}
    </section>`;
}

/** Proyección del ciclo en curso (solo si quedan evaluaciones por rendir). */
function predictionCard(state, model) {
  const base = baseCycles(state);
  const history = base.cycles;
  const lastBase = history[history.length - 1];
  const bestBase = Math.max(...history.map((c) => c.ppp));
  const keepPPA = model.neededFor(lastBase.ppa);
  // El deslizador arranca en la nota pareja que equivale a tu ritmo actual
  const start = clamp(Math.round((model.neededFor(model.pace) ?? model.pace) * 10) / 10, 0, 20);
  return `
    <section class="card col-7" data-sec="Este ciclo">
      <div class="card-head"><div><h2>Ciclo en curso${base.label ? ` (${esc(base.label)})` : ''}</h2>
        <p class="sub">Mueve la barra para ver cómo cerrarías el ciclo</p></div></div>
      <label class="field">
        <span>Si promedias <b class="num" id="predict-x">${start.toFixed(1)}</b> en lo que te falta rendir</span>
        <input type="range" id="predict-range" min="0" max="20" step="0.1" value="${start}">
      </label>
      <div id="predict-out">${scenarioHTML(state, model, start)}</div>
      <div class="predict-goals">
        <div><span>A tu ritmo actual</span><span>PPP <b class="num">${model.pace.toFixed(2)}</b></span></div>
        <div><span>Para que tu PPA no baje de ${lastBase.ppa.toFixed(2)}</span><span>${neededText(keepPPA)}</span></div>
        <div><span>Para igualar tu mejor ciclo (${bestBase.toFixed(2)})</span><span>${neededText(model.neededFor(bestBase))}</span></div>
      </div>
    </section>`;
}

/** El deslizador de la proyección actualiza los números sin redibujar la página. */
function bindPrediction(root) {
  root.addEventListener('input', (event) => {
    if (event.target.id !== 'predict-range') return;
    const state = getState();
    const model = cycleModel(state.courses);
    if (!model) return;
    const x = Number(event.target.value);
    root.querySelector('#predict-x').textContent = x.toFixed(1);
    root.querySelector('#predict-out').innerHTML = scenarioHTML(state, model, x);
  });
}

/** Aviso cuando todas las evaluaciones ya tienen nota: falta cerrar el ciclo en Cursos. */
function closedNotice(state, cycles, model) {
  const last = cycles[cycles.length - 1];
  const mine = model.pppAt(0);
  const differs = Math.abs(mine - last.ppp) >= 0.005;
  return `
    <section class="card col-12 notice-card" data-sec="Resumen">
      <span class="notice-ico">${icon('check')}</span>
      <div class="grow">
        <p><b>Tus cursos ya tienen todas sus notas.</b> Cuando quieras empezar el siguiente ciclo, ciérralo en Cursos: tus notas se guardan y tu récord se actualiza.</p>
        ${differs ? `<p class="muted small">Con tus notas redondeadas el PPP sale ${mine.toFixed(2)} y en tu récord figura ${last.ppp.toFixed(2)}.</p>` : ''}
      </div>
      <a class="btn" href="#/cursos">${icon('book')}Ir a Cursos</a>
    </section>`;
}

/* ----------------------------------- Formularios ----------------------------------- */

function openCycleForm(existing = null) {
  openModal({
    title: existing ? `Editar ciclo ${existing.cycle}` : 'Agregar ciclo',
    submitLabel: existing ? 'Guardar cambios' : 'Agregar ciclo',
    bodyHTML: `
      <div class="form-grid">
        ${field('Ciclo', `<input class="input" name="cycle" value="${esc(existing?.cycle ?? '')}" placeholder="Ej. 2026-2" maxlength="6">`)}
        ${field('Nivel', `<input class="input" name="level" type="number" min="1" max="15" step="1" value="${existing?.level ?? ''}">`)}
        ${field('PPP (promedio del período)', `<input class="input" name="ppp" type="number" min="0" max="20" step="0.0001" value="${existing?.ppp ?? ''}">`)}
        ${field('PPA (promedio acumulado)', `<input class="input" name="ppa" type="number" min="0" max="20" step="0.0001" value="${existing?.ppa ?? ''}">`)}
        ${field('Créditos aprobados', `<input class="input" name="credits" type="number" min="0" max="40" step="0.5" value="${existing?.credits ?? ''}">`)}
        ${field('Programa', `<input class="input" name="program" maxlength="60" value="${esc(existing?.program ?? '')}" placeholder="Opcional">`)}
      </div>`,
    onSubmit(data) {
      const cycle = String(data.cycle ?? '').trim();
      if (!CYCLE_RE.test(cycle)) return 'Escribe el ciclo como año-período, por ejemplo 2026-2.';
      const ppp = validateGrade(data.ppp, 'El PPP');
      if (!ppp.ok) return ppp.message;
      const ppa = validateGrade(data.ppa, 'El PPA');
      if (!ppa.ok) return ppa.message;
      const credits = validatePositive(data.credits, 'Los créditos', { allowZero: true, max: 40 });
      if (!credits.ok) return credits.message;
      const values = {
        cycle, ppp: toNumber(data.ppp), ppa: toNumber(data.ppa), credits: credits.value,
        level: toNumber(data.level), program: String(data.program ?? '').trim(),
      };
      const duplicate = getState().record.cycles.find((c) => c.cycle === cycle && c.id !== existing?.id);
      update((s) => {
        if (duplicate) s.record.cycles = s.record.cycles.filter((c) => c.id !== duplicate.id);
        const target = existing && s.record.cycles.find((c) => c.id === existing.id);
        if (target) Object.assign(target, values);
        else s.record.cycles.push({ id: uid('cic'), ...values });
      });
      toast(existing ? `Ciclo ${cycle} actualizado` : duplicate ? `Ciclo ${cycle} reemplazado` : `Ciclo ${cycle} agregado`);
      return undefined;
    },
  });
}

/** Importa un .json { career, ranking, cycles: [{ cycle, level, ppa, ppp, credits, program }] }. */
function pickRecordFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    let json;
    try {
      json = JSON.parse(await file.text());
    } catch {
      toast('El archivo no es un JSON válido.', 'error');
      return;
    }
    const cycles = (Array.isArray(json?.cycles) ? json.cycles : [])
      .map((c) => ({
        id: uid('cic'),
        cycle: String(c?.cycle ?? '').trim(),
        level: toNumber(c?.level),
        ppa: toNumber(c?.ppa),
        ppp: toNumber(c?.ppp),
        credits: toNumber(c?.credits) ?? 0,
        program: String(c?.program ?? '').trim(),
      }))
      .filter((c) => CYCLE_RE.test(c.cycle) && c.ppa !== null && c.ppp !== null && c.ppa >= 0 && c.ppa <= 20 && c.ppp >= 0 && c.ppp <= 20);
    if (!cycles.length) {
      toast('El archivo no tiene ciclos válidos de récord académico.', 'error', 6000);
      return;
    }
    if (getState().record.cycles.length) {
      const ok = await confirmDialog({
        title: 'Importar récord',
        message: `Se reemplazará tu récord actual por los ${cycles.length} ciclos de "${file.name}".`,
        confirmLabel: 'Importar y reemplazar',
      });
      if (!ok) return;
    }
    update((s) => {
      if (json.name && !String(s.settings.userName ?? '').trim()) s.settings.userName = String(json.name).trim().slice(0, 40);
      s.record = {
        career: String(json.career ?? '').trim(),
        ranking: String(json.ranking ?? '').trim(),
        cycles,
      };
    });
    toast(`Récord importado: ${cycles.length} ciclos`);
  });
  input.click();
}

/** Atiende los botones de la tarjeta. Devuelve true si la acción era del récord. */
export function handleRecordAction(action, id) {
  const cycle = id ? getState().record.cycles.find((c) => c.id === id) : null;
  switch (action) {
    case 'record-import': pickRecordFile(); return true;
    case 'record-add': openCycleForm(); return true;
    case 'record-edit': if (cycle) openCycleForm(cycle); return true;
    case 'record-delete':
      if (!cycle) return true;
      confirmDialog({ title: 'Eliminar ciclo', message: `Se eliminará el ciclo ${cycle.cycle} de tu récord.` }).then((ok) => {
        if (!ok) return;
        update((s) => { s.record.cycles = s.record.cycles.filter((c) => c.id !== id); });
        toast(`Ciclo ${cycle.cycle} eliminado`);
      });
      return true;
    default: return false;
  }
}

/* -------------------------------- Orden de mérito -------------------------------- */
// Promedio de mérito = suma de (PPP de cada uno de los 3 últimos ciclos × sus créditos) ÷ total de créditos.

/** Mérito si el próximo ciclo sale con `ppp` y `credits`: sale el ciclo más antiguo y entra el nuevo. */
function meritNext(cycles, ppp, credits) {
  return meritAverage([...cycles, { cycle: 'next', ppp, credits }])?.value ?? null;
}

/** PPP que hace falta el próximo ciclo para que el mérito llegue a `target`. */
export function meritNeeded(cycles, target, credits) {
  const stay = cycles.slice(-(MERIT_CYCLES - 1));
  return (target * (sum(stay, (c) => c.credits) + credits) - sum(stay, (c) => c.ppp * c.credits)) / credits;
}

function meritResultHTML(cycles, ppp, credits, current) {
  const value = meritNext(cycles, ppp, credits);
  if (value === null) return '';
  const diff = value - current;
  const tone = diff >= 0.005 ? 'tone-ok' : '';
  const verdict = Math.abs(diff) < 0.005 ? 'Se mantiene igual'
    : diff > 0 ? `Sube ${diff.toFixed(2)}` : `Queda ${Math.abs(diff).toFixed(2)} por debajo de hoy`;
  return `
    <p class="merit-sim-value num ${tone}">${value.toFixed(2)}</p>
    <p class="soft small">${verdict}. Sería tu promedio de mérito si sacas <b class="num">${ppp.toFixed(1)}</b> de PPP.</p>`;
}

function meritPanel(state, cycles) {
  const merit = meritAverage(cycles);
  if (!merit) {
    return `<section class="card col-5" data-sec="Mérito"><div class="card-head"><h2>Orden de mérito</h2></div>
      <div class="empty"><strong>Faltan ciclos</strong>Necesitas al menos ${MERIT_CYCLES} ciclos en tu récord para calcularlo.</div></section>`;
  }
  const last = cycles[cycles.length - 1];
  const credits = last.credits;
  const leaving = merit.cycles[0];
  const keep = meritNeeded(cycles, merit.value, credits);
  const start = clamp(Math.round(Math.min(Math.max(keep, 14), 20) * 10) / 10, 14, 20);
  const step = Math.floor(merit.value * 10) / 10;
  const goals = [
    { label: `Mantener ${merit.value.toFixed(2)}`, ppp: keep },
    { label: `Subir a ${(step + 0.1).toFixed(1)}`, ppp: meritNeeded(cycles, step + 0.1, credits) },
    { label: `Subir a ${(step + 0.3).toFixed(1)}`, ppp: meritNeeded(cycles, step + 0.3, credits) },
  ];
  const total = sum(merit.cycles, (c) => c.ppp * c.credits);
  return `
    <section class="card col-5" id="merit-card" data-sec="Mérito" data-next-credits="${credits}">
      <div class="card-head">
        <div><h2>Orden de mérito</h2><p class="sub">Promedio de tus últimos ${MERIT_CYCLES} ciclos</p></div>
        ${state.record.ranking ? `<span class="tag tag-accent">${icon('award')}${esc(state.record.ranking)}</span>` : ''}
      </div>
      <p class="merit-value num">${merit.value.toFixed(2)}</p>
      <div class="merit-bar" role="img" aria-label="Peso de cada ciclo según sus créditos">
        ${merit.cycles.map((c, i) => `
          <div class="merit-seg merit-seg-${i}" style="flex:${c.credits}" title="${esc(c.cycle)}: PPP ${c.ppp.toFixed(2)}, ${round(c.credits, 1)} créditos">
            <span>${esc(c.cycle)}</span><b class="num">${c.ppp.toFixed(2)}</b><small>${round(c.credits, 1)} cr.</small>
          </div>`).join('')}
      </div>
      <p class="muted small" style="margin-top:6px">Al cerrar tu próximo ciclo sale ${esc(leaving.cycle)} (${leaving.ppp.toFixed(2)}).</p>

      <p class="field-label" style="margin-top:14px">Tu próximo ciclo</p>
      <div class="merit-goals" role="group" aria-label="Metas">
        ${goals.map((g) => `<button type="button" class="chip" data-merit-goal="${g.ppp <= 20 ? g.ppp.toFixed(2) : ''}" ${g.ppp > 20 ? 'disabled' : ''} title="${g.ppp <= 20 ? `Necesitas PPP ${g.ppp.toFixed(2)}` : 'No se puede en un ciclo'}">${g.label}</button>`).join('')}
      </div>
      <label class="field" style="margin-top:10px">
        <span>Si sacas <b class="num" id="merit-x">${start.toFixed(1)}</b> de PPP con ${credits} créditos</span>
        <input type="range" id="merit-range" min="14" max="20" step="0.1" value="${start}">
      </label>
      <div class="merit-sim" id="merit-out">${meritResultHTML(cycles, start, credits, merit.value)}</div>
      <details class="explain"><summary>Ver la cuenta</summary>
        <p class="meaning">${merit.cycles.map((c) => `${c.ppp.toFixed(2)} × ${round(c.credits, 1)}`).join(' + ')} = ${total.toFixed(2)}.
          Dividido entre ${merit.credits} créditos da <b>${merit.value.toFixed(2)}</b>.</p>
      </details>
    </section>`;
}

/* ---------------------------------- Página ---------------------------------- */

export function render(root) {
  const state = getState();
  const cycles = sortedCycles(state.record);
  const model = cycleModel(state.courses);
  const actions = `
    <button class="btn" data-action="record-import">${icon('upload')}Importar récord</button>
    <button class="btn btn-primary" data-action="record-add">${icon('plus')}Agregar ciclo</button>`;

  root.innerHTML = `
    ${pageHead({ ico: 'trend', title: 'Rendimiento', sub: esc(state.record.career || ''), actions })}
    ${cycles.length ? `
      <div class="grid grid-12">
        ${kpiRow(state, cycles)}
        ${model && model.open <= 0 ? closedNotice(state, cycles, model) : ''}
        ${model && model.open > 0 ? `${predictionCard(state, model)}${focusCard(state)}` : ''}
        ${historyCard(state, cycles)}
        ${meritPanel(state, cycles)}
      </div>` : `
      <div class="empty">
        <strong>Aún no registras tu récord</strong>
        Importa el archivo de tu récord o agrega cada ciclo con su PPA, PPP y créditos aprobados.
        <div class="row-wrap" style="justify-content:center">${actions}</div>
      </div>`}`;

  bindPrediction(root);
  bindMerit(root);
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (button) handleRecordAction(button.dataset.action, button.dataset.id);
  });
}

function bindMerit(root) {
  const apply = (x) => {
    const state = getState();
    const cycles = sortedCycles(state.record);
    const merit = meritAverage(cycles);
    const credits = Number(root.querySelector('#merit-card')?.dataset.nextCredits) || 20;
    const range = root.querySelector('#merit-range');
    if (!range || !merit) return;
    range.value = x;
    root.querySelector('#merit-x').textContent = Number(range.value).toFixed(1);
    root.querySelector('#merit-out').innerHTML = meritResultHTML(cycles, Number(range.value), credits, merit.value);
  };
  root.addEventListener('input', (event) => {
    if (event.target.id === 'merit-range') apply(Number(event.target.value));
  });
  root.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-merit-goal]');
    if (!chip || !chip.dataset.meritGoal) return;
    root.querySelectorAll('[data-merit-goal]').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    // Redondea hacia arriba a 0.1 para que la meta se cumpla
    apply(Math.min(20, Math.ceil(Number(chip.dataset.meritGoal) * 10 - 1e-9) / 10));
  });
}
