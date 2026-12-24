// js/modules/courses.js
// Gestión universitaria: CRUD de cursos, evaluaciones (EVAs) por porcentaje
// y simulador "¿Cuánto necesito?" en escala 0–20.

import { getState, update } from '../core/store.js';
import { SEED_COURSE_IDS } from '../core/backup.js';
import { readWorkbook, extractCourses } from '../core/excel.js';
import {
  uid, esc, sum, round, clamp, toNumber, todayISO, daysBetween, addDays, isValidISODate,
  formatGrade, formatDate, relativeDay, formatDuration,
  validateRequired, validateGrade, validateWeight, validatePositive,
} from '../core/utils.js';
import { icon, toast, openModal, confirmDialog, field } from '../core/ui.js';
import { ring, evalBar, pageHead } from '../core/visual.js';
import { isMobile } from '../core/device.js';
import { roundFinal, isGraded } from '../core/calc.js';

export { roundFinal };

/* ---------------------------------- Constantes ---------------------------------- */

export const COURSE_COLORS = [
  { key: 'blue', label: 'Azul' },
  { key: 'violet', label: 'Violeta' },
  { key: 'aqua', label: 'Verde agua' },
  { key: 'orange', label: 'Naranja' },
  { key: 'magenta', label: 'Magenta' },
  { key: 'yellow', label: 'Amarillo' },
  { key: 'green', label: 'Verde' },
  { key: 'red', label: 'Rojo' },
];

const EVAL_SUGGESTIONS = ['EVA 1', 'EVA 2', 'EVA 3', 'EVA 4', 'Parcial', 'Examen final', 'Laboratorio', 'Proyecto', 'Trabajo de ciclo', 'Exposición'];

// Umbrales del semáforo: nota que necesitas promediar en lo pendiente para aprobar
const SAFE_LIMIT = 12;
const RISK_LIMIT = 16;

// Valor del deslizador "¿y si saco…?" por curso (no se guarda: es solo para explorar)
const whatIfByCourse = {};

/* ------------------------------------ Cálculos ------------------------------------ */

export function courseColor(course) {
  const key = COURSE_COLORS.some((c) => c.key === course?.color) ? course.color : 'blue';
  return `var(--h-${key})`;
}

/** Semáforo según la nota necesaria en lo pendiente. */
export function toneForNeeded(needed) {
  if (needed === null || needed === undefined) return 'neutral';
  if (needed <= SAFE_LIMIT) return 'ok';
  if (needed <= RISK_LIMIT) return 'warn';
  return 'bad';
}

/**
 * Todos los números de un curso:
 * - points:   puntos acumulados sobre 20 (suma de nota × peso)
 * - average:  promedio ponderado de lo ya calificado
 * - neededFor(meta): nota que hay que promediar en lo pendiente para llegar a `meta`
 * - status:   { key: 'ok' | 'warn' | 'bad' | 'neutral', label }
 */
