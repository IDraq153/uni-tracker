// js/modules/dashboard.js
// Página "Inicio": tu día, lo que tienes pendiente, tus promedios en un vistazo,
// Pomodoro y hábitos de estudio.

import { getState, update, dailyLog } from '../core/store.js';
import {
  esc, todayISO, weekdayIndex, daysBetween, timeToMinutes,
  formatDate, formatLongDate, relativeDay, formatGrade, greeting,
} from '../core/utils.js';
import { icon, toast, openModal, field } from '../core/ui.js';
import { pomodoroMarkup, paintPomodoro, handlePomoAction } from '../core/pomodoro.js';
import { ring, dayStrip } from '../core/visual.js';
import { cycleStats, courseColor } from './courses.js';
import { blocksForDay, visibleBlocks, habitStreak, sortTasks, blockColor as blockColorVar, BLOCK_TYPES } from './schedule.js';
import { nextUp, nextUpText } from '../core/next.js';
import { isMobile, isPublished } from '../core/device.js';
import { pickBackup } from './settings.js';
import { userName, recordCycles, meritAverage } from './record.js';

/* ------------------------------------ Pomodoro ------------------------------------ */

function pomodoroCard() {
  return `
    <section class="card">
      <div class="card-head">
        <div><h2>Pomodoro</h2><p class="sub"><span data-pomo-count>${dailyLog(todayISO()).pomodoros || 0}</span> completados hoy</p></div>
        <div class="row" style="gap:2px">
          <a class="btn btn-ghost btn-sm" href="#/enfoque" title="Elegir curso y ver tus estadísticas">Enfoque${icon('chevron-right')}</a>
          <button class="icon-btn" data-action="pomo-settings" aria-label="Configurar Pomodoro" title="Configurar">${icon('sliders')}</button>
        </div>
      </div>
      ${pomodoroMarkup()}
    </section>`;
}

/* ------------------------------- Datos de la vista ------------------------------- */

/** Evaluaciones pendientes y tareas con fecha, ordenadas por cercanía. */
function upcomingItems(state, today) {
  const items = [];

  state.courses.forEach((course) => {
    course.evals.forEach((evaluation) => {
      const graded = evaluation.status === 'calificada' && Number.isFinite(evaluation.grade);
      if (graded || !evaluation.date) return;
      const diff = daysBetween(today, evaluation.date);
      if (diff < -7 || diff > 21) return;
      items.push({
        kind: 'eval', date: evaluation.date, diff,
        title: evaluation.name, context: course.name, color: courseColor(course),
        extra: `${formatGrade(evaluation.weight)}% de la nota`, href: `#/cursos/${encodeURIComponent(course.id)}`,
      });
    });
  });

  state.tasks.forEach((task) => {
    if (task.done || !task.due) return;
    const diff = daysBetween(today, task.due);
    if (diff > 21) return;
    items.push({ kind: 'task', id: task.id, date: task.due, diff, title: task.title, context: task.category, extra: `Prioridad ${task.priority}` });
  });

  return items.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}

/** Resumen del día en chips con íconos (en vez de una frase larga). */
function daySummary({ classesToday, nextEval, pendingTasks }) {
  const chip = (ico, text, href) => `<a class="day-chip" href="${href}">${icon(ico)}${text}</a>`;
  return [
    chip('calendar', classesToday ? `${classesToday} ${classesToday === 1 ? 'clase hoy' : 'clases hoy'}` : 'Sin clases hoy', '#/horario'),
    chip('check', `${pendingTasks} ${pendingTasks === 1 ? 'tarea pendiente' : 'tareas pendientes'}`, '#/horario/tareas'),
    nextEval ? chip('target', `${esc(nextEval.title)}, ${esc(relativeDay(nextEval.date))}`, nextEval.href) : '',
  ].join('');
}

/* ------------------------------------ Tarjetas ------------------------------------ */

