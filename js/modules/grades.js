// js/modules/grades.js
// Página "Notas" (celular): barras por curso y la calculadora "¿Cuánto necesito en el final?".

import { getState, update } from '../core/store.js';
import { esc, formatGrade, toNumber, round, clamp } from '../core/utils.js';
import { icon, openModal, field, toast } from '../core/ui.js';
import { pageHead } from '../core/visual.js';
import { courseStats, courseColor, cycleStats } from './courses.js';
import { recordCycles, baseCycles, meritAverage, meritNeeded, MERIT_CYCLES } from './record.js';
import { roundFinal, ceilTo, isGraded, pickFinal, neededExam, pointsWithout, neededFinalForMerit } from '../core/calc.js';

// Lo que se explora en la calculadora (no se guarda): curso, evaluación final, notas supuestas, créditos
const view = { courseId: null, finalId: {}, assumed: {}, credits: null };

/* ---------------------------------- Meta de mérito ---------------------------------- */

/** La meta que puso el usuario o, si no hay, su mérito actual (hacia abajo, 2 decimales). */
function meritGoal(state) {
  const own = state.settings.meritTarget;
  if (Number.isFinite(own)) return own;
  const merit = meritAverage(recordCycles(state));
  return merit ? Math.floor(merit.value * 100 + 1e-9) / 100 : null;
}

const goalLine = (goal) => `
  <button type="button" class="chip calc-goal" data-action="edit-merit">tu meta: <b class="num">${goal === null ? '—' : goal.toFixed(2)}</b>${icon('edit')}</button>`;

function openMeritForm() {
  openModal({
    title: 'Meta de mérito',
    bodyHTML: field('Promedio de tus últimos 3 ciclos que quieres mantener', `<input class="input" name="meritTarget" type="number" min="0" max="20" step="0.01" inputmode="decimal" value="${getState().settings.meritTarget ?? ''}">`,
      { hint: 'Es tu referencia, no un corte oficial. Vacío: tu mérito actual.' }),
    onSubmit(data) {
      const text = String(data.meritTarget ?? '').trim();
      const value = toNumber(text);
      if (text && (value === null || value < 0 || value > 20)) return 'Escribe un número entre 0 y 20.';
      update((s) => { s.settings.meritTarget = value; });
      toast('Meta guardada');
      return undefined;
    },
  });
}

/* ------------------------------------ Resultados ------------------------------------ */

/** Un resultado: número grande (o estado) con barra 0-20. */
function result(title, { state, grade }, note = '', decimals = 1) {
  const big = state === 'needed' ? grade.toFixed(decimals) : state === 'secured' ? 'Ya asegurado' : 'No alcanza';
  const tone = state === 'secured' || (state === 'needed' && grade <= 14) ? 'ok' : state === 'needed' ? 'warn' : 'off';
  const width = state === 'needed' ? (grade / 20) * 100 : state === 'secured' ? 0 : 100;
  return `
    <div class="calc-result tone-${tone}">
      <p class="calc-title">${title}</p>
      <p class="calc-big ${state === 'needed' ? 'num' : 'is-text'}">${big}</p>
      <div class="gr-track" role="img" aria-label="${state === 'needed' ? `${big} de 20` : big}"><span class="calc-fill" style="width:${width}%"></span></div>
      ${note ? `<p class="calc-note">${note}</p>` : ''}
    </div>`;
}

/** Notas supuestas de las otras pendientes: la elegida o el promedio actual del curso (14 si no hay). */
function assumedFor(course, finalId) {
  const { average } = courseStats(course);
  const fallback = average === null ? 14 : round(average, 1);
  return Object.fromEntries(course.evals.filter((e) => !isGraded(e) && e.id !== finalId)
    .map((e) => [e.id, view.assumed[`${course.id}|${e.id}`] ?? fallback]));
}