export function courseStats(course) {
  const evals = course.evals ?? [];
  const graded = evals.filter(isGraded);
  const pending = evals.filter((e) => !isGraded(e));

  const totalWeight = round(sum(evals, (e) => e.weight), 2);
  const gradedWeight = round(sum(graded, (e) => e.weight), 2);
  const pendingWeight = round(sum(pending, (e) => e.weight), 2);
  const points = sum(graded, (e) => (e.grade * e.weight) / 100);
  const average = gradedWeight > 0 ? (points / gradedWeight) * 100 : null;
  const minGrade = Number.isFinite(course.minGrade) ? course.minGrade : 10.5;

  const neededFor = (goal) => (pendingWeight > 0 ? (goal - points) / (pendingWeight / 100) : null);
  const neededToPass = neededFor(minGrade);
  const maxFinal = points + (20 * pendingWeight) / 100;

  let status;
  if (!evals.length) {
    status = { key: 'neutral', label: 'Sin evaluaciones' };
  } else if (pendingWeight <= 0) {
    status = roundFinal(points) >= minGrade ? { key: 'ok', label: 'Aprobado' } : { key: 'bad', label: 'Desaprobado' };
  } else if (gradedWeight === 0) {
    status = { key: 'neutral', label: 'Sin notas aún' };
  } else if (neededToPass <= 0) {
    status = { key: 'ok', label: 'Aprobado asegurado' };
  } else if (neededToPass > 20) {
    status = { key: 'bad', label: 'Ya no alcanza' };
  } else {
    const key = toneForNeeded(neededToPass);
    status = { key, label: { ok: 'Seguro', warn: 'En riesgo', bad: 'Crítico' }[key] };
  }

  const today = todayISO();
  const nextEval = pending
    .filter((e) => e.date && daysBetween(today, e.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;

  return {
    totalWeight, gradedWeight, pendingWeight, points, average, minGrade,
    neededFor, neededToPass, maxFinal, status, nextEval, final: roundFinal(points),
    shown: (evals.length > 0 && pendingWeight <= 0) ? roundFinal(points) : average,
    gradedCount: graded.length, pendingCount: pending.length,
    finished: evals.length > 0 && pendingWeight <= 0,
  };
}

/** Promedio general del ciclo, ponderado por créditos (solo cursos que ya tienen notas). */
export function cycleStats(courses) {
  const rows = courses.map((course) => ({ course, stats: courseStats(course) }));
  const withGrades = rows.filter((r) => r.stats.shown !== null);
  const credits = sum(withGrades, (r) => r.course.credits);
  const average = credits > 0 ? sum(withGrades, (r) => r.stats.shown * r.course.credits) / credits : null;
  const counts = { ok: 0, warn: 0, bad: 0, neutral: 0 };
  rows.forEach((r) => { counts[r.stats.status.key] += 1; });
  return {
    average,
    creditsCounted: credits,
    creditsTotal: sum(courses, (c) => c.credits),
    coursesCounted: withGrades.length,
    counts,
    rows,
  };
}

/* ------------------------------- Fragmentos de HTML ------------------------------- */

const STATUS_ICON = { ok: 'check', warn: 'alert', bad: 'alert', neutral: 'info' };

export function statusBadge(status) {
  const cls = status.key === 'neutral' ? '' : ` badge-${status.key}`;
  return `<span class="badge${cls}">${icon(STATUS_ICON[status.key])}${esc(status.label)}</span>`;
}

const pct = (grade) => `${clamp((grade / 20) * 100, 0, 100)}%`;

/**
 * Regla de notas 0–20: barra con el promedio actual, la marca de la nota mínima
 * y (opcional) la marca de la nota objetivo.
 */
export function gradeRuler({ value, minGrade, target = null, tone = 'neutral', compact = false }) {
  const toneVar = { ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', neutral: 'var(--accent)' }[tone];
  const label = value === null
    ? `Sin notas todavía. Mínimo para aprobar: ${formatGrade(minGrade)}.`
    : `Promedio ${formatGrade(value, true)} sobre 20. Mínimo para aprobar: ${formatGrade(minGrade)}.`;
  return `
    <div class="ruler${compact ? ' compact' : ''}" role="img" aria-label="${esc(label)}">
      <div class="ruler-row">
        <span class="ruler-end">0</span>
        <div class="ruler-track">
          <div class="ruler-fill" style="width:${value === null ? '0%' : pct(value)};--tone:${toneVar}"></div>
          <div class="ruler-mark" style="left:${pct(minGrade)}"><span>mín. ${formatGrade(minGrade)}</span></div>
          ${target !== null && !compact ? `<div class="ruler-mark target" style="left:${pct(target)}"><span>meta ${formatGrade(target)}</span></div>` : ''}
        </div>
        <span class="ruler-end">20</span>
      </div>
    </div>`;
}

function cardMessage(stats) {
  if (!stats.gradedCount && !stats.pendingCount) return 'Agrega las evaluaciones del sílabo para empezar.';
  if (stats.finished) return stats.final === round(stats.points, 2) ? `Nota final: ${stats.final}.` : `Nota final: ${stats.final} (${formatGrade(stats.points, true)} redondeado).`;
  if (stats.neededToPass <= 0) return 'Ya aprobaste, incluso sacando 0 en lo que falta.';
  if (stats.neededToPass > 20) return `Necesitarías ${formatGrade(stats.neededToPass)} en lo pendiente: ya no alcanza.`;
  return `Necesitas promediar ${formatGrade(stats.neededToPass)} en el ${formatGrade(stats.pendingWeight)}% pendiente para aprobar.`;
}

/** Lo que te falta en una etiqueta corta (en vez de una frase). */
function needPill(stats) {
  if (stats.finished) return `<span class="tag tag-ok">${icon('check')}Nota final ${stats.final}</span>`;
  if (!stats.gradedCount) return '<span class="tag">Sin notas aún</span>';
  if (stats.neededToPass <= 0) return `<span class="tag tag-ok">${icon('check')}Aprobado</span>`;
  if (stats.neededToPass > 20) return '<span class="tag tag-bad">Ya no alcanza</span>';
  const tone = { ok: 'tag-ok', warn: 'tag-warn', bad: 'tag-bad' }[stats.status.key] ?? '';
  return `<span class="tag ${tone}" title="Nota que debes promediar en lo que falta para aprobar">${icon('target')}Necesitas ${formatGrade(stats.neededToPass)}</span>`;
}

const STOPWORDS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'en', 'para', 'a']);

/** Iniciales del curso para su ícono ("Cálculo de Varias Variables" -> "CV"). */
export function courseInitials(name) {
  const words = String(name ?? '').split(/\s+/).filter((w) => w && !STOPWORDS.has(w.toLowerCase()) && /^[a-záéíóúñ]/i.test(w));
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '·';
}

function courseCard(course) {
  const stats = courseStats(course);
  const color = courseColor(course);
  const shown = stats.shown === null ? '—' : stats.finished ? String(stats.final) : formatGrade(stats.shown, true);
  return `
    <a class="course-card" href="#/cursos/${encodeURIComponent(course.id)}" style="--course:${color}">
      <div class="cc-head">
        <span class="cc-icon">${esc(courseInitials(course.name))}</span>
        <div class="cc-title"><p class="name">${esc(course.name)}</p><p class="muted small">${formatGrade(course.credits)} créditos</p></div>
      </div>
      <div class="cc-body">
        ${ring({ value: stats.shown ?? undefined, color, size: 104, stroke: 8, text: shown, sub: stats.finished ? 'final' : 'promedio' })}
        ${needPill(stats)}
      </div>
      <div class="cc-foot">
        ${evalBar(course.evals ?? [], color, { labels: true })}
        ${stats.nextEval ? `<p class="cc-next">${icon('calendar')}${esc(stats.nextEval.name)}, ${esc(relativeDay(stats.nextEval.date))}</p>` : ''}
      </div>
    </a>`;
}

/** Celular: una fila por curso, con su anillo y la barra de evaluaciones. */
function courseRow(course) {
  const stats = courseStats(course);
  const color = courseColor(course);
  const shown = stats.shown === null ? '—' : stats.finished ? String(stats.final) : formatGrade(stats.shown, true);
  return `
    <a class="m-course" href="#/cursos/${encodeURIComponent(course.id)}" style="--course:${color}">
      ${ring({ value: stats.shown ?? undefined, color, size: 66, stroke: 6, text: shown })}
      <span class="m-course-info">
        <b>${esc(course.name)}</b>
        <span class="m-course-meta"><span class="muted small">${formatGrade(course.credits)} créditos</span>${needPill(stats)}</span>
        ${evalBar(course.evals ?? [], color)}
      </span>
    </a>`;
}

/** Menú "Importar": junta las dos formas de cargar datos en un solo botón. */
function importMenu() {
  return `
    <details class="menu">
      <summary class="btn">${icon('upload')}Importar${icon('chevron-down')}</summary>
      <div class="menu-pop" role="menu">
        <button type="button" role="menuitem" data-action="import-excel">${icon('list')}<span><b>Notas desde Excel</b><small>Tu archivo de notas .xlsx</small></span></button>
        <button type="button" role="menuitem" data-action="import-plan">${icon('book')}<span><b>Sílabos</b><small>Fechas, temas y guías de cada evaluación</small></span></button>
      </div>
    </details>`;
}

/* ------------------------------------ Vista lista ------------------------------------ */

function renderList(root, state) {
  const cycle = cycleStats(state.courses);
  const { counts } = cycle;
  const actions = `
    ${state.courses.length ? `<button class="btn btn-ghost" data-action="close-cycle" title="Guarda tus cursos y empieza el siguiente ciclo">${icon('check')}Cerrar ciclo</button>` : ''}
    ${importMenu()}
    <button class="btn btn-primary" data-action="new-course">${icon('plus')}Nuevo curso</button>`;

  root.innerHTML = `
    ${pageHead({ ico: 'book', title: 'Cursos', sub: state.courses.length ? `${state.courses.length} cursos, ${formatGrade(cycle.creditsTotal)} créditos` : '', actions })}

    ${state.courses.length && isMobile() ? `<div class="m-courses" data-sec="Este ciclo">${state.courses.map(courseRow).join('')}</div>` : state.courses.length ? `
      <div class="courses-layout">
        <section class="card cycle-hero">
          ${ring({ value: cycle.average ?? undefined, color: 'var(--accent)', size: 128, stroke: 10, label: 'Promedio del ciclo' })}
          <div class="cycle-counts">
            <div class="count"><b class="num tone-ok">${counts.ok}</b><i>seguros</i></div>
            <div class="count"><b class="num ${counts.warn ? 'tone-warn' : ''}">${counts.warn}</b><i>en riesgo</i></div>
            <div class="count"><b class="num ${counts.bad ? 'tone-bad' : ''}">${counts.bad}</b><i>críticos</i></div>
          </div>
          <div class="cycle-bars">
            ${state.courses.map((c) => { const st = courseStats(c); return `<a href="#/cursos/${encodeURIComponent(c.id)}" class="cb-row" style="--course:${courseColor(c)}">
              <span class="cb-name">${esc(c.name)}</span>
              <span class="cb-track"><span style="width:${((st.shown ?? 0) / 20) * 100}%"></span></span>
              <b class="num">${st.shown === null ? '—' : st.finished ? st.final : formatGrade(st.shown, true)}</b></a>`; }).join('')}
          </div>
          <div class="legend">
            <span><i class="lg-done"></i>Calificada</span>
            <span><i class="lg-todo"></i>Pendiente</span>
            <span>Ancho del tramo = peso</span>
          </div>
        </section>
        <div class="course-grid">${state.courses.map(courseCard).join('')}</div>
      </div>` : `
      <div class="empty">
        <strong>${state.archive.length ? 'Listo para el próximo ciclo' : 'Todavía no tienes cursos'}</strong>
        ${state.archive.length
          ? 'Cuando tengas tus cursos nuevos, créalos aquí o súbelos desde tu Excel o tus sílabos.'
          : 'Crea tu primer curso y agrega las evaluaciones que aparecen en el sílabo, o súbelos desde tu Excel de notas.'}
        <div class="row-wrap" style="justify-content:center">
          <button class="btn" data-action="import-excel">${icon('upload')}Importar desde Excel</button>
          <button class="btn btn-primary" data-action="new-course">${icon('plus')}Nuevo curso</button>
        </div>
      </div>`}
    ${archiveSection(state)}
  `;
}

/* ------------------------------- Cerrar ciclo y archivo ------------------------------- */

/** Nombre del siguiente ciclo: "2026-1" -> "2026-2", "2026-2" -> "2027-1". */
function followingCycle(name) {
  const [year, term] = String(name).split('-').map(Number);
  if (!year || !term) return '';
  return term >= 2 ? `${year + 1}-1` : `${year}-2`;
}

/** Ciclo que estás cerrando: el último del récord si ya lo registraste con los mismos créditos, o el siguiente. */
function guessCycleName(state) {
  const cycles = [...state.record.cycles].sort((a, b) => a.cycle.localeCompare(b.cycle));
  const last = cycles[cycles.length - 1];
  const credits = sum(state.courses, (c) => Number(c.credits) || 0);
  if (last && last.credits === credits) return last.cycle;
  if (last) return followingCycle(last.cycle);
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() < 6 ? 1 : 2}`;
}

/** PPP del ciclo con las notas finales redondeadas (o el promedio actual si un curso no terminó). */
function closingPPP(courses) {
  const rows = courses.map((c) => ({ credits: Number(c.credits) || 0, stats: courseStats(c) }))
    .filter((r) => r.credits > 0 && r.stats.shown !== null);
  const credits = sum(rows, (r) => r.credits);
  return credits ? { ppp: sum(rows, (r) => r.credits * r.stats.shown) / credits, credits } : null;
}

function openCloseCycle() {
  const state = getState();
  const name = guessCycleName(state);
  const pending = state.courses.filter((c) => !courseStats(c).finished);
  const result = closingPPP(state.courses);
  const inRecord = state.record.cycles.some((c) => c.cycle === name);
  const uniTasks = state.tasks.filter((t) => String(t.category).toLowerCase() === 'universidad').length;
  const classes = state.schedule.blocks.filter((b) => b.type === 'clase').length;

  openModal({
    title: 'Cerrar el ciclo',
    submitLabel: 'Cerrar ciclo',
    bodyHTML: `
      <p class="soft">Tus ${state.courses.length} cursos se guardan en <b>Ciclos anteriores</b> con todas sus notas, y Cursos queda vacío para el siguiente ciclo.
        Puedes restaurarlos cuando quieras.</p>
      ${pending.length ? `<div class="notice warn" style="margin-top:12px">${icon('alert')}<span>${pending.length === 1 ? 'Un curso aún tiene' : `${pending.length} cursos aún tienen`} evaluaciones sin nota:
        ${pending.map((c) => esc(c.name)).join(', ')}. Se guardarán con su promedio actual.</span></div>` : ''}
      <div class="form-grid" style="margin-top:14px">
        ${field('Ciclo que cierras', `<input class="input" name="cycle" value="${esc(name)}" placeholder="2026-2" required>`)}
        ${field('PPP del ciclo', `<input class="input" value="${result ? result.ppp.toFixed(2) : '—'}" disabled>`, { hint: result ? `${result.credits} créditos, notas finales redondeadas` : '' })}
      </div>
      <div class="import-options" style="margin-top:12px">
        <label class="check-line"><input type="checkbox" name="toRecord" checked>
          <span>${inRecord ? `Actualizar ${esc(name)} en tu récord académico con este PPP` : 'Agregar este ciclo a tu récord académico'}</span></label>
        ${classes ? `<label class="check-line"><input type="checkbox" name="clearClasses" checked>
          <span>Quitar las ${classes} clases del horario (estudio y tiempo libre se quedan)</span></label>` : ''}
        ${uniTasks ? `<label class="check-line"><input type="checkbox" name="clearTasks" checked>
          <span>Quitar las ${uniTasks} tareas de la universidad (las personales se quedan)</span></label>` : ''}
      </div>`,
    onSubmit(data) {
      const cycle = String(data.cycle || '').trim();
      if (!/^\d{4}-[12]$/.test(cycle)) return 'Escribe el ciclo como año-periodo, por ejemplo 2026-2.';
      const summary = closingPPP(getState().courses);
      update((s) => {
        s.archive.unshift({
          id: uid('arc'), cycle, closedAt: todayISO(),
          ppp: summary ? round(summary.ppp, 4) : null, credits: summary?.credits ?? 0,
          courses: JSON.parse(JSON.stringify(s.courses)),
        });
        if (data.toRecord === 'on' && summary) {
          const cycles = [...s.record.cycles].sort((a, b) => a.cycle.localeCompare(b.cycle));
          const before = cycles.filter((c) => c.cycle < cycle);
          const prev = before[before.length - 1];
          const accumulated = sum(before, (c) => c.credits);
          const ppa = prev ? (prev.ppa * accumulated + summary.ppp * summary.credits) / (accumulated + summary.credits) : summary.ppp;
          const values = { cycle, ppp: round(summary.ppp, 4), ppa: round(ppa, 4), credits: summary.credits };
          const existing = s.record.cycles.find((c) => c.cycle === cycle);
          if (existing) Object.assign(existing, values);
          else s.record.cycles.push({ id: uid('cic'), level: prev?.level ? prev.level + 1 : null, program: prev?.program ?? '', ...values });
        }
        if (data.clearClasses === 'on') s.schedule.blocks = s.schedule.blocks.filter((b) => b.type !== 'clase');
        if (data.clearTasks === 'on') s.tasks = s.tasks.filter((t) => String(t.category).toLowerCase() !== 'universidad');
        s.courses = [];
        s.settings.cycleStart = '';
        s.settings.cycleName = followingCycle(cycle);
      });
      toast(`Ciclo ${cycle} cerrado. Tus cursos quedaron en Ciclos anteriores.`);
    },
  });
}

function archiveSection(state) {
  if (!state.archive.length) return '';
  return `
    <section class="card" data-sec="Anteriores" style="margin-top:22px">
      <div class="card-head"><div><h2>Ciclos anteriores</h2><p class="sub">Tus cursos cerrados, con su nota final</p></div></div>
      <div class="archive-list">
        ${state.archive.map((entry) => `
          <details class="archive-item">
            <summary>
              <span class="archive-cycle">${esc(entry.cycle)}</span>
              <span class="muted small">${entry.courses.length} cursos, ${entry.credits} créditos</span>
              <span class="archive-ppp num">${entry.ppp !== null && entry.ppp !== undefined ? `PPP ${Number(entry.ppp).toFixed(2)}` : ''}</span>
            </summary>
            <ul class="archive-courses">
              ${entry.courses.map((c) => {
                const st = courseStats(c);
                return `<li style="--course:${courseColor(c)}"><span class="dot"></span><span class="grow">${esc(c.name)}</span>
                  <span class="muted small">${formatGrade(c.credits)} cr.</span><b class="num">${st.shown === null ? '—' : st.finished ? st.final : formatGrade(st.shown, true)}</b></li>`;
              }).join('')}
            </ul>
            <div class="row-wrap" style="margin-top:12px">
              ${state.courses.length ? '' : `<button class="btn btn-sm" data-action="restore-cycle" data-id="${esc(entry.id)}">${icon('refresh')}Volver a abrir este ciclo</button>`}
              <button class="btn btn-sm btn-ghost" data-action="delete-archive" data-id="${esc(entry.id)}">${icon('trash')}Borrar del archivo</button>
            </div>
          </details>`).join('')}
      </div>
    </section>`;
}

function restoreCycle(id) {
  const entry = getState().archive.find((a) => a.id === id);
  if (!entry) return;
  update((s) => {
    s.courses = JSON.parse(JSON.stringify(entry.courses));
    s.archive = s.archive.filter((a) => a.id !== id);
  });
  toast(`Ciclo ${entry.cycle} abierto de nuevo`);
}

async function deleteArchive(id) {
  const entry = getState().archive.find((a) => a.id === id);
  if (!entry) return;
  const ok = await confirmDialog({
    title: 'Borrar ciclo del archivo',
    message: `Se borrarán los ${entry.courses.length} cursos de ${entry.cycle} y sus notas. Tu récord académico no cambia.`,
    confirmLabel: 'Borrar',
  });
  if (!ok) return;
  update((s) => { s.archive = s.archive.filter((a) => a.id !== id); });
  toast('Ciclo borrado del archivo');
}

/* ----------------------------------- Vista detalle ----------------------------------- */

function weightMeter(stats) {
  const total = stats.totalWeight;
  const diff = round(100 - total, 2);
  let tone = 'ok';
  let message = 'Los pesos suman exactamente 100%.';
  if (diff > 0) {
    tone = 'warn';
    message = `Falta asignar ${formatGrade(diff)}% para llegar a 100%.`;
  } else if (diff < 0) {
    tone = 'bad';
    message = `Los pesos se pasan por ${formatGrade(Math.abs(diff))}%. Revisa el sílabo.`;
  }
  return `
    <div class="weight-meter">
      <div class="row between">
        <span class="soft small">Pesos registrados</span>
        <span class="num small tone-${tone}"><b>${formatGrade(total)}%</b> de 100%</span>
      </div>
      <div class="progress ${tone}"><span style="width:${clamp(total, 0, 100)}%"></span></div>
      <p class="small tone-${tone}">${message}</p>
    </div>`;
}

/** Fecha (y semana del ciclo, si se importó del Excel) de una evaluación. */
function evalWhen(evaluation) {
  const week = Number.isFinite(evaluation.week) ? `semana ${evaluation.week}` : '';
  if (evaluation.date) {
    const extra = [relativeDay(evaluation.date), week].filter(Boolean).join(', ');
    return `${esc(formatDate(evaluation.date))} <span class="muted small">(${esc(extra)})</span>`;
  }
  if (week) return `<span class="soft">Semana ${evaluation.week}</span>`;
  return '<span class="muted">Sin fecha</span>';
}

function evalRow(evaluation) {
  const graded = isGraded(evaluation);
  const contribution = graded ? (evaluation.grade * evaluation.weight) / 100 : null;
  return `
    <tr>
      <td><b>${esc(evaluation.name)}</b>${evaluation.mode ? `<br><span class="muted small">${esc(evaluation.mode)}</span>` : ''}</td>
      <td class="nowrap soft">${evalWhen(evaluation)}</td>
      <td class="t-right num">${formatGrade(evaluation.weight)}%</td>
      <td>${graded ? '<span class="badge badge-accent">Calificada</span>' : '<span class="badge">Pendiente</span>'}</td>
      <td class="t-right num"><b>${graded ? formatGrade(evaluation.grade) : '—'}</b></td>
      <td class="t-right num soft">${graded ? `${formatGrade(contribution)} pts` : '—'}</td>
      <td class="t-actions">
        ${graded ? '' : `<button class="btn btn-sm" data-action="grade-eval" data-id="${esc(evaluation.id)}">Poner nota</button>`}
        <button class="icon-btn" data-action="edit-eval" data-id="${esc(evaluation.id)}" aria-label="Editar ${esc(evaluation.name)}">${icon('edit')}</button>
        <button class="icon-btn danger" data-action="delete-eval" data-id="${esc(evaluation.id)}" aria-label="Eliminar ${esc(evaluation.name)}">${icon('trash')}</button>
      </td>
    </tr>`;
}

/** Bloque "necesitas X" reutilizado para la nota mínima y la nota objetivo. */
function neededBlock(stats, goal) {
  if (stats.pendingWeight <= 0) {
    return '<p class="soft">No quedan evaluaciones pendientes: la nota ya está definida.</p>';
  }
  const needed = stats.neededFor(goal);
  const missing = goal - stats.points;

  if (needed <= 0) {
    return `
      <p class="sim-need tone-ok">Asegurado</p>
      <p class="soft small">Ya acumulaste ${formatGrade(stats.points)} puntos: llegas a ${formatGrade(goal)} aunque saques 0 en lo que falta.</p>`;
  }
  if (needed > 20) {
    return `
      <p class="sim-need tone-bad">${formatGrade(needed)}</p>
      <p class="soft small">Es más que la nota máxima (20). Con lo pendiente llegarías como máximo a ${formatGrade(stats.maxFinal)}.</p>`;
  }
  return `
    <p class="sim-need tone-${toneForNeeded(needed) === 'bad' ? 'warn' : toneForNeeded(needed)}">${formatGrade(needed)}</p>
    <p class="soft small">de promedio en el ${formatGrade(stats.pendingWeight)}% que falta.</p>
    <details class="explain"><summary>Ver la cuenta</summary><ol class="steps-explain">
      <li>Llevas <b>${formatGrade(stats.points)} puntos</b> de 20 (suma de nota × peso).</li>
      <li>Para llegar a ${formatGrade(goal)} te faltan <b>${formatGrade(missing)} puntos</b>.</li>
      <li>Queda ${formatGrade(stats.pendingWeight)}% por rendir: ${formatGrade(missing)} ÷ ${formatGrade(stats.pendingWeight / 100)} = <b>${formatGrade(needed)}</b>.</li>
    </ol></details>`;
}

function whatIfResult(stats, hypothetical) {
  const projected = stats.points + (hypothetical * stats.pendingWeight) / 100;
  const finalGrade = roundFinal(projected);
  const passes = finalGrade >= stats.minGrade;
  const shown = finalGrade === round(projected, 2) ? `${finalGrade}` : `${formatGrade(projected, true)} → ${finalGrade}`;
  return `
    <div class="row between" style="margin-top:8px">
      <span class="soft">Si promedias <b class="num">${formatGrade(hypothetical)}</b> en lo pendiente, terminas con (nota final redondeada)</span>
      <span class="row"><b class="stat-value md">${shown}</b>
      <span class="badge ${passes ? 'badge-ok' : 'badge-bad'}">${icon(passes ? 'check' : 'alert')}${passes ? 'Apruebas' : 'No apruebas'}</span></span>
    </div>`;
}

function defaultWhatIf(stats) {
  if (stats.neededToPass === null) return 14;
  return clamp(Math.ceil(stats.neededToPass * 2) / 2, 0, 20);
}

function renderDetail(root, course) {
  const stats = courseStats(course);
  const target = Number.isFinite(course.targetGrade) ? course.targetGrade : 15;
  const hypothetical = whatIfByCourse[course.id] ?? defaultWhatIf(stats);
  const color = courseColor(course);
  const evals = [...course.evals].sort((a, b) =>
    (a.date || '9999').localeCompare(b.date || '9999') || (a.week ?? 99) - (b.week ?? 99));
  const prop = (ico, key, value) => `<div class="prop"><span class="prop-k">${icon(ico)}${key}</span><span class="prop-v">${value}</span></div>`;
  const weightsOk = Math.abs(stats.totalWeight - 100) < 0.01;

  root.innerHTML = `
    ${pageHead({
      crumbs: `<a href="#/cursos">Cursos</a>${icon('chevron-right')}<span>${esc(course.name)}</span>`,
      badge: courseInitials(course.name), iconStyle: `background:${color}`,
      title: course.name,
      actions: `
        <button class="btn" data-action="edit-course">${icon('edit')}Editar</button>
        <button class="icon-btn danger" data-action="delete-course" title="Eliminar curso" aria-label="Eliminar curso">${icon('trash')}</button>`,
    })}

    <div class="grid grid-12">
      <section class="card col-8" data-sec="Resumen">
        <div class="props">
          ${prop('target', 'Estado', needPill(stats))}
          ${prop('list', 'Créditos', formatGrade(course.credits))}
          ${prop('check', 'Nota aprobatoria', formatGrade(stats.minGrade))}
          ${prop('award', 'Tu meta', formatGrade(target))}
          ${stats.finished
            ? prop('info', 'Nota exacta', `${formatGrade(stats.points, true)} <span class="muted small">se redondea a ${stats.final}</span>`)
            : prop('info', 'Puntos ganados', `${formatGrade(stats.points)} de 20 <span class="muted small">(${formatGrade(stats.gradedWeight)}% calificado, máximo posible ${formatGrade(stats.maxFinal)})</span>`)}
          ${prop('calendar', 'Próxima evaluación', stats.nextEval ? `${esc(stats.nextEval.name)}, ${esc(relativeDay(stats.nextEval.date))}` : '<span class="muted">Ninguna</span>')}
          ${(() => {
            const state = getState();
            const notes = state.notes.filter((n) => n.courseId === course.id).length;
            const minutes = state.focus.sessions.filter((x) => x.courseId === course.id).reduce((a, x) => a + (Number(x.minutes) || 0), 0);
            return `
              ${prop('note', 'Apuntes', `<a class="link-inline" href="#/apuntes/curso/${encodeURIComponent(course.id)}">${notes ? `${notes} ${notes === 1 ? 'nota' : 'notas'}` : 'Crear un apunte'}</a>`)}
              ${prop('timer', 'Tiempo de estudio', `<a class="link-inline" href="#/enfoque">${minutes ? formatDuration(minutes) : 'Aún sin registrar'}</a>`)}`;
          })()}
        </div>
        <p class="field-label" style="margin-top:14px">Evaluaciones (ancho = peso)</p>
        ${evalBar(course.evals ?? [], color, { labels: true })}
        ${gradeRuler({ value: stats.shown, minGrade: stats.minGrade, target, tone: stats.status.key })}
      </section>

      <section class="card col-4 ring-card" data-sec="Resumen" style="--course:${color}">
        ${ring({ value: stats.shown ?? undefined, color, size: 168, stroke: 12,
          text: stats.shown === null ? '—' : stats.finished ? String(stats.final) : formatGrade(stats.shown, true),
          sub: stats.finished ? 'nota final' : 'promedio actual' })}
      </section>

      ${weightsOk ? '' : `<section class="card col-12" data-sec="Resumen">
        <div class="card-head"><h2>Pesos de las evaluaciones</h2></div>
        ${weightMeter(stats)}
        <p class="muted small" style="margin-top:10px">El simulador solo cuenta las evaluaciones registradas, así que conviene que sumen 100%.</p>
      </section>`}

      <section class="card col-12" data-sec="Evaluaciones">
        <div class="card-head">
          <h2>Evaluaciones</h2>
          <button class="btn btn-primary btn-sm" data-action="new-eval">${icon('plus')}Agregar evaluación</button>
        </div>
        ${evals.length ? `
          <div class="table-wrap">
            <table class="table evals-table">
              <thead><tr>
                <th>Evaluación</th><th>Fecha</th><th class="t-right">Peso</th><th>Estado</th>
                <th class="t-right">Nota</th><th class="t-right">Aporta</th><th></th>
              </tr></thead>
              <tbody>${evals.map(evalRow).join('')}</tbody>
            </table>
          </div>` : `
          <div class="empty">
            <strong>Sin evaluaciones</strong>
            Agrega cada EVA, parcial o laboratorio con su porcentaje, tal como aparece en el sílabo.
          </div>`}
      </section>

      ${prepSection(course)}

      ${stats.pendingWeight > 0 ? `<section class="card col-12" id="simulator" data-sec="Simulador">
        <div class="card-head">
          <div>
            <h2>¿Cuánto necesito?</h2>
            <p class="sub">Qué nota tienes que promediar en las evaluaciones pendientes.</p>
          </div>
        </div>
        <div class="grid grid-12">
          <div class="sim-box col-6">
            <h3>Para aprobar con ${formatGrade(stats.minGrade)}</h3>
            <div style="margin-top:8px">${neededBlock(stats, stats.minGrade)}</div>
          </div>
          <div class="sim-box col-6">
            <div class="row between">
              <h3><label for="sim-target">Para llegar a mi nota objetivo</label></h3>
              <input id="sim-target" class="input input-sm input-num" style="width:84px" type="number" min="0" max="20" step="0.5" value="${formatGrade(target)}" aria-describedby="sim-target-result">
            </div>
            <div id="sim-target-result" style="margin-top:8px">${neededBlock(stats, target)}</div>
          </div>
          ${stats.pendingWeight > 0 ? `
            <div class="sim-box col-12">
              <h3><label for="sim-whatif">Prueba un escenario</label></h3>
              <input id="sim-whatif" type="range" min="0" max="20" step="0.5" value="${hypothetical}" style="margin-top:10px">
              <div id="sim-whatif-result">${whatIfResult(stats, hypothetical)}</div>
            </div>` : ''}
        </div>
      </section>` : ''}
    </div>
  `;
}


/* ------------------------------------- Formularios ------------------------------------- */

function openCourseForm(course = null) {
  const editing = Boolean(course);
  const selectedColor = course?.color ?? COURSE_COLORS[getState().courses.length % COURSE_COLORS.length].key;

  openModal({
    title: editing ? 'Editar curso' : 'Nuevo curso',
    submitLabel: editing ? 'Guardar cambios' : 'Crear curso',
    bodyHTML: `
      ${field('Nombre del curso', `<input class="input" name="name" required maxlength="80" value="${esc(course?.name ?? '')}" placeholder="Ej. Cálculo II">`)}
      <div class="form-grid">
        ${field('Créditos', `<input class="input" name="credits" type="number" min="1" max="12" step="1" value="${course?.credits ?? 3}">`)}
        ${field('Nota mínima aprobatoria', `<input class="input" name="minGrade" type="number" min="0" max="20" step="0.5" value="${course?.minGrade ?? 10.5}">`, { hint: 'Normalmente 10.5 u 11.' })}
        ${field('Nota objetivo', `<input class="input" name="targetGrade" type="number" min="0" max="20" step="0.5" value="${course?.targetGrade ?? 15}">`, { hint: 'La usa el simulador.' })}
      </div>
      <div class="field">
        <span>Color identificador</span>
        <div class="swatches">
          ${COURSE_COLORS.map((c) => `
            <label title="${c.label}">
              <input type="radio" name="color" value="${c.key}" ${c.key === selectedColor ? 'checked' : ''} aria-label="${c.label}">
              <i style="--course:var(--h-${c.key})"></i>
            </label>`).join('')}
        </div>
      </div>`,
    onSubmit(data) {
      const name = validateRequired(data.name, 'El nombre');
      if (!name.ok) return name.message;
      const credits = validatePositive(data.credits, 'Los créditos', { integer: true, max: 12 });
      if (!credits.ok) return credits.message;
      const minGrade = validateGrade(data.minGrade, 'La nota mínima');
      if (!minGrade.ok) return minGrade.message;
      const targetGrade = validateGrade(data.targetGrade, 'La nota objetivo');
      if (!targetGrade.ok) return targetGrade.message;

      const values = { name: name.value, credits: credits.value, minGrade: minGrade.value, targetGrade: targetGrade.value, color: data.color || 'blue' };

      if (editing) {
        update((s) => Object.assign(s.courses.find((c) => c.id === course.id), values));
        toast('Curso actualizado');
      } else {
        const id = uid('cur');
        update((s) => s.courses.push({ id, ...values, evals: [] }));
        toast('Curso creado');
        location.hash = `#/cursos/${id}`;
      }
      return undefined;
    },
  });
}

