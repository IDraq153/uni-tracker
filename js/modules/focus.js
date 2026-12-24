// js/modules/focus.js
// Página "Enfoque": Pomodoro grande eligiendo el curso que estudias, y cuánto tiempo
// le dedicas a cada curso (hoy, esta semana y los últimos 30 días).

import { getState, update } from '../core/store.js';
import {
  uid, esc, todayISO, addDays, weekdayIndex, formatDate, formatDuration, relativeDay,
  isValidISODate, validatePositive, sum,
} from '../core/utils.js';
import { icon, toast, confirmDialog, field } from '../core/ui.js';
import { pageHead, vBars, hBars } from '../core/visual.js';
import { pomodoroMarkup, paintPomodoro, handlePomoAction, bindPomoCourse } from '../core/pomodoro.js';

const WEEK_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/** Minutos por fecha. */
function minutesByDate(sessions) {
  const map = {};
  sessions.forEach((s) => { map[s.date] = (map[s.date] || 0) + (Number(s.minutes) || 0); });
  return map;
}

/** Días seguidos estudiando (cuenta hasta hoy, o hasta ayer si hoy aún no estudias). */
function studyStreak(byDate) {
  let day = todayISO();
  if (!byDate[day]) day = addDays(day, -1);
  let streak = 0;
  while (byDate[day]) { streak += 1; day = addDays(day, -1); }
  return streak;
}

function statsCards(state) {
  const today = todayISO();
  const sessions = state.focus.sessions;
  const byDate = minutesByDate(sessions);
  const monday = addDays(today, -(weekdayIndex() - 1));
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    return { label: WEEK_LETTERS[i], value: byDate[day] || 0, highlight: day === today, hint: `${formatDate(day, { weekday: true })}: ${formatDuration(byDate[day] || 0)}` };
  });
  const weekTotal = sum(week, (d) => d.value);

  const since = addDays(today, -29);
  const perCourse = {};
  sessions.filter((s) => s.date >= since).forEach((s) => {
    const key = s.courseId || 'general';
    perCourse[key] ??= { label: s.courseName || 'General', value: 0, color: s.color ? `var(--h-${s.color})` : 'var(--text-3)' };
    perCourse[key].value += Number(s.minutes) || 0;
  });
  const courseRows = Object.values(perCourse).sort((a, b) => b.value - a.value);

  return `
    <section class="card">
      <div class="card-head"><div><h2>Esta semana</h2><p class="sub">${formatDuration(weekTotal)} de estudio</p></div></div>
      ${vBars(week, { format: (m) => (m >= 60 ? `${Math.round((m / 60) * 10) / 10} h` : `${m}`), height: 130 })}
    </section>
    <section class="card">
      <div class="card-head"><div><h2>Por curso</h2><p class="sub">Últimos 30 días</p></div></div>
      ${courseRows.length
        ? hBars(courseRows, { format: (m) => formatDuration(m) })
        : '<div class="empty"><strong>Sin registros todavía</strong>Elige un curso y completa un Pomodoro, o registra un rato de estudio abajo.</div>'}
    </section>`;
}

function todayStrip(state) {
  const today = todayISO();
  const byDate = minutesByDate(state.focus.sessions);
  const todaySessions = state.focus.sessions.filter((s) => s.date === today).length;
  const stat = (value, label) => `<div class="mini-stat"><b class="num">${value}</b><span>${label}</span></div>`;
  return `
    <div class="mini-stats">
      ${stat(todaySessions, todaySessions === 1 ? 'bloque hoy' : 'bloques hoy')}
      ${stat(formatDuration(byDate[today] || 0), 'estudiado hoy')}
      ${stat(studyStreak(byDate), studyStreak(byDate) === 1 ? 'día de racha' : 'días de racha')}
    </div>`;
}

function logCard(state) {
  const recent = [...state.focus.sessions].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 8);
  return `
    <section class="card col-12" data-sec="Registro">
      <div class="card-head"><div><h2>Registro</h2><p class="sub">Tus últimos bloques de estudio</p></div></div>
      <form class="inline-form" data-form="focus-log">
        ${field('Curso', `<select class="select" name="course"><option value="">General</option>${state.courses.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>`, { wide: true })}
        ${field('Minutos', '<input class="input" name="minutes" type="number" min="5" max="600" step="5" value="30">')}
        ${field('Fecha', `<input class="input" name="date" type="date" value="${todayISO()}">`)}
        <button class="btn" type="submit">${icon('plus')}Registrar estudio</button>
      </form>
      ${recent.length ? `
        <div class="list" style="margin-top:10px">
          ${recent.map((s) => `
            <div class="list-row">
              <span class="dot" style="--course:${s.color ? `var(--h-${esc(s.color)})` : 'var(--text-3)'}"></span>
              <span class="grow title">${esc(s.courseName || 'General')}</span>
              <span class="muted small">${esc(relativeDay(s.date))}</span>
              <b class="num">${formatDuration(s.minutes)}</b>
              <button class="icon-btn danger" data-action="delete-focus" data-id="${esc(s.id)}" aria-label="Borrar registro" title="Borrar">${icon('trash')}</button>
            </div>`).join('')}
        </div>` : ''}
    </section>`;
}

export function render(root) {
  const state = getState();
  root.innerHTML = `
    ${pageHead({ ico: 'timer', title: 'Enfoque', sub: 'Estudia por bloques y mira a qué curso le dedicas tu tiempo',
      actions: `<button class="btn" data-action="pomo-settings">${icon('sliders')}Configurar</button>` })}
    <div class="grid grid-12">
      <section class="card col-7 focus-card" data-sec="Reloj">
        ${pomodoroMarkup({ big: true })}
        ${todayStrip(state)}
      </section>
      <div class="dash-col col-5" data-sec="Gráficos">${statsCards(state)}</div>
      ${logCard(state)}
    </div>`;

  bindPomoCourse(root);
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    if (handlePomoAction(button.dataset.action, button)) return;
    if (button.dataset.action === 'delete-focus') {
      const { id } = button.dataset;
      confirmDialog({ title: 'Borrar registro', message: 'Se borrará este bloque de estudio de tus estadísticas.', confirmLabel: 'Borrar' }).then((ok) => {
        if (!ok) return;
        update((s) => { s.focus.sessions = s.focus.sessions.filter((x) => x.id !== id); });
        toast('Registro borrado');
      });
    }
  });

  root.addEventListener('submit', (event) => {
    const form = event.target.closest('form[data-form="focus-log"]');
    if (!form) return;
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    const minutes = validatePositive(data.minutes, 'Los minutos', { integer: true, max: 600 });
    if (!minutes.ok) { toast(minutes.message, 'error'); return; }
    const date = isValidISODate(data.date) ? data.date : todayISO();
    const course = getState().courses.find((c) => c.id === data.course) ?? null;
    update((s) => s.focus.sessions.push({
      id: uid('foc'), date, minutes: minutes.value, at: Date.now(),
      courseId: course?.id ?? '', courseName: course?.name ?? '', color: course?.color ?? '',
    }));
    toast(`Registrado: ${formatDuration(minutes.value)} de ${course ? course.name : 'estudio'}`);
  });

  paintPomodoro();
}
