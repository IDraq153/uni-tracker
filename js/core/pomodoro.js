// js/core/pomodoro.js
// Temporizador Pomodoro compartido por Inicio y Enfoque.
// Vive en el módulo (no en el store) para que siga corriendo aunque cambies de página;
// al volver, la página se pinta con el tiempo actual. Cada bloque de enfoque terminado
// se guarda en state.focus.sessions con el curso que estabas estudiando.

import { getState, update, dailyLog, ensureDailyLog } from './store.js';
import { uid, esc, clamp, todayISO, formatClock, validatePositive } from './utils.js';
import { icon, toast, openModal, field, playChime } from './ui.js';

const MODE_LABEL = { work: 'Enfoque', rest: 'Descanso' };

const pomo = { mode: 'work', running: false, endAt: 0, remaining: null, intervalId: null, courseId: '' };

const radius = (big) => (big ? 92 : 54);
const ringLength = (big) => 2 * Math.PI * radius(big);

function total(mode = pomo.mode) {
  const config = getState().settings.pomodoro;
  return Math.max(1, Number(mode === 'work' ? config.work : config.rest) || 1) * 60;
}

function remaining() {
  if (pomo.running) return Math.max(0, Math.ceil((pomo.endAt - Date.now()) / 1000));
  return pomo.remaining ?? total();
}

/** Curso elegido para el enfoque (si todavía existe). */
export function focusCourse() {
  return getState().courses.find((c) => c.id === pomo.courseId) ?? null;
}

/** Actualiza solo las piezas del temporizador que cambian (sin redibujar la página). */
export function paintPomodoro() {
  const left = remaining();
  const baseTitle = document.body.dataset.title || 'Uni Tracker';
  document.title = pomo.running ? `${formatClock(left)} ${MODE_LABEL[pomo.mode]} | ${baseTitle}` : baseTitle;

  document.querySelectorAll('.pomo').forEach((box) => {
    const big = box.classList.contains('pomo-big');
    box.dataset.mode = pomo.mode;
    box.querySelector('.pomo-time').textContent = formatClock(left);
    box.querySelector('.pomo-mode').textContent = MODE_LABEL[pomo.mode];
    box.querySelector('.pomo-bar').style.strokeDashoffset = String(ringLength(big) * (1 - clamp(left / total(), 0, 1)));
    box.querySelector('[data-action="pomo-toggle"]').innerHTML = pomo.running
      ? `${icon('pause')}Pausar`
      : `${icon('play')}${pomo.remaining === null ? 'Iniciar' : 'Continuar'}`;
    box.querySelectorAll('[data-action="pomo-mode"]').forEach((chip) => chip.setAttribute('aria-pressed', String(chip.dataset.mode === pomo.mode)));
  });
  document.querySelectorAll('[data-pomo-count]').forEach((el) => { el.textContent = String(dailyLog(todayISO()).pomodoros || 0); });
}

function stop() {
  clearInterval(pomo.intervalId);
  pomo.intervalId = null;
  pomo.running = false;
}

function start() {
  pomo.endAt = Date.now() + remaining() * 1000;
  pomo.running = true;
  clearInterval(pomo.intervalId);
  pomo.intervalId = setInterval(() => {
    if (remaining() <= 0) complete();
    else paintPomodoro();
  }, 250);
  paintPomodoro();
}

function pause() {
  pomo.remaining = remaining();
  stop();
  paintPomodoro();
}

function reset() {
  stop();
  pomo.remaining = null;
  paintPomodoro();
}

function switchMode(mode) {
  stop();
  pomo.mode = mode;
  pomo.remaining = null;
  paintPomodoro();
}

function complete() {
  const finished = pomo.mode;
  const minutes = Math.round(total(finished) / 60);
  stop();
  pomo.mode = finished === 'work' ? 'rest' : 'work';
  pomo.remaining = null;

  if (finished === 'work') {
    const course = focusCourse();
    update((s) => {
      ensureDailyLog(s, todayISO()).pomodoros = (dailyLog(todayISO()).pomodoros || 0) + 1;
      s.focus.sessions.push({
        id: uid('foc'), date: todayISO(), minutes, at: Date.now(),
        courseId: course?.id ?? '', courseName: course?.name ?? '', color: course?.color ?? '',
      });
    });
  }

  if (getState().settings.pomodoro.sound) playChime('done');
  toast(finished === 'work' ? 'Pomodoro completado: toca descansar' : 'Descanso terminado: de vuelta al enfoque', 'info', 6000);
  paintPomodoro();

  document.querySelectorAll('.pomo').forEach((box) => {
    box.classList.remove('flash');
    void box.offsetWidth; // reinicia la animación
    box.classList.add('flash');
  });
}