/** Tus tres promedios en anillos; cada uno lleva a donde se explica. */
function averagesCard(state) {
  const cycles = recordCycles(state);
  const last = cycles[cycles.length - 1];
  const merit = meritAverage(cycles);
  const cycle = cycleStats(state.courses);
  return `
    <section class="card">
      <div class="card-head">
        <h2>Tus promedios</h2>
        <a class="btn btn-ghost btn-sm" href="#/rendimiento">Ver rendimiento${icon('chevron-right')}</a>
      </div>
      <div class="rings-row">
        <a href="#/rendimiento" title="Promedio ponderado acumulado">${ring({ value: last?.ppa, color: 'var(--h-blue)', size: 84, stroke: 7, label: 'PPA' })}</a>
        <a href="#/rendimiento" title="Promedio de tus últimos 3 ciclos">${ring({ value: merit?.value, color: 'var(--h-violet)', size: 84, stroke: 7, label: 'Mérito' })}</a>
        <a href="#/cursos" title="Promedio de tus cursos actuales">${ring({ value: cycle.average ?? undefined, color: 'var(--h-green)', size: 84, stroke: 7, label: state.courses.length ? 'Este ciclo' : 'Sin cursos' })}</a>
      </div>
    </section>`;
}

function upcomingCard(items, limit = 7) {
  const visible = items.slice(0, limit);
  return `
    <section class="card">
      <div class="card-head">
        <h2>Pendientes</h2>
        <a class="btn btn-ghost btn-sm" href="#/horario/tareas">Ver todas${icon('chevron-right')}</a>
      </div>
      ${visible.length ? `
        <div class="list">
          ${visible.map((item) => {
            const [dayNumber, month] = formatDate(item.date).split(' ');
            const urgency = item.diff <= 2 ? 'tag-warn' : '';
            return `
              <div class="list-row">
                ${item.kind === 'task'
                  ? `<button class="check" role="checkbox" aria-checked="false" data-action="complete-task" data-id="${esc(item.id)}" aria-label="Completar ${esc(item.title)}" title="Marcar como hecha">${icon('check')}</button>`
                  : `<span class="kind-ico" style="--course:${item.color}" title="Evaluación">${icon('target')}</span>`}
                <div class="grow">
                  <p class="title">${item.kind === 'eval' ? `<a href="${item.href}">${esc(item.title)}</a>` : esc(item.title)}</p>
                  <p class="muted small">${esc(item.context)}${item.kind === 'eval' ? `, ${esc(item.extra)}` : ''}</p>
                </div>
                <span class="tag ${urgency}" title="${esc(dayNumber)} ${esc(month ?? '')}">${esc(item.diff < 0 ? `Atrasada ${relativeDay(item.date)}` : relativeDay(item.date))}</span>
              </div>`;
          }).join('')}
        </div>
        ${items.length > visible.length ? `<p class="muted small" style="margin-top:8px">Y ${items.length - visible.length} más en las próximas semanas.</p>` : ''}` : `
        <div class="empty"><strong>Nada pendiente</strong>No tienes evaluaciones ni tareas con fecha en las próximas 3 semanas.</div>`}
    </section>`;
}

function habitsCard(state, today) {
  return `
    <section class="card">
      <div class="card-head">
        <h2>Hábitos de estudio</h2>
        <a class="btn btn-ghost btn-sm" href="#/horario/tareas">Editar</a>
      </div>
      ${state.habits.length ? `
        <div class="list">
          ${state.habits.map((habit) => {
            const streak = habitStreak(habit, today);
            return `
              <div class="list-row ${habit.log[today] ? 'done' : ''}">
                <button class="check" role="checkbox" aria-checked="${Boolean(habit.log[today])}" data-action="toggle-habit" data-id="${esc(habit.id)}" aria-label="Marcar ${esc(habit.name)}">${icon('check')}</button>
                <span class="grow title">${esc(habit.name)}</span>
                ${streak ? `<span class="streak ${streak >= 3 ? 'hot' : ''}" title="${streak} días seguidos">${icon('flame')}${streak}</span>` : ''}
              </div>`;
          }).join('')}
        </div>` : '<p class="muted small">Agrega hábitos en Horario, pestaña Tareas y hábitos.</p>'}
    </section>`;
}

