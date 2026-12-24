// js/modules/calendar.js
// Página "Calendario": mes completo con tus evaluaciones (en el color de cada curso)
// y tus tareas con fecha. Al hacer clic en un día ves su detalle a la derecha.

import { getState, update } from '../core/store.js';
import {
  uid, esc, todayISO, addDays, daysBetween, weekdayIndex, isValidISODate, formatDate,
  relativeDay, formatGrade, validateRequired, DAYS_SHORT,
} from '../core/utils.js';
import { icon, toast } from '../core/ui.js';
import { pageHead } from '../core/visual.js';
import { isPublished } from '../core/device.js';
import { courseColor } from './courses.js';
import { planSessionsOn, dayDetailHTML, togglePlanSession, togglePlanSkip } from './plan.js';
import { PLAN_START, PLAN_END, MILESTONES, areaColor, blockMinutes } from '../core/planData.js';

// Estado de la vista (no se guarda): mes que estás viendo y día elegido
const cal = { offset: 0, selected: todayISO(), view: 'mes' };

const monthOffsetOf = (iso) => {
  const now = new Date();
  return (Number(iso.slice(0, 4)) - now.getFullYear()) * 12 + (Number(iso.slice(5, 7)) - 1 - now.getMonth());
};

const MONTH_FMT = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric' });
const LONG_FMT = new Intl.DateTimeFormat('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });

const isGraded = (e) => e.status === 'calificada' && Number.isFinite(e.grade);

/** Todo lo que tiene fecha: evaluaciones de tus cursos y tareas. */
function datedItems(state) {
  const items = [];
  state.courses.forEach((course) => {
    course.evals.forEach((e) => {
      if (!isValidISODate(e.date)) return;
      items.push({
        kind: 'eval', date: e.date, title: e.name, course: course.name, color: courseColor(course),
        weight: e.weight, done: isGraded(e), grade: e.grade, href: `#/cursos/${encodeURIComponent(course.id)}`,
      });
    });
  });
  state.tasks.forEach((t) => {
    if (!isValidISODate(t.due)) return;
    items.push({ kind: 'task', id: t.id, date: t.due, title: t.title, course: t.category, done: Boolean(t.done) });
  });
  // Plan de vacaciones: un resumen por día (las sesiones se ven al elegir el día) y las fechas clave
  if (state.plan?.applied) {
    for (let d = PLAN_START; d <= PLAN_END; d = addDays(d, 1)) {
      const sessions = planSessionsOn(state, d);
      if (!sessions.length) continue;
      items.push({
        kind: 'plan', date: d, count: sessions.length, done: sessions.every((x) => x.done), skipped: sessions.some((x) => x.skipped),
        minutes: sessions.reduce((acc, x) => acc + blockMinutes(x.block.start, x.block.end), 0),
      });
    }
    MILESTONES.forEach((m) => items.push({ kind: 'milestone', date: m.date, title: m.title, detail: m.detail, color: areaColor(m.area), done: m.date < todayISO() }));
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}

/** Semanas (de lunes a domingo) que cubren el mes. */
function monthWeeks(first) {
  const firstIso = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}-01`;
  const start = addDays(firstIso, -(weekdayIndex(firstIso) - 1));
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const lastIso = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
  const weeks = [];
  for (let monday = start; monday <= lastIso; monday = addDays(monday, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
  }
  return weeks;
}

function itemChip(item) {
  if (item.kind === 'plan') {
    return `<span class="cal-item is-plan ${item.done ? 'is-done' : ''} ${item.skipped ? 'is-skipped' : ''}" style="--course:var(--h-violet)" title="${item.count} sesiones del plan${item.skipped ? ' (con tema postergado)' : ''}">Plan ${Math.round(item.minutes / 6) / 10} h${item.skipped ? ' · postergado' : ''}</span>`;
  }
  if (item.kind === 'milestone') {
    return `<span class="cal-item ${item.done ? 'is-done' : ''}" style="--course:${item.color}" title="${esc(item.title)}">${esc(item.title)}</span>`;
  }
  if (item.kind === 'eval') {
    return `<span class="cal-item ${item.done ? 'is-done' : ''}" style="--course:${item.color}" title="${esc(item.title)} (${esc(item.course)}, ${formatGrade(item.weight)}%)">${esc(item.title)}</span>`;
  }
  return `<span class="cal-item is-task ${item.done ? 'is-done' : ''}" title="Tarea: ${esc(item.title)}">${icon('check')}${esc(item.title)}</span>`;
}

function monthCard(state, items) {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + cal.offset, 1);
  const month = first.getMonth();
  const today = todayISO();
  const weeks = monthWeeks(first);
  const byDate = {};
  items.forEach((it) => { (byDate[it.date] ??= []).push(it); });
  const cycleStart = isValidISODate(state.settings.cycleStart) ? state.settings.cycleStart : '';

  return `
    <section class="card col-8 cal-card">
      <div class="card-head">
        <h2 class="cal-title">${esc(MONTH_FMT.format(first))}</h2>
        <div class="row" style="gap:4px">
          <button class="btn btn-sm" data-action="cal-today">Hoy</button>
          <button class="icon-btn" data-action="cal-prev" aria-label="Mes anterior" title="Mes anterior">${icon('chevron-left')}</button>
          <button class="icon-btn" data-action="cal-next" aria-label="Mes siguiente" title="Mes siguiente">${icon('chevron-right')}</button>
        </div>
      </div>
      <div class="cal-grid ${cycleStart ? 'with-weeks' : ''}" role="grid" aria-label="Calendario de ${esc(MONTH_FMT.format(first))}">
        ${cycleStart ? '<div class="cal-dow cal-wk" title="Semana del ciclo">Sem.</div>' : ''}
        ${DAYS_SHORT.map((d) => `<div class="cal-dow">${d}</div>`).join('')}
        ${weeks.map((days) => {
          const weekNo = cycleStart ? Math.floor(daysBetween(cycleStart, days[0]) / 7) + 1 : 0;
          return `
            ${cycleStart ? `<div class="cal-wk">${weekNo >= 1 && weekNo <= 20 ? `S${weekNo}` : ''}</div>` : ''}
            ${days.map((day) => {
              const list = byDate[day] ?? [];
              const outside = Number(day.slice(5, 7)) - 1 !== month;
              return `
                <button class="cal-day ${outside ? 'is-out' : ''} ${day === today ? 'is-today' : ''} ${day === cal.selected ? 'is-selected' : ''}"
                  data-action="cal-pick" data-date="${day}" aria-label="${esc(LONG_FMT.format(new Date(`${day}T12:00`)))}${list.length ? `, ${list.length} pendientes` : ''}">
                  <span class="cal-num">${Number(day.slice(8))}</span>
                  ${list.slice(0, 3).map(itemChip).join('')}
                  ${list.length > 3 ? `<span class="cal-more">+${list.length - 3} más</span>` : ''}
                </button>`;
            }).join('')}`;
        }).join('')}
      </div>
    </section>`;
}

function dayCard(state, items) {
  const list = items.filter((it) => it.date === cal.selected && it.kind !== 'plan');
  const date = new Date(`${cal.selected}T12:00`);
  return `
    <section class="card">
      <div class="card-head"><div><h2 class="cap">${esc(LONG_FMT.format(date))}</h2><p class="sub">${esc(relativeDay(cal.selected))}</p></div></div>
      ${list.length ? `
        <div class="list">
          ${list.map((it) => it.kind === 'milestone' ? `
            <div class="list-row ${it.done ? 'done' : ''}">
              <span class="kind-ico" style="--course:${it.color}">${icon('target')}</span>
              <div class="grow"><p class="title">${esc(it.title)}</p><p class="muted small">${esc(it.detail)}</p></div>
            </div>` : it.kind === 'eval' ? `
            <a class="list-row" href="${it.href}">
              <span class="kind-ico" style="--course:${it.color}">${icon('target')}</span>
              <div class="grow"><p class="title">${esc(it.title)}</p><p class="muted small">${esc(it.course)}, ${formatGrade(it.weight)}% de la nota</p></div>
              ${it.done ? `<span class="tag tag-ok">Nota ${formatGrade(it.grade)}</span>` : ''}
            </a>` : `
            <div class="list-row ${it.done ? 'done' : ''}">
              <button class="check" role="checkbox" aria-checked="${it.done}" data-action="cal-toggle-task" data-id="${esc(it.id)}" aria-label="Marcar ${esc(it.title)}">${icon('check')}</button>
              <div class="grow"><p class="title">${esc(it.title)}</p><p class="muted small">Tarea, ${esc(it.course)}</p></div>
            </div>`).join('')}
        </div>` : '<p class="muted small">Sin evaluaciones ni tareas este día.</p>'}
      <form class="cal-add" data-form="cal-task">
        <input class="input" name="title" maxlength="120" placeholder="Agregar tarea para este día">
        <button class="btn" type="submit" aria-label="Agregar tarea">${icon('plus')}</button>
      </form>
    </section>`;
}

function upcomingCard(items) {
  const today = todayISO();
  const limit = addDays(today, 30);
  const next = items.filter((it) => it.kind === 'eval' && !it.done && it.date >= today && it.date <= limit);
  return `
    <section class="card">
      <div class="card-head"><div><h2>Próximas evaluaciones</h2><p class="sub">Siguientes 30 días</p></div></div>
      ${next.length ? `
        <div class="list">
          ${next.map((it) => `
            <a class="list-row" href="${it.href}">
              <span class="date-chip"><b>${esc(formatDate(it.date).split(' ')[0])}</b><span>${esc(formatDate(it.date).split(' ')[1] ?? '')}</span></span>
              <div class="grow"><p class="title">${esc(it.title)}</p><p class="muted small row" style="gap:6px"><span class="dot" style="--course:${it.color}"></span>${esc(it.course)}</p></div>
              <span class="tag">${esc(relativeDay(it.date))}</span>
            </a>`).join('')}
        </div>` : '<div class="empty"><strong>Sin evaluaciones cerca</strong>Cuando cargues tus sílabos, aquí verás lo que viene.</div>'}
    </section>`;
}

function dayView(state, items) {
  const sessions = planSessionsOn(state, cal.selected);
  const date = new Date(`${cal.selected}T12:00`);
  return `
    <div class="day-bar">
      <button class="btn" data-action="cal-back">${icon('chevron-left')} Calendario</button>
      <button class="icon-btn" data-action="cal-day-prev" aria-label="Día anterior" title="Día anterior">${icon('chevron-left')}</button>
      <h2 class="cap">${esc(LONG_FMT.format(date))}<span class="muted small"> ${esc(relativeDay(cal.selected))}</span></h2>
      <button class="icon-btn" data-action="cal-day-next" aria-label="Día siguiente" title="Día siguiente">${icon('chevron-right')}</button>
      <button class="btn btn-sm" data-action="cal-day-today">Hoy</button>
    </div>
    <div class="grid grid-12">
      ${isPublished() ? '' : `<div class="dash-col col-8">
        ${sessions.length ? dayDetailHTML(sessions, cal.selected) : '<section class="card"><p class="muted small">No hay sesiones del plan este día.</p></section>'}
      </div>`}
      <div class="dash-col ${isPublished() ? 'col-12' : 'col-4'}">${dayCard(state, items)}</div>
    </div>`;
}

export function render(root) {
  const state = getState();
  const items = datedItems(state);
  root.innerHTML = cal.view === 'dia' ? `
    ${pageHead({ ico: 'calendar', title: 'Calendario', sub: 'Detalle del día' })}
    ${dayView(state, items)}` : `
    ${pageHead({ ico: 'calendar', title: 'Calendario', sub: 'Tus evaluaciones y tareas con fecha. Haz clic en un día para verlo completo.' })}
    <div class="grid grid-12">
      ${monthCard(state, items)}
      <div class="dash-col col-4">
        ${upcomingCard(items)}
      </div>
    </div>`;

  // Redibuja solo esta página (navegar meses o elegir un día no cambia tus datos)
  const redraw = () => {
    const fresh = document.createElement('div');
    fresh.className = 'view';
    root.replaceWith(fresh);
    render(fresh);
  };

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    switch (button.dataset.action) {
      case 'cal-prev': cal.offset -= 1; redraw(); break;
      case 'cal-next': cal.offset += 1; redraw(); break;
      case 'cal-today': cal.offset = 0; cal.selected = todayISO(); redraw(); break;
      case 'plan-toggle': togglePlanSession(button.dataset.key); break;
      case 'plan-skip': {
        const { area, date } = button.dataset;
        const was = Boolean(getState().plan?.skips?.[area]?.includes(date));
        togglePlanSkip(area, date);
        toast(was ? 'Postergación deshecha' : 'Tema postergado: pasa a tu próxima sesión');
        break;
      }
      case 'cal-pick': cal.selected = button.dataset.date; cal.view = 'dia'; redraw(); break;
      case 'cal-back': cal.view = 'mes'; cal.offset = monthOffsetOf(cal.selected); redraw(); break;
      case 'cal-day-prev': cal.selected = addDays(cal.selected, -1); redraw(); break;
      case 'cal-day-next': cal.selected = addDays(cal.selected, 1); redraw(); break;
      case 'cal-day-today': cal.selected = todayISO(); redraw(); break;
      case 'cal-toggle-task':
        update((s) => { const t = s.tasks.find((x) => x.id === button.dataset.id); if (t) t.done = !t.done; });
        break;
      default: break;
    }
  });

  root.addEventListener('submit', (event) => {
    const form = event.target.closest('form[data-form="cal-task"]');
    if (!form) return;
    event.preventDefault();
    const title = validateRequired(new FormData(form).get('title'), 'La tarea');
    if (!title.ok) { toast(title.message, 'error'); return; }
    update((s) => s.tasks.push({
      id: uid('tar'), title: title.value, category: 'Universidad', priority: 'media',
      due: cal.selected, done: false, createdAt: Date.now(),
    }));
    toast(`Tarea agregada para el ${formatDate(cal.selected)}`);
  });
}