function openEvalForm(course, evaluation = null, { forceGraded = false } = {}) {
  const editing = Boolean(evaluation);
  const status = forceGraded ? 'calificada' : evaluation?.status ?? 'pendiente';
  const otherWeight = sum(course.evals.filter((e) => e.id !== evaluation?.id), (e) => e.weight);
  const suggestedWeight = clamp(round(100 - otherWeight, 2), 0, 100) || 10;

  openModal({
    title: editing ? (forceGraded ? `Nota de ${evaluation.name}` : 'Editar evaluación') : 'Agregar evaluación',
    submitLabel: editing ? 'Guardar cambios' : 'Agregar evaluación',
    onDelete: editing && !forceGraded ? () => deleteEval(course, evaluation) : undefined,
    bodyHTML: `
      ${field('Nombre', `<input class="input" name="name" list="eval-names" required maxlength="60" value="${esc(evaluation?.name ?? '')}" placeholder="Ej. EVA 1, Parcial, Laboratorio">`)}
      <datalist id="eval-names">${EVAL_SUGGESTIONS.map((n) => `<option value="${n}">`).join('')}</datalist>
      <div class="form-grid">
        ${field('Fecha estimada', `<input class="input" name="date" type="date" value="${esc(evaluation?.date ?? '')}">`)}
        ${field('Peso (%)', `<input class="input" name="weight" type="number" min="0.5" max="100" step="0.5" value="${evaluation?.weight ?? suggestedWeight}">`)}
        <div class="full weight-meter" id="weight-live" aria-live="polite"></div>
        ${field('Estado', `
          <select class="select" name="status">
            <option value="pendiente" ${status === 'pendiente' ? 'selected' : ''}>Pendiente</option>
            <option value="calificada" ${status === 'calificada' ? 'selected' : ''}>Calificada</option>
          </select>`)}
        ${field('Nota (0 a 20)', `<input class="input" name="grade" type="number" min="0" max="20" step="0.01" value="${evaluation?.grade ?? ''}" placeholder="Ej. 14.5" ${forceGraded ? 'autofocus' : ''}>`)}
      </div>`,
    onOpen(form) {
      const weightInput = form.elements.weight;
      const statusInput = form.elements.status;
      const gradeInput = form.elements.grade;
      const live = form.querySelector('#weight-live');

      // Indicador en tiempo real: cuánto sumarán los pesos del curso con esta evaluación
      const paintWeight = () => {
        const total = round(otherWeight + (toNumber(weightInput.value) ?? 0), 2);
        const diff = round(100 - total, 2);
        const tone = diff === 0 ? 'ok' : diff > 0 ? 'warn' : 'bad';
        const text = diff === 0
          ? 'Con esta evaluación el curso suma exactamente 100%.'
          : diff > 0
            ? `El curso sumará ${formatGrade(total)}%: aún faltará asignar ${formatGrade(diff)}%.`
            : `El curso sumará ${formatGrade(total)}%: se pasa por ${formatGrade(Math.abs(diff))}%.`;
        live.innerHTML = `
          <div class="progress ${tone}"><span style="width:${clamp(total, 0, 100)}%"></span></div>
          <p class="small tone-${tone}">${text}</p>`;
      };

      const syncGrade = () => {
        gradeInput.disabled = statusInput.value !== 'calificada';
      };

      weightInput.addEventListener('input', paintWeight);
      statusInput.addEventListener('change', syncGrade);
      paintWeight();
      syncGrade();
    },
    onSubmit(data, form) {
      const name = validateRequired(data.name, 'El nombre');
      if (!name.ok) return name.message;
      const weight = validateWeight(data.weight);
      if (!weight.ok) return weight.message;

      const newStatus = form.elements.status.value;
      let grade = null;
      if (newStatus === 'calificada') {
        const checked = validateGrade(form.elements.grade.value);
        if (!checked.ok) return checked.message;
        grade = checked.value;
      }

      const values = { name: name.value, date: data.date || '', weight: weight.value, status: newStatus, grade };
      update((s) => {
        const target = s.courses.find((c) => c.id === course.id);
        if (editing) Object.assign(target.evals.find((e) => e.id === evaluation.id), values);
        else target.evals.push({ id: uid('eva'), ...values });
      });

      const total = round(otherWeight + weight.value, 2);
      if (total > 100) toast(`Evaluación guardada, pero los pesos suman ${formatGrade(total)}%`, 'warning');
      else toast(editing ? 'Evaluación actualizada' : 'Evaluación agregada');
      return undefined;
    },
  });
}