function meritResult(state, course, finalEval, assumed) {
  const goal = meritGoal(state);
  const base = baseCycles(state).cycles;
  const wrap = (html) => `<div class="calc-result"><p class="calc-title">Para mantener el Décimo</p>${html}</div>`;
  if (base.length < MERIT_CYCLES - 1) {
    const missing = MERIT_CYCLES - 1 - base.length;
    return wrap(`<p class="calc-note">Te ${missing === 1 ? 'falta 1 ciclo' : `faltan ${missing} ciclos`} en tu récord. <a class="link-inline" href="#/rendimiento">Agregar</a></p>`);
  }
  if (goal === null) return wrap(`<p class="calc-note">Aún no tienes mérito (faltan ciclos). Define una meta.</p>${goalLine(goal)}`);
  const credits = Number(course.credits) || 0;
  if (!credits) return wrap('<p class="calc-note">Este curso no tiene créditos: no cuenta para tu PPP.</p>');
  // Los demás cursos terminan a su ritmo: su promedio actual en lo que les falta
  const general = cycleStats(state.courses).average ?? 14;
  const others = state.courses.filter((c) => c.id !== course.id && Number(c.credits) > 0)
    .map((c) => ({ c, s: courseStats(c) })).filter((x) => x.s.totalWeight > 0)
    .map(({ c, s }) => ({ credits: Number(c.credits), value: roundFinal(s.points + ((s.average ?? general) * s.pendingWeight) / 100) }));
  const needed = neededFinalForMerit({ base, others, credits, target: goal });
  const points = pointsWithout(course.evals, finalEval.id, assumed);
  // Mantener el Décimo incluye, como mínimo, aprobar el curso
  const exam = needed.final === null ? { state: 'unreachable' }
    : neededExam({ points, weight: finalEval.weight, goal: Math.max(needed.final, Math.ceil(courseStats(course).minGrade)) });
  const note = needed.final === null
    ? `Ni con 20 en este curso: tu mérito quedaría en ${needed.merit.toFixed(2)}.`
    : `Necesitas nota final ${Math.max(needed.final, Math.ceil(courseStats(course).minGrade))} en el curso.`;
  return `
    ${result('Para mantener el Décimo', exam, note)}
    <div class="calc-foot">${goalLine(goal)}${others.length ? '<span class="muted small">Supone que los demás cursos siguen a tu ritmo actual.</span>' : ''}</div>`;
}

/** Resultados del curso elegido (es lo único que se redibuja al mover una barra). */
function resultsHTML(state, course) {
  const finalEval = course.evals.find((e) => e.id === view.finalId[course.id] && !isGraded(e)) ?? pickFinal(course.evals);
  const assumed = assumedFor(course, finalEval.id);
  const stats = courseStats(course);
  const points = pointsWithout(course.evals, finalEval.id, assumed);
  const pass = neededExam({ points, weight: finalEval.weight, goal: stats.minGrade });
  const top = points + (20 * finalEval.weight) / 100;
  return `
    ${result('Para aprobar', pass, pass.state === 'unreachable' ? `Con 20 llegarías a ${formatGrade(top, true)}.` : '')}
    ${meritResult(state, course, finalEval, assumed)}`;
}

/* ------------------------------------ Calculadora ------------------------------------ */

const hasPending = (course) => course.evals.some((e) => !isGraded(e));

function calculator(state) {
  const { courses } = state;
  const course = courses.find((c) => c.id === view.courseId) ?? courses.find(hasPending);
  view.courseId = course.id;
  const select = (name, label, options) => `<label class="field"><span>${label}</span><select class="select" data-calc="${name}">${options}</select></label>`;
  const courseSelect = select('course', 'Curso', courses.map((c) => `<option value="${esc(c.id)}" ${c.id === course.id ? 'selected' : ''}>${esc(c.name)}</option>`).join(''));
  if (!hasPending(course)) {
    return `${courseSelect}<p class="calc-empty">Sin evaluaciones pendientes</p>`;
  }
  const finalEval = course.evals.find((e) => e.id === view.finalId[course.id] && !isGraded(e)) ?? pickFinal(course.evals);
  const assumed = assumedFor(course, finalEval.id);
  const pending = course.evals.filter((e) => !isGraded(e));
  const total = courseStats(course).totalWeight;
  return `
    ${courseSelect}
    ${select('final', 'El final es', pending.map((e) => `<option value="${esc(e.id)}" ${e.id === finalEval.id ? 'selected' : ''}>${esc(e.name)} (${formatGrade(e.weight)}%)</option>`).join(''))}
    <div id="calc-out">${resultsHTML(state, course)}</div>
    ${pending.length > 1 ? `<p class="field-label">Si en las otras sacas</p>
      ${pending.filter((e) => e.id !== finalEval.id).map((e) => `
        <div class="calc-other">
          <span class="calc-other-name">${esc(e.name)} <span class="muted">${formatGrade(e.weight)}%</span></span>
          <input type="range" min="0" max="20" step="0.1" value="${assumed[e.id]}" data-assume="${esc(e.id)}" aria-label="Nota supuesta en ${esc(e.name)}">
          <input class="input num" type="number" inputmode="decimal" min="0" max="20" step="0.1" value="${assumed[e.id]}" data-assume="${esc(e.id)}" aria-label="Nota supuesta en ${esc(e.name)} (número)">
        </div>`).join('')}` : ''}
    ${Math.abs(total - 100) > 0.01 ? `<p class="muted small">Ojo: las evaluaciones de este curso suman ${formatGrade(total)}%, no 100%.</p>` : ''}`;
}

/* ------------------------------- Ciclo cerrado: el próximo ------------------------------- */