function dayCard(state, weekday) {
  const blocks = blocksForDay(state, weekday);
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return `
    <section class="card">
      <div class="card-head">
        <h2>Tu día</h2>
        <a class="btn btn-ghost btn-sm" href="#/horario">Ver semana${icon('chevron-right')}</a>
      </div>
      ${dayStrip(blocks, { nowMinutes, colorFor: (b) => blockColorVar(b, state.courses) })}
      ${blocks.length ? `
        <div class="timeline">
          ${blocks.map((block) => {
            const start = timeToMinutes(block.start);
            const end = timeToMinutes(block.end);
            const isNow = nowMinutes >= start && nowMinutes < end;
            const typeName = { clase: 'Clase', estudio: 'Estudio', gym: 'Gym', libre: 'Tiempo libre' }[block.type] ?? 'Bloque';
            return `
              <div class="timeline-row type-${esc(block.type)} ${isNow ? 'now' : ''}" style="${blockColorVar(block, state.courses)}">
                <span class="num soft">${block.start} a ${block.end}</span>
                <span class="title"><b>${esc(block.title)}</b>${block.room ? ` <span class="muted small">${esc(block.room)}</span>` : ''}</span>
                <span>${isNow ? '<span class="tag tag-accent">Ahora</span>' : `<span class="muted small">${typeName}</span>`}</span>
              </div>`;
          }).join('')}
        </div>` : '<p class="muted small" style="margin-top:10px">Hoy no tienes nada en tu horario.</p>'}
    </section>`;
}

function openNameForm() {
  openModal({
    title: 'Tu nombre',
    bodyHTML: field('¿Cómo quieres que te llame la app?', `<input class="input" name="name" maxlength="40" value="${esc(getState().settings.userName ?? '')}" placeholder="Ej. Alex">`),
    onSubmit(data) {
      const name = String(data.name ?? '').trim();
      update((s) => { s.settings.userName = name; });
      toast(name ? `Listo, ${name.split(/\s+/)[0]}` : 'Nombre quitado');
      return undefined;
    },
  });
}

/** Versión publicada recién instalada (sin nada todavía): invita a traer el respaldo del PC. */
function bringDataCard(state) {
  const empty = !state.courses.length && !state.schedule.blocks.length && !state.record.cycles.length
    && !state.tasks.length && !state.notes.length && !state.archive.length;
  if (!isPublished() || !empty) return '';
  return `
    <section class="card bring-card" data-sec="Hoy">
      <h2>Trae tus datos</h2>
      <p class="soft small">Exporta un respaldo en tu PC (Ajustes) e impórtalo aquí.</p>
      <button class="btn btn-primary" data-action="import-backup">${icon('upload')}Importar respaldo</button>
    </section>`;
}

/* ------------------------------------- Celular ------------------------------------- */

/** Tarjeta "Qué sigue": próxima clase, aula, hora y cuánto falta, con la franja de hoy. */
function nextCardBody(state, now) {
  const next = nextUp(visibleBlocks(state.schedule.blocks), now);
  if (!next) {
    return `<div class="empty"><strong>Nada en tu horario</strong><a class="btn btn-primary" href="#/horario">Ir a Horario</a></div>`;
  }
  const { block } = next;
  const today = blocksForDay(state, weekdayIndex(now));
  const type = BLOCK_TYPES.find((t) => t.key === block.type)?.label ?? 'Bloque';
  return `
    <div class="next-top"><h2>Qué sigue</h2>${block.type === 'clase' ? '' : `<span class="tag">${esc(type)}</span>`}</div>
    <div class="next-main" style="${blockColorVar(block, state.courses)}">
      <p class="next-name">${esc(block.title)}</p>
      <p class="next-meta">${block.room ? `<span class="next-room">${esc(block.room)}</span>` : ''}<span class="num">${esc(block.start)} a ${esc(block.end)}</span></p>
    </div>
    <p class="next-when ${next.ongoing ? 'is-now' : ''}">${icon('clock')}<span>${esc(nextUpText(next))}</span></p>
    ${today.length ? dayStrip(today, { nowMinutes: now.getHours() * 60 + now.getMinutes(), colorFor: (b) => blockColorVar(b, state.courses) }) : ''}`;
}