async function deleteEval(course, evaluation) {
  const confirmed = await confirmDialog({
    title: 'Eliminar evaluación',
    message: `Se eliminará "${evaluation.name}" de ${course.name}. Esta acción no se puede deshacer.`,
  });
  if (!confirmed) return;
  update((s) => {
    const target = s.courses.find((c) => c.id === course.id);
    target.evals = target.evals.filter((e) => e.id !== evaluation.id);
  });
  toast('Evaluación eliminada');
}

async function deleteCourse(course) {
  const confirmed = await confirmDialog({
    title: 'Eliminar curso',
    message: `Se eliminará "${course.name}" junto con sus ${course.evals.length} evaluaciones. Esta acción no se puede deshacer.`,
  });
  if (!confirmed) return;
  location.hash = '#/cursos';
  update((s) => { s.courses = s.courses.filter((c) => c.id !== course.id); });
  toast('Curso eliminado');
}

/* --------------------------------- Importar desde Excel --------------------------------- */

// Palabras que suelen venir sin tilde en los Excel (se corrigen solo si coinciden completas)
const ACCENTS = {
  ingenieria: 'ingeniería', programacion: 'programación', gestion: 'gestión', computacion: 'computación',
  informacion: 'información', comunicacion: 'comunicación', administracion: 'administración',
  investigacion: 'investigación', sustentacion: 'sustentación', exposicion: 'exposición',
  evaluacion: 'evaluación', presentacion: 'presentación', practica: 'práctica', practicas: 'prácticas',
  matematica: 'matemática', matematicas: 'matemáticas', estadistica: 'estadística', fisica: 'física',
  quimica: 'química', economia: 'economía', logica: 'lógica', metodos: 'métodos', numericos: 'numéricos',
  analisis: 'análisis', calculo: 'cálculo', algebra: 'álgebra', tecnologia: 'tecnología',
  electronica: 'electrónica', teoria: 'teoría', basicos: 'básicos', redaccion: 'redacción',
};
const SMALL_WORDS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'en', 'a', 'para', 'por', 'con']);
const ROMAN = /^(i|ii|iii|iv|v|vi|vii|viii|ix|x)$/;