function nextCycleCard(state) {
  const cycles = recordCycles(state);
  const goal = meritGoal(state);
  const head = '<div class="card-head"><h2>Tu próximo ciclo</h2></div>';
  const card = (body) => `<section class="card calc" data-sec="Próximo ciclo">${head}${body}</section>`;
  if (cycles.length < MERIT_CYCLES - 1 || goal === null) {
    const missing = Math.max(1, MERIT_CYCLES - cycles.length);
    return card(`<p class="calc-note">Para saber qué necesitas te ${missing === 1 ? 'falta 1 ciclo' : `faltan ${missing} ciclos`} en tu récord.</p>
      <a class="btn" href="#/rendimiento">${icon('plus')}Agregar ciclos</a>`);
  }
  const fallback = cycles[cycles.length - 1].credits || 20;
  const credits = view.credits ?? fallback;
  return card(`
    <div id="calc-next">${nextResult(cycles, goal, credits)}</div>
    <label class="field calc-credits"><span>Créditos del próximo ciclo</span>
      <input class="input num" type="number" inputmode="decimal" min="1" max="40" step="0.5" value="${credits}" data-calc="credits"></label>
    <div class="calc-foot">${goalLine(goal)}<span class="muted small">Según tu récord hasta ${esc(cycles[cycles.length - 1].cycle)}.</span></div>`);
}

function nextResult(cycles, goal, credits) {
  const needed = meritNeeded(cycles, goal, credits);
  const value = ceilTo(needed, 2);
  const state = needed <= 0 ? 'secured' : value > 20 ? 'unreachable' : 'needed';
  return result('PPP que necesitas para tu meta', { state, grade: value }, state === 'unreachable' ? 'No se logra en un solo ciclo.' : '', 2);
}

/* --------------------------------------- Página --------------------------------------- */

function gradeRow(course) {
  const stats = courseStats(course);
  // La nota final va redondeada al entero desde .5; mientras falten notas, el promedio actual
  const value = stats.finished ? roundFinal(stats.points) : stats.average;
  const shown = value === null ? '—' : stats.finished ? String(value) : formatGrade(value, true);
  return `
    <a class="gr-row" href="#/cursos/${encodeURIComponent(course.id)}" style="--course:${courseColor(course)}">
      <span class="gr-head">
        <span class="gr-name">${esc(course.name)}</span>
        <b class="num">${shown}</b>
      </span>
      <span class="gr-track">
        <span class="gr-fill" style="width:${((value ?? 0) / 20) * 100}%"></span>
        <i class="gr-min" style="left:${(stats.minGrade / 20) * 100}%"></i>
      </span>
      <span class="gr-sub">${stats.finished ? 'Nota final' : value === null ? 'Sin notas aún' : 'Promedio actual'}</span>
    </a>`;
}

export function render(root) {
  const state = getState();
  const { courses } = state;
  const open = courses.some(hasPending);
  root.innerHTML = `
    ${pageHead({ ico: 'award', title: 'Notas' })}
    <div class="notes-col">
      ${open ? `<section class="card calc" id="calc" data-sec="Calculadora"><div class="card-head"><h2>¿Cuánto necesito en el final?</h2></div>${calculator(state)}</section>` : nextCycleCard(state)}
      ${courses.length
        ? `<section class="card gr-list" data-sec="Mis cursos">${courses.map(gradeRow).join('')}</section>
           <p class="muted small gr-note" data-sec="Mis cursos">La línea marca la nota mínima para aprobar.</p>`
        : '<div class="empty"><strong>Sin cursos</strong><a class="btn" href="#/cursos">Ir a Cursos</a></div>'}
    </div>`;

  const redraw = () => {
    const calc = root.querySelector('#calc');
    calc.innerHTML = `<div class="card-head"><h2>¿Cuánto necesito en el final?</h2></div>${calculator(getState())}`;
  };

  root.addEventListener('change', (event) => {
    const { calc } = event.target.dataset;
    if (calc === 'course') { view.courseId = event.target.value; redraw(); }
    if (calc === 'final') { view.finalId[view.courseId] = event.target.value; redraw(); }
  });

  root.addEventListener('input', (event) => {
    const value = toNumber(event.target.value);
    const { assume, calc } = event.target.dataset;
    if (assume) {
      if (value === null) return;
      const grade = clamp(value, 0, 20);
      view.assumed[`${view.courseId}|${assume}`] = grade;
      root.querySelectorAll('[data-assume]').forEach((input) => {
        if (input.dataset.assume === assume && input !== event.target) input.value = grade;
      });
      const course = getState().courses.find((c) => c.id === view.courseId);
      root.querySelector('#calc-out').innerHTML = resultsHTML(getState(), course);
    }
    if (calc === 'credits' && value !== null && value > 0 && value <= 40) {
      view.credits = value;
      root.querySelector('#calc-next').innerHTML = nextResult(recordCycles(getState()), meritGoal(getState()), value);
    }
  });

  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="edit-merit"]')) openMeritForm();
  });
}