function mobileAverages(state) {
  const merit = meritAverage(recordCycles(state));
  const cycle = cycleStats(state.courses);
  return `
    <section class="card" data-sec="Hoy">
      <div class="rings-row">
        <a href="#/notas">${ring({ value: cycle.average ?? undefined, color: 'var(--h-blue)', size: 116, stroke: 10, label: 'Este ciclo' })}</a>
        <a href="#/rendimiento">${ring({ value: merit?.value, color: 'var(--h-violet)', size: 116, stroke: 10, label: 'Mérito' })}</a>
      </div>
    </section>`;
}

/** Cada 30 s cambia solo la tarjeta "Qué sigue". Devuelve la función que apaga el temporizador. */
function watchNext(card) {
  let shown = '';
  const paint = () => {
    const html = nextCardBody(getState(), new Date());
    if (html !== shown) { shown = html; card.innerHTML = html; }
  };
  paint();
  const timer = setInterval(paint, 30000);
  document.addEventListener('visibilitychange', paint); // al volver a la app, al instante
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', paint);
  };
}

/* --------------------------------------- Render --------------------------------------- */

export function render(root) {
  const state = getState();
  const today = todayISO();
  const weekday = weekdayIndex();
  const now = new Date();
  const name = userName(state);

  const items = upcomingItems(state, today);
  const summary = daySummary({
    classesToday: blocksForDay(state, weekday).filter((b) => b.type === 'clase').length,
    nextEval: items.find((item) => item.kind === 'eval' && item.diff >= 0) ?? null,
    pendingTasks: sortTasks(state.tasks).filter((t) => !t.done).length,
  });

  const mobile = isMobile();
  if (mobile) {
    root.innerHTML = `
      <header class="page-head">
        <div class="page-title">
          <p class="page-date">${esc(formatLongDate(now))}</p>
          <h1>${esc(greeting(now))}${name ? `, ${esc(name)}` : ''}</h1>
        </div>
      </header>
      <div class="dash-col">
        ${bringDataCard(state)}
        <section class="card next-card" data-sec="Hoy" data-next aria-live="polite"></section>
        ${mobileAverages(state)}
        <div class="dash-col" data-sec="Pendientes">${upcomingCard(items, 5)}</div>
        <div class="dash-col" data-sec="Estudio">${pomodoroCard()}${habitsCard(state, today)}</div>
      </div>`;
  } else root.innerHTML = `
    <header class="page-head">
      <div class="page-title">
        <p class="page-date">${esc(formatLongDate(now))}</p>
        <h1>${esc(greeting(now))}${name ? `, ${esc(name)}` : ''}</h1>
        <div class="day-chips">${summary}</div>
      </div>
      <div class="head-actions">
        <button class="btn btn-ghost btn-sm" data-action="edit-name">${icon('edit')}${name ? 'Cambiar nombre' : '¿Cómo te llamas?'}</button>
      </div>
    </header>

    <div class="grid grid-12">
      ${bringDataCard(state)}
      <div class="dash-col col-8">
        ${dayCard(state, weekday)}
        ${upcomingCard(items, 8)}
      </div>
      <div class="dash-col col-4">
        ${averagesCard(state)}
        ${pomodoroCard()}
        ${habitsCard(state, today)}
      </div>
    </div>
  `;

  /* ----- Clics ----- */
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    if (handlePomoAction(action, button)) return;

    switch (action) {
      case 'import-backup': pickBackup(); break;
      case 'edit-name': openNameForm(); break;
      case 'complete-task':
        update((s) => { s.tasks.find((t) => t.id === id).done = true; });
        toast('Tarea completada');
        break;
      case 'toggle-habit':
        update((s) => {
          const habit = s.habits.find((h) => h.id === id);
          if (habit.log[today]) delete habit.log[today];
          else habit.log[today] = true;
        });
        break;
      default: break;
    }
  });

  paintPomodoro();
  return mobile ? watchNext(root.querySelector('[data-next]')) : undefined;
}