export function openPomodoroSettings() {
  const config = getState().settings.pomodoro;
  openModal({
    title: 'Configurar Pomodoro',
    bodyHTML: `
      <div class="form-grid">
        ${field('Enfoque (minutos)', `<input class="input" name="work" type="number" min="1" max="120" step="1" value="${config.work}">`)}
        ${field('Descanso (minutos)', `<input class="input" name="rest" type="number" min="1" max="60" step="1" value="${config.rest}">`)}
      </div>
      <label class="check-line"><input type="checkbox" name="sound" ${config.sound ? 'checked' : ''}><span>Sonido suave al terminar</span></label>`,
    onSubmit(data) {
      const work = validatePositive(data.work, 'El tiempo de enfoque', { integer: true, max: 120 });
      if (!work.ok) return work.message;
      const rest = validatePositive(data.rest, 'El tiempo de descanso', { integer: true, max: 60 });
      if (!rest.ok) return rest.message;
      stop();
      pomo.remaining = null;
      update((s) => { s.settings.pomodoro = { work: work.value, rest: rest.value, sound: data.sound === 'on' }; });
      toast('Pomodoro actualizado');
      return undefined;
    },
  });
}

/** Marcado del temporizador. big = versión grande de la página Enfoque. */
export function pomodoroMarkup({ big = false } = {}) {
  const left = remaining();
  const len = ringLength(big);
  const r = radius(big);
  const size = (r + 6) * 2;
  const courses = getState().courses;
  return `
    <div class="pomo ${big ? 'pomo-big' : ''}" data-mode="${pomo.mode}">
      <div class="pomo-ring">
        <svg viewBox="0 0 ${size} ${size}" aria-hidden="true">
          <circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}"></circle>
          <circle class="bar pomo-bar" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-dasharray="${len}" stroke-dashoffset="${len * (1 - clamp(left / total(), 0, 1))}"></circle>
        </svg>
        <div class="pomo-center">
          <span class="pomo-time" role="timer">${formatClock(left)}</span>
          <span class="pomo-mode">${MODE_LABEL[pomo.mode]}</span>
        </div>
      </div>
      ${big ? `
        <label class="field pomo-course">
          <span>¿Qué vas a estudiar?</span>
          <select class="select" data-pomo-course>
            <option value="">General (sin curso)</option>
            ${courses.map((c) => `<option value="${esc(c.id)}" ${c.id === pomo.courseId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
        </label>` : ''}
      <div class="row-wrap" style="justify-content:center">
        <button class="btn btn-primary" data-action="pomo-toggle">${pomo.running ? `${icon('pause')}Pausar` : `${icon('play')}${pomo.remaining === null ? 'Iniciar' : 'Continuar'}`}</button>
        <button class="btn" data-action="pomo-reset">${icon('refresh')}Reiniciar</button>
      </div>
      <div class="row-wrap" style="justify-content:center">
        <button class="chip" data-action="pomo-mode" data-mode="work" aria-pressed="${pomo.mode === 'work'}">Enfoque ${getState().settings.pomodoro.work} min</button>
        <button class="chip" data-action="pomo-mode" data-mode="rest" aria-pressed="${pomo.mode === 'rest'}">Descanso ${getState().settings.pomodoro.rest} min</button>
      </div>
    </div>`;
}

/**
 * Atiende los botones y el selector del temporizador dentro de `root`.
 * Devuelve true si la acción era del Pomodoro.
 */
export function handlePomoAction(action, button) {
  switch (action) {
    case 'pomo-toggle': if (pomo.running) pause(); else start(); return true;
    case 'pomo-reset': reset(); return true;
    case 'pomo-mode': switchMode(button.dataset.mode); return true;
    case 'pomo-settings': openPomodoroSettings(); return true;
    default: return false;
  }
}

/** Engancha el selector de curso (solo existe en la versión grande). */
export function bindPomoCourse(root) {
  root.addEventListener('change', (event) => {
    if (!event.target.matches('[data-pomo-course]')) return;
    pomo.courseId = event.target.value;
  });
}