/** Corrige tildes palabra por palabra, respetando mayúsculas. */
function fixAccents(textValue) {
  return textValue.replace(/[A-Za-zÁÉÍÓÚáéíóúÑñ]+/g, (word) => {
    const fixed = ACCENTS[word.toLowerCase()];
    if (!fixed) return word;
    if (word === word.toUpperCase()) return fixed.toUpperCase();
    return word[0] === word[0].toUpperCase() ? fixed[0].toUpperCase() + fixed.slice(1) : fixed;
  });
}

/** "CÁLCULO DIFERENCIAL II" -> "Cálculo Diferencial II" (solo si viene todo en mayúsculas). */
function prettyCourseName(raw) {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean !== clean.toUpperCase()) return fixAccents(clean);
  return fixAccents(clean.toLowerCase().split(' ').map((word, index) => {
    if (ROMAN.test(word)) return word.toUpperCase();
    if (index > 0 && SMALL_WORDS.has(word)) return word;
    return word.charAt(0).toUpperCase() + word.slice(1);
  }).join(' '));
}

/** Para comparar nombres de cursos sin importar tildes, mayúsculas ni espacios. */
const sameName = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

function pickExcelFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) importExcel(file);
  });
  input.click();
}

async function importExcel(file) {
  let result;
  try {
    result = extractCourses(await readWorkbook(file));
  } catch (error) {
    toast(error.message || 'No se pudo leer el archivo.', 'error', 6000);
    return;
  }
  if (!result.courses.length) {
    toast('No encontré cursos en el Excel. Cada curso necesita una fila con su nombre y la columna "NOTAS".', 'error', 7000);
    return;
  }
  openImportPreview(result, file.name);
}

function importRow(course, index, state) {
  const name = prettyCourseName(course.name);
  const existing = state.courses.find((c) => sameName(c.name) === sameName(name));
  const graded = course.evals.filter((e) => e.grade !== null).length;
  const weightOk = Math.abs(course.weightSum - 100) < 0.01;
  const color = existing ? courseColor(existing) : 'var(--accent)';

  return `
    <div class="import-course" data-row="${index}" style="--course:${color}">
      <input type="checkbox" name="inc_${index}" checked data-include aria-label="Importar ${esc(name)}">
      <input class="input" name="name_${index}" value="${esc(name)}" maxlength="80" aria-label="Nombre del curso">
      <input class="input input-num" name="cred_${index}" type="number" min="1" max="12" step="1"
        value="${course.credits ?? existing?.credits ?? 3}" aria-label="Créditos de ${esc(name)}" title="Créditos">
      <div class="meta">
        ${existing
          ? `<span class="badge badge-accent">Ya existe: se reemplazan sus ${existing.evals.length} evaluaciones</span>`
          : '<span class="badge">Curso nuevo</span>'}
        <span class="muted small">${course.evals.length} evaluaciones, ${graded} con nota</span>
        <span class="badge ${weightOk ? 'badge-ok' : 'badge-warn'}">${weightOk ? icon('check') : icon('alert')}Pesos ${formatGrade(course.weightSum)}%</span>
        <span class="muted small">${course.credits !== null ? 'créditos leídos del Excel' : 'créditos: revisa el valor'}</span>
      </div>
      <details>
        <summary>Ver evaluaciones</summary>
        <table>
          ${course.evals.map((e) => `
            <tr>
              <td>${e.week !== null ? `Sem. ${e.week}` : '—'}</td>
              <td>${esc(fixAccents(e.name))}</td>
              <td>${formatGrade(e.weight)}%</td>
              <td>${e.grade !== null ? `<b>${formatGrade(e.grade)}</b>` : '<span class="muted">pendiente</span>'}</td>
            </tr>`).join('')}
        </table>
      </details>
      ${course.warnings.length ? `<ul class="warn-list">${course.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    </div>`;
}

function openImportPreview({ sheetName, courses }, fileName) {
  const state = getState();
  const importedNames = new Set(courses.map((c) => sameName(prettyCourseName(c.name))));
  const others = state.courses.filter((c) => !importedNames.has(sameName(c.name)));
  const othersAreSamples = others.length > 0 && others.every((c) => SEED_COURSE_IDS.includes(c.id));

  openModal({
    title: 'Importar notas desde Excel',
    submitLabel: `Importar ${courses.length} cursos`,
    wide: true,
    bodyHTML: `
      <p class="soft">Encontré <b>${courses.length} cursos</b> en la hoja "${esc(sheetName)}" de ${esc(fileName)}.
        Revisa nombres y créditos antes de importar. Si un curso ya existe, se reemplazan sus evaluaciones por las del Excel
        y se conservan su color, nota mínima y meta.</p>
      <div class="import-list">${courses.map((course, index) => importRow(course, index, state)).join('')}</div>
      <div class="import-options">
        ${field('Inicio del ciclo (lunes de la semana 1)', `<input class="input" name="cycleStart" type="date" value="${esc(state.settings.cycleStart || '')}" style="max-width:220px">`,
          { hint: 'Opcional. Con esta fecha cada evaluación toma una fecha estimada (el viernes de su semana) y las pendientes aparecen en Hoy.' })}
        ${others.length ? `
          <label class="check-line">
            <input type="checkbox" name="removeOthers" ${othersAreSamples ? 'checked' : ''}>
            <span>Quitar ${others.length === 1 ? 'el curso que no está' : `los ${others.length} cursos que no están`} en el Excel:
              ${others.map((c) => esc(c.name)).join(', ')}${othersAreSamples ? ' <span class="muted">(son los cursos de ejemplo)</span>' : ''}</span>
          </label>` : ''}
      </div>`,
    onOpen(form) {
      form.addEventListener('change', (event) => {
        if (!event.target.matches('[data-include]')) return;
        const row = event.target.closest('.import-course');
        row.classList.toggle('off', !event.target.checked);
        row.querySelectorAll('.input').forEach((input) => { input.disabled = !event.target.checked; });
      });
    },
    onSubmit(data, form) {
      const chosen = [];
      for (let index = 0; index < courses.length; index += 1) {
        if (!form.elements[`inc_${index}`].checked) continue;
        const name = validateRequired(data[`name_${index}`], 'El nombre del curso');
        if (!name.ok) return name.message;
        const credits = validatePositive(data[`cred_${index}`], `Los créditos de ${name.value}`, { integer: true, max: 12 });
        if (!credits.ok) return credits.message;
        if (chosen.some((c) => sameName(c.name) === sameName(name.value))) return `Hay dos cursos llamados "${name.value}". Cambia uno de los nombres.`;
        chosen.push({ course: courses[index], name: name.value, credits: credits.value });
      }
      if (!chosen.length) return 'Marca al menos un curso para importar.';

      const start = data.cycleStart || '';
      if (start && !isValidISODate(start)) return 'La fecha de inicio del ciclo no es válida.';
      const removeOthers = data.removeOthers === 'on';

      const counts = { created: 0, updated: 0, removed: 0 };
      update((s) => {
        const usedColors = new Set(s.courses.map((c) => c.color));
        const keep = new Set();

        chosen.forEach(({ course, name, credits }) => {
          const evals = course.evals.map((e) => ({
            id: uid('eva'),
            name: fixAccents(e.name),
            week: e.week,
            date: start && e.week ? addDays(start, (e.week - 1) * 7 + 4) : '',
            weight: e.weight,
            status: e.grade === null ? 'pendiente' : 'calificada',
            grade: e.grade,
          }));
          const existing = s.courses.find((c) => sameName(c.name) === sameName(name));
          if (existing) {
            Object.assign(existing, { name, credits, evals });
            keep.add(existing.id);
            counts.updated += 1;
          } else {
            const color = COURSE_COLORS.find((c) => !usedColors.has(c.key))?.key
              ?? COURSE_COLORS[s.courses.length % COURSE_COLORS.length].key;
            usedColors.add(color);
            const id = uid('cur');
            s.courses.push({ id, name, credits, color, minGrade: 10.5, targetGrade: 15, evals });
            keep.add(id);
            counts.created += 1;
          }
        });

        if (removeOthers) {
          const before = s.courses.length;
          s.courses = s.courses.filter((c) => keep.has(c.id));
          counts.removed = before - s.courses.length;
        }
        if (start) s.settings.cycleStart = start;
      });

      const parts = [];
      if (counts.created) parts.push(`${counts.created} ${counts.created === 1 ? 'curso nuevo' : 'cursos nuevos'}`);
      if (counts.updated) parts.push(`${counts.updated} ${counts.updated === 1 ? 'actualizado' : 'actualizados'}`);
      if (counts.removed) parts.push(`${counts.removed} ${counts.removed === 1 ? 'quitado' : 'quitados'}`);
      toast(`Notas importadas: ${parts.join(', ')}`);
      return undefined;
    },
  });
}

/* ------------------------------- Cómo prepararte ------------------------------- */

const IA_TONE = { prohibido: 'badge-bad', restricciones: 'badge-warn', permitido: 'badge-ok' };

function iaBadge(ia) {
  if (!ia) return '';
  const key = /prohib/i.test(ia) ? 'prohibido' : /restric/i.test(ia) ? 'restricciones' : 'permitido';
  return `<span class="badge ${IA_TONE[key]}">IA: ${esc(ia)}</span>`;
}

/** Guías de estudio de las evaluaciones pendientes (vienen del plan de sílabos). */
function prepSection(course) {
  const pending = course.evals
    .filter((e) => !(e.status === 'calificada' && Number.isFinite(e.grade)))
    .filter((e) => (e.topics?.length || e.guide?.length))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.week ?? 99) - (b.week ?? 99));
  if (!pending.length) return '';
  const name = String(getState().settings.userName ?? '').trim().split(/\s+/)[0];

  return `
    <section class="card col-12" data-sec="Estudiar">
      <div class="card-head"><div>
        <h2>Cómo prepararte${name ? `, ${esc(name)}` : ''}</h2>
        <p class="sub">Temas que entran según el sílabo y un plan de estudio para cada evaluación pendiente</p>
      </div></div>
      <div class="stack" style="gap:12px">
        ${pending.map((e, index) => `
          <article class="prep">
            <div class="row between" style="flex-wrap:wrap">
              <div>
                <h3>${esc(e.name)} <span class="muted small">${formatGrade(e.weight)}% de la nota</span></h3>
                <p class="muted small">${evalWhen(e)}</p>
              </div>
              <div class="row-wrap">
                ${e.mode ? `<span class="badge">${esc(e.mode)}</span>` : ''}
                ${iaBadge(e.ia)}
                <button class="btn btn-sm" data-action="toggle-guide" data-id="${esc(e.id)}" aria-expanded="${index === 0}">Ver guía</button>
              </div>
            </div>
            <div id="guide-${esc(e.id)}" ${index === 0 ? '' : 'hidden'}>
              ${e.topics?.length ? `<p class="prep-label">Temas que entran</p><ul class="prep-list">${e.topics.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
              ${e.guide?.length ? `<p class="prep-label">Plan de estudio</p><ol class="prep-list">${e.guide.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}
            </div>
          </article>`).join('')}
      </div>
    </section>`;
}

/* ------------------------------ Importar plan de sílabos ------------------------------ */
// Archivo .json con { cycleStart, courses: [{ name, credits, evals: [{ name, week, date, weight,
// mode, ia, topics: [], guide: [] }] }], tasks: [{ title, category, priority, due }] }.
// Se fusiona con lo que ya tienes: las notas nunca se tocan.

const baseName = (value) => sameName(value).replace(/[\d\s]+$/, '').trim();

/** Decide qué evaluación existente corresponde a cada una del plan. */
function matchPlan(courseEvals, planEvals) {
  const used = new Set();
  return planEvals.map((pe) => {
    const sameWeight = courseEvals.filter((e) => !used.has(e.id) && Math.abs(e.weight - pe.weight) < 0.01);
    const match = sameWeight.find((e) => e.week === pe.week)
      ?? sameWeight.find((e) => baseName(e.name) === baseName(pe.name))
      ?? (sameWeight.length === 1 ? sameWeight[0] : null);
    if (match) used.add(match.id);
    return { plan: pe, match };
  });
}

function pickPlanFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    let plan;
    try {
      plan = JSON.parse(await file.text());
    } catch {
      toast('El archivo no es un JSON válido.', 'error');
      return;
    }
    if (!Array.isArray(plan?.courses) || !plan.courses.length) {
      toast('El archivo no trae cursos de un plan de sílabos.', 'error', 6000);
      return;
    }
    openPlanPreview(plan, file.name);
  });
  input.click();
}

function openPlanPreview(plan, fileName) {
  const state = getState();
  const summary = plan.courses.map((pc) => {
    const course = state.courses.find((c) => sameName(c.name) === sameName(pc.name));
    const pairs = course ? matchPlan(course.evals, pc.evals ?? []) : (pc.evals ?? []).map((pe) => ({ plan: pe, match: null }));
    const weekChanges = pairs.filter((p) => p.match && Number.isFinite(p.match.week) && p.match.week !== p.plan.week);
    return { pc, course, pairs, weekChanges, added: pairs.filter((p) => !p.match).length };
  });
  const tasks = Array.isArray(plan.tasks) ? plan.tasks.filter((t) => String(t?.title ?? '').trim()) : [];
  const guides = sum(summary, (s) => s.pairs.filter((p) => p.plan.guide?.length).length);

  openModal({
    title: 'Importar plan de sílabos',
    submitLabel: 'Importar plan',
    wide: true,
    bodyHTML: `
      <p class="soft">${esc(fileName)} trae ${plan.courses.length} cursos, ${guides} guías de estudio y ${tasks.length} tareas.
        Se actualizan nombres, semanas, fechas, modalidad y uso de IA de cada evaluación. <b>Tus notas no cambian.</b></p>
      <div class="import-list">
        ${summary.map((s) => `
          <div class="import-course" style="--course:${s.course ? courseColor(s.course) : 'var(--accent)'};grid-template-columns:1fr">
            <b>${esc(s.course?.name ?? s.pc.name)}</b>
            <div class="meta" style="grid-column:1">
              <span class="badge ${s.course ? 'badge-accent' : ''}">${s.course ? 'Se completa' : 'Curso nuevo'}</span>
              <span class="muted small">${s.pairs.length} evaluaciones${s.added && s.course ? `, ${s.added} nuevas` : ''}</span>
            </div>
            ${s.weekChanges.length ? `<ul class="warn-list" style="grid-column:1">${s.weekChanges.map((p) =>
              `<li>${esc(p.plan.name)}: el sílabo dice semana ${p.plan.week} (tenías semana ${p.match.week}).</li>`).join('')}</ul>` : ''}
          </div>`).join('')}
      </div>
      <div class="import-options">
        ${tasks.length ? `
          <label class="check-line">
            <input type="checkbox" name="replaceTasks" checked>
            <span><b>Reemplazar mis ${state.tasks.length} tareas actuales</b> por las ${tasks.length} tareas de preparación del plan.
              Si lo desmarcas, se agregan sin borrar nada.</span>
          </label>` : ''}
        ${plan.cycleStart ? `<p class="muted small">Inicio del ciclo: ${esc(formatDate(plan.cycleStart, { year: true }))} (lunes de la semana 1).</p>` : ''}
      </div>`,
    onSubmit(data) {
      const replaceTasks = data.replaceTasks === 'on';
      const counts = { updated: 0, added: 0 };
      update((s) => {
        summary.forEach(({ pc }) => {
          let course = s.courses.find((c) => sameName(c.name) === sameName(pc.name));
          if (!course) {
            const usedColors = new Set(s.courses.map((c) => c.color));
            course = {
              id: uid('cur'), name: pc.name, credits: Number(pc.credits) || 3,
              color: COURSE_COLORS.find((c) => !usedColors.has(c.key))?.key ?? 'blue',
              minGrade: 10.5, targetGrade: 15, evals: [],
            };
            s.courses.push(course);
          }
          matchPlan(course.evals, pc.evals ?? []).forEach(({ plan: pe, match }) => {
            const info = {
              name: String(pe.name ?? '').trim() || match?.name || 'Evaluación',
              week: Number.isFinite(pe.week) ? pe.week : match?.week ?? null,
              date: isValidISODate(pe.date) ? pe.date : match?.date ?? '',
              mode: String(pe.mode ?? '').trim(),
              ia: String(pe.ia ?? '').trim(),
              topics: Array.isArray(pe.topics) ? pe.topics.map(String) : [],
              guide: Array.isArray(pe.guide) ? pe.guide.map(String) : [],
            };
            if (match) {
              Object.assign(match, info);
              counts.updated += 1;
            } else {
              course.evals.push({ id: uid('eva'), ...info, weight: Number(pe.weight) || 0, status: 'pendiente', grade: null });
              counts.added += 1;
            }
          });
        });

        const fresh = tasks.map((t, index) => ({
          id: uid('tar'),
          title: String(t.title).trim(),
          category: ['Universidad', 'Personal'].includes(t.category) ? t.category : 'Universidad',
          priority: ['alta', 'media', 'baja'].includes(t.priority) ? t.priority : 'media',
          due: isValidISODate(t.due) ? t.due : '',
          done: false,
          createdAt: Date.now() + index,
        }));
        s.tasks = replaceTasks ? fresh : [...s.tasks, ...fresh];
        if (isValidISODate(plan.cycleStart)) s.settings.cycleStart = plan.cycleStart;
      });
      toast(`Plan importado: ${counts.updated} evaluaciones completadas${counts.added ? `, ${counts.added} nuevas` : ''} y ${tasks.length} tareas`);
      return undefined;
    },
  });
}

/* -------------------------------------- Render -------------------------------------- */

export function render(root, params = []) {
  const state = getState();
  const course = params[0] ? state.courses.find((c) => c.id === params[0]) : null;

  if (course) renderDetail(root, course);
  else renderList(root, state);

  root.addEventListener('click', (event) => {
    // Cierra el menú Importar al elegir una opción o al hacer clic fuera
    root.querySelectorAll('details.menu[open]').forEach((menu) => {
      if (!menu.contains(event.target) || event.target.closest('[data-action]')) menu.removeAttribute('open');
    });
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    const evaluation = course?.evals.find((e) => e.id === id);

    switch (action) {
      case 'new-course': openCourseForm(); break;
      case 'import-excel': pickExcelFile(); break;
      case 'import-plan': pickPlanFile(); break;
      case 'close-cycle': openCloseCycle(); break;
      case 'restore-cycle': restoreCycle(id); break;
      case 'delete-archive': deleteArchive(id); break;
      case 'toggle-guide': {
        const box = root.querySelector(`#guide-${CSS.escape(id)}`);
        if (box) { box.hidden = !box.hidden; button.setAttribute('aria-expanded', String(!box.hidden)); }
        break;
      }
      case 'edit-course': openCourseForm(course); break;
      case 'delete-course': deleteCourse(course); break;
      case 'new-eval': openEvalForm(course); break;
      case 'edit-eval': if (evaluation) openEvalForm(course, evaluation); break;
      case 'grade-eval': if (evaluation) openEvalForm(course, evaluation, { forceGraded: true }); break;
      case 'delete-eval': if (evaluation) deleteEval(course, evaluation); break;
      default: break;
    }
  });

  if (!course) return;

  // El simulador se actualiza mientras escribes, sin redibujar toda la vista
  root.addEventListener('input', (event) => {
    if (event.target.id === 'sim-target') {
      const value = toNumber(event.target.value);
      if (value === null || value < 0 || value > 20) return;
      update((s) => { s.courses.find((c) => c.id === course.id).targetGrade = value; }, { silent: true });
      const fresh = getState().courses.find((c) => c.id === course.id);
      const stats = courseStats(fresh);
      root.querySelector('#sim-target-result').innerHTML = neededBlock(stats, value);
      const mark = root.querySelector('.ruler-mark.target');
      if (mark) {
        mark.style.left = pct(value);
        mark.querySelector('span').textContent = `meta ${formatGrade(value)}`;
      }
    }
    if (event.target.id === 'sim-whatif') {
      const value = toNumber(event.target.value) ?? 0;
      whatIfByCourse[course.id] = value;
      const fresh = getState().courses.find((c) => c.id === course.id);
      root.querySelector('#sim-whatif-result').innerHTML = whatIfResult(courseStats(fresh), value);
    }
  });
}
