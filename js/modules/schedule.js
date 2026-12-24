// js/modules/schedule.js
// Organizador de vida: horario semanal en grilla (con detección de cruces),
// gestor de tareas por categoría y checklist diario de hábitos.

import { getState, update } from '../core/store.js';
import {
  DAYS, uid, esc, sum, todayISO, addDays, lastNDays, weekdayIndex, daysBetween,
  timeToMinutes, minutesToTime, rangesOverlap, formatDate, relativeDay, formatDuration,
  validateRequired, validateTimeRange,
} from '../core/utils.js';
import { icon, toast, openModal, confirmDialog, field } from '../core/ui.js';
import { courseColor } from './courses.js';
import { pageHead } from '../core/visual.js';
import { areaColor, PLAN_START, PLAN_END } from '../core/planData.js';
import { isMobile } from '../core/device.js';

/** Normaliza un nombre para comparar cursos y bloques ("Cálculo II" = "calculo ii"). */
const norm = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Color del curso para un bloque de clase (si el título coincide con un curso). */
export function blockColor(block, courses) {
  if (block.plan) return `--type:${areaColor(block.area)};`;
  if (block.type !== 'clase') return '';
  const title = norm(block.title);
  const course = courses.find((c) => norm(c.name) === title || title.startsWith(norm(c.name)) || norm(c.name).startsWith(title));
  return course ? `--type:${courseColor(course)};` : '';
}

/* ---------------------------------- Constantes ---------------------------------- */

export const BLOCK_TYPES = [
  { key: 'clase', label: 'Clase' },
  { key: 'estudio', label: 'Estudio' },
  { key: 'gym', label: 'Gym' },
  { key: 'libre', label: 'Tiempo libre' },
];

export const TASK_CATEGORIES = ['Universidad', 'Personal'];

export const PRIORITIES = [
  { key: 'alta', label: 'Alta', rank: 0 },
  { key: 'media', label: 'Media', rank: 1 },
  { key: 'baja', label: 'Baja', rank: 2 },
];

const HOUR_PX = 46; // debe coincidir con --hour-h en styles.css

// Filtros de la lista de tareas (se mantienen mientras la app esté abierta)
const taskFilter = { category: 'Todas', showDone: true };
// Día elegido en la vista de celular (null = hoy)
let selectedDay = null;

/* ------------------------------------ Selectores ------------------------------------ */

const typeLabel = (key) => BLOCK_TYPES.find((t) => t.key === key)?.label ?? 'Bloque';
const typeClass = (key) => (BLOCK_TYPES.some((t) => t.key === key) ? `type-${key}` : 'type-libre');

/** Los bloques del plan de vacaciones solo se ven mientras el plan está en curso (no antes del inicio ni después del cierre). */
export function visibleBlocks(blocks) {
  const today = todayISO();
  const active = today >= PLAN_START && today <= PLAN_END;
  return blocks.filter((b) => !b.plan || active);
}

/** Bloques de un día (1 = lunes … 7 = domingo) ordenados por hora de inicio. */
export function blocksForDay(state, day) {
  return visibleBlocks(state.schedule.blocks)
    .filter((block) => block.day === day)
    .sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
}

/** Pares de bloques que se cruzan el mismo día: [{ day, a, b }]. */
export function findConflicts(blocks) {
  const conflicts = [];
  for (let i = 0; i < blocks.length; i += 1) {
    for (let j = i + 1; j < blocks.length; j += 1) {
      const a = blocks[i];
      const b = blocks[j];
      if (a.day !== b.day) continue;
      if (rangesOverlap(timeToMinutes(a.start), timeToMinutes(a.end), timeToMinutes(b.start), timeToMinutes(b.end))) {
        conflicts.push({ day: a.day, a, b });
      }
    }
  }
  return conflicts.sort((x, y) => x.day - y.day);
}

/** Bloques que chocan con un rango dado (para avisar dentro del formulario). */
function overlapsWith(blocks, { day, start, end, ignoreId }) {
  return blocks.filter((block) => block.id !== ignoreId && block.day === day
    && rangesOverlap(start, end, timeToMinutes(block.start), timeToMinutes(block.end)));
}

/** Racha de un hábito: días seguidos cumplidos hasta hoy (o hasta ayer si hoy aún no se marca). */
export function habitStreak(habit, today = todayISO()) {
  let cursor = habit.log[today] ? today : addDays(today, -1);
  let streak = 0;
  while (habit.log[cursor]) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/* --------------------------------- Horario semanal --------------------------------- */

/** Reparte en carriles los bloques que se solapan para dibujarlos lado a lado. */
function layoutDay(blocks) {
  const items = blocks
    .map((block) => ({ block, start: timeToMinutes(block.start), end: timeToMinutes(block.end) }))
    .filter((item) => Number.isFinite(item.start) && Number.isFinite(item.end))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const placed = [];
  let cluster = [];
  let clusterEnd = -1;

  const flush = () => {
    const laneEnds = [];
    cluster.forEach((item) => {
      let lane = laneEnds.findIndex((end) => end <= item.start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(item.end);
      } else {
        laneEnds[lane] = item.end;
      }
      item.lane = lane;
    });
    cluster.forEach((item) => {
      item.lanes = laneEnds.length;
      placed.push(item);
    });
    cluster = [];
    clusterEnd = -1;
  };

  items.forEach((item) => {
    if (cluster.length && item.start >= clusterEnd) flush();
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.end);
  });
  if (cluster.length) flush();
  return placed;
}

function weekView(state) {
  const blocks = visibleBlocks(state.schedule.blocks);
  const hiddenPlan = state.schedule.blocks.length - blocks.length;
  const conflicts = findConflicts(blocks);
  const conflictIds = new Set(conflicts.flatMap((c) => [c.a.id, c.b.id]));
  const today = weekdayIndex();

  // Rango visible: de 7:00 a 22:00 como mínimo, ampliado si hay bloques fuera
  const starts = blocks.map((b) => timeToMinutes(b.start)).filter(Number.isFinite);
  const ends = blocks.map((b) => timeToMinutes(b.end)).filter(Number.isFinite);
  const firstHour = Math.min(7, ...starts.map((m) => Math.floor(m / 60)));
  const lastHour = Math.max(23, ...ends.map((m) => Math.ceil(m / 60)));
  const hours = lastHour - firstHour;
  const top = (minutes) => ((minutes - firstHour * 60) / 60) * HOUR_PX;

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const showNow = nowMinutes >= firstHour * 60 && nowMinutes <= lastHour * 60;

  const totals = BLOCK_TYPES.map((type) => ({
    ...type,
    minutes: sum(blocks.filter((b) => b.type === type.key), (b) => timeToMinutes(b.end) - timeToMinutes(b.start)),
  }));

  return `
    ${hiddenPlan > 0 ? `
      <div class="notice" style="margin-bottom:16px">
        ${icon('target')}
        <div>El plan de vacaciones aparece aquí desde su inicio, el ${esc(formatDate(PLAN_START, { year: true }))}. Hasta entonces no ocupa tu horario.</div>
      </div>` : ''}
    ${conflicts.length ? `
      <div class="notice bad" style="margin-bottom:16px" role="alert">
        ${icon('alert')}
        <div>
          <b>${conflicts.length === 1 ? 'Hay 1 cruce de horario' : `Hay ${conflicts.length} cruces de horario`}</b>
          <ul>
            ${conflicts.map((c) => `<li>${DAYS[c.day - 1]}: ${esc(c.a.title)} (${c.a.start} a ${c.a.end}) se cruza con ${esc(c.b.title)} (${c.b.start} a ${c.b.end}).</li>`).join('')}
          </ul>
        </div>
      </div>` : ''}

    <div class="row-wrap week-summary">
      ${totals.map((t) => `<span class="key ${typeClass(t.key)}"><i></i>${t.label}: <b class="num">${formatDuration(t.minutes)}</b></span>`).join('')}
      ${conflicts.length ? '' : `<span class="key ok-key">${icon('check')}Sin cruces de horario</span>`}
      <span class="muted small right">Clic en un espacio vacío para agregar un bloque</span>
    </div>

    <div class="week-scroll">
      <div class="week" style="--hours:${hours}">
        <div class="week-head corner"></div>
        ${DAYS.map((name, index) => `<div class="week-head ${index + 1 === today ? 'today' : ''}">${name}${index + 1 === today ? ' (hoy)' : ''}</div>`).join('')}

        <div class="time-col" aria-hidden="true">
          ${Array.from({ length: hours }, (_, i) => (i === 0 ? '' : `<span style="top:${i * HOUR_PX}px">${minutesToTime((firstHour + i) * 60)}</span>`)).join('')}
        </div>

        ${DAYS.map((name, index) => {
          const day = index + 1;
          const placed = layoutDay(blocks.filter((b) => b.day === day));
          return `
            <div class="day-col ${day === today ? 'today' : ''}" data-day="${day}" data-first-hour="${firstHour}" title="Clic en un espacio vacío para agregar un bloque el ${name.toLowerCase()}">
              ${day === today && showNow ? `<div class="now-line" style="top:${top(nowMinutes)}px"></div>` : ''}
              ${placed.map(({ block, start, end, lane, lanes }) => `
                <button class="block ${typeClass(block.type)} ${conflictIds.has(block.id) ? 'conflict' : ''} ${end - start <= 60 ? 'short' : ''}"
                  data-action="edit-block" data-id="${esc(block.id)}" title="${esc(block.title)} (${block.start} a ${block.end})${block.room ? `, ${esc(block.room)}` : ''}"
                  style="${blockColor(block, state.courses)}top:${top(start) + 1}px;height:${Math.max(20, top(end) - top(start) - 2)}px;left:calc(${(lane / lanes) * 100}% + 2px);width:calc(${100 / lanes}% - 4px)"
                  aria-label="${esc(block.title)}, ${name} de ${block.start} a ${block.end}${block.room ? `, aula ${esc(block.room)}` : ''}${conflictIds.has(block.id) ? ', con cruce de horario' : ''}">
                  ${conflictIds.has(block.id) ? `<span class="warn-ico">${icon('alert')}</span>` : ''}
                  <b>${esc(block.title)}</b>
                  <span>${block.start} a ${block.end}</span>
                  ${block.room ? `<span>${esc(block.room)}</span>` : ''}
                </button>`).join('')}
            </div>`;
        }).join('')}
      </div>
    </div>
`;
}

/** Celular: un día a la vez, con filas grandes en vez de la grilla semanal. */
function dayView(state) {
  const today = weekdayIndex();
  const day = selectedDay ?? today;
  const all = visibleBlocks(state.schedule.blocks);
  const blocks = blocksForDay(state, day);
  const conflictIds = new Set(findConflicts(all).flatMap((c) => [c.a.id, c.b.id]));
  const now = new Date();
  const minute = now.getHours() * 60 + now.getMinutes();
  return `
    ${state.schedule.blocks.length > all.length ? `<div class="notice">${icon('target')}<div>El plan de vacaciones aparece desde el ${esc(formatDate(PLAN_START, { year: true }))}.</div></div>` : ''}
    <div class="day-picker" role="group" aria-label="Día">
      ${DAYS.map((name, i) => {
        const own = all.filter((b) => b.day === i + 1);
        return `<button type="button" data-action="pick-day" data-day="${i + 1}" aria-pressed="${i + 1 === day}" class="${i + 1 === today ? 'is-today' : ''}" aria-label="${name}${i + 1 === today ? ' (hoy)' : ''}">
          <span>${name.slice(0, 3)}</span><i class="${own.length ? 'on' : ''}"></i></button>`;
      }).join('')}
    </div>
    <div class="day-list">
      ${blocks.length ? blocks.map((block) => {
        const isNow = day === today && minute >= timeToMinutes(block.start) && minute < timeToMinutes(block.end);
        return `
          <button type="button" class="day-block ${typeClass(block.type)}" style="${blockColor(block, state.courses)}" data-action="edit-block" data-id="${esc(block.id)}">
            <span class="day-time num"><b>${esc(block.start)}</b><span>${esc(block.end)}</span></span>
            <span class="day-info">
              <b>${esc(block.title)}</b>
              <span>${block.room ? `<em>${esc(block.room)}</em>` : ''}${esc(typeLabel(block.type))}</span>
              ${conflictIds.has(block.id) ? `<span class="tag tag-warn">${icon('alert')}Se cruza</span>` : ''}
              ${isNow ? '<span class="tag tag-accent">Ahora</span>' : ''}
            </span>
          </button>`;
      }).join('') : `<div class="empty"><strong>${DAYS[day - 1]} libre</strong>No hay bloques este día.</div>`}
    </div>`;
}

function openBlockForm(block = null, defaults = {}) {
  const editing = Boolean(block);
  const current = {
    title: block?.title ?? '',
    type: block?.type ?? defaults.type ?? 'clase',
    day: block?.day ?? defaults.day ?? weekdayIndex(),
    start: block?.start ?? defaults.start ?? '08:00',
    end: block?.end ?? defaults.end ?? '10:00',
    room: block?.room ?? '',
  };

  openModal({
    title: editing ? 'Editar bloque' : 'Nuevo bloque',
    submitLabel: editing ? 'Guardar cambios' : 'Agregar bloque',
    onDelete: editing ? () => {
      update((s) => { s.schedule.blocks = s.schedule.blocks.filter((b) => b.id !== block.id); });
      toast('Bloque eliminado');
    } : undefined,
    bodyHTML: `
      ${field('Título', `<input class="input" name="title" required maxlength="60" value="${esc(current.title)}" placeholder="Ej. Clase de Redes, Estudio">`)}
      <div class="form-grid">
        ${field('Tipo', `<select class="select" name="type">${BLOCK_TYPES.map((t) => `<option value="${t.key}" ${t.key === current.type ? 'selected' : ''}>${t.label}</option>`).join('')}</select>`)}
        ${field('Día', `<select class="select" name="day">${DAYS.map((name, i) => `<option value="${i + 1}" ${i + 1 === current.day ? 'selected' : ''}>${name}</option>`).join('')}</select>`)}
        ${field('Inicio', `<input class="input" name="start" type="time" step="300" value="${current.start}">`)}
        ${field('Fin', `<input class="input" name="end" type="time" step="300" value="${current.end}">`)}
        ${field('Aula o lugar', `<input class="input" name="room" maxlength="30" value="${esc(current.room)}" placeholder="Ej. B-201, Virtual">`, { full: true })}
      </div>
      <div id="block-conflict" aria-live="polite"></div>`,
    onOpen(form) {
      // Aviso en vivo de cruces mientras cambias día u horas
      const box = form.querySelector('#block-conflict');
      const check = () => {
        const range = validateTimeRange(form.elements.start.value, form.elements.end.value);
        if (!range.ok) {
          box.innerHTML = '';
          return;
        }
        const clashes = overlapsWith(getState().schedule.blocks, {
          day: Number(form.elements.day.value), start: range.start, end: range.end, ignoreId: block?.id,
        });
        box.innerHTML = clashes.length
          ? `<div class="notice">${icon('alert')}<span>Se cruza con ${clashes.map((c) => `<b>${esc(c.title)}</b> (${c.start} a ${c.end})`).join(' y ')}. Puedes guardarlo igual; quedará marcado en la grilla.</span></div>`
          : '';
      };
      ['day', 'start', 'end'].forEach((name) => form.elements[name].addEventListener('input', check));
      check();
    },
    onSubmit(data) {
      const title = validateRequired(data.title, 'El título');
      if (!title.ok) return title.message;
      const range = validateTimeRange(data.start, data.end);
      if (!range.ok) return range.message;

      const values = { title: title.value, type: data.type, day: Number(data.day), start: data.start, end: data.end, room: String(data.room ?? '').trim() };
      const clashes = overlapsWith(getState().schedule.blocks, { day: values.day, start: range.start, end: range.end, ignoreId: block?.id });

      update((s) => {
        if (editing) Object.assign(s.schedule.blocks.find((b) => b.id === block.id), values);
        else s.schedule.blocks.push({ id: uid('blq'), ...values });
      });

      if (clashes.length) toast(`Bloque guardado, pero se cruza con ${clashes[0].title}`, 'warning');
      else toast(editing ? 'Bloque actualizado' : 'Bloque agregado');
      return undefined;
    },
  });
}

/** Agrega el gym de golpe en varios días: hora de inicio y duración (por defecto 15:30, 1 h 20 min). */
function openGymForm() {
  const defaults = [1, 2, 3, 4, 5];
  openModal({
    title: 'Agregar gym',
    submitLabel: 'Agregar al horario',
    bodyHTML: `
      <div class="field"><span class="label">Días</span>
        <div class="row-wrap" style="gap:12px">
          ${DAYS.map((name, i) => `<label class="row" style="gap:6px"><input type="checkbox" name="d${i + 1}" ${defaults.includes(i + 1) ? 'checked' : ''}>${name.slice(0, 3)}</label>`).join('')}
        </div>
      </div>
      <div class="form-grid">
        ${field('Inicio', '<input class="input" name="start" type="time" step="300" value="15:30">')}
        ${field('Duración (minutos)', '<input class="input" name="minutes" type="number" min="15" max="300" step="5" value="80">')}
        ${field('Lugar', '<input class="input" name="room" maxlength="30" placeholder="Opcional">', { full: true })}
      </div>
      <div id="gym-conflict" aria-live="polite"></div>`,
    onOpen(form) {
      const box = form.querySelector('#gym-conflict');
      const check = () => {
        const start = timeToMinutes(form.elements.start.value);
        const end = start + Number(form.elements.minutes.value || 0);
        const clashes = [];
        for (let day = 1; day <= 7; day += 1) {
          if (!form.elements[`d${day}`].checked || !Number.isFinite(start)) continue;
          overlapsWith(getState().schedule.blocks.filter((b) => b.type !== 'gym'), { day, start, end }).forEach((b) => clashes.push(`${DAYS[day - 1].slice(0, 3)}: ${b.title}`));
        }
        box.innerHTML = clashes.length ? `<div class="notice">${icon('alert')}<span>Se cruza con ${esc(clashes.slice(0, 4).join(', '))}${clashes.length > 4 ? ' y más' : ''}. Puedes guardarlo igual.</span></div>` : '';
      };
      form.addEventListener('input', check);
      check();
    },
    onSubmit(data) {
      const start = timeToMinutes(data.start);
      const minutes = Number(data.minutes);
      if (!Number.isFinite(start)) return 'Pon una hora de inicio.';
      if (!Number.isFinite(minutes) || minutes < 15 || start + minutes > 24 * 60) return 'La duración no es válida para esa hora de inicio.';
      const days = [1, 2, 3, 4, 5, 6, 7].filter((d) => data[`d${d}`] === 'on');
      if (!days.length) return 'Elige al menos un día.';
      const end = minutesToTime(start + minutes);
      update((s) => {
        // Si ya tenías gym esos días, se reemplaza para no duplicarlo
        s.schedule.blocks = s.schedule.blocks.filter((b) => !(b.type === 'gym' && days.includes(b.day)));
        days.forEach((day) => s.schedule.blocks.push({ id: uid('gym'), title: 'Gym', type: 'gym', day, start: data.start, end, room: String(data.room ?? '').trim() }));
      });
      toast(`Gym agregado ${days.length} ${days.length === 1 ? 'día' : 'días'} de ${data.start} a ${end}`);
      return undefined;
    },
  });
}

/* ---------------------------------- Importar horario ---------------------------------- */
// Archivo .json con { blocks: [{ title, type, day (1 = lunes … 7 = domingo), start, end, room }] }.

/** Valida y normaliza los bloques de un archivo de horario. */
export function parseScheduleData(json) {
  const list = Array.isArray(json) ? json : Array.isArray(json?.blocks) ? json.blocks : null;
  if (!list) throw new Error('El archivo no tiene una lista de bloques de horario.');
  const types = new Set(BLOCK_TYPES.map((t) => t.key));
  const blocks = [];
  const problems = [];

  list.forEach((raw, index) => {
    const title = String(raw?.title ?? '').trim();
    const day = Number(raw?.day);
    const range = validateTimeRange(String(raw?.start ?? ''), String(raw?.end ?? ''));
    if (!title || !Number.isInteger(day) || day < 1 || day > 7 || !range.ok) {
      problems.push(`El bloque ${index + 1}${title ? ` (${title})` : ''} tiene día u horas inválidos y no se importará.`);
      return;
    }
    blocks.push({
      title,
      type: types.has(raw.type) ? raw.type : 'clase',
      day,
      start: minutesToTime(range.start),
      end: minutesToTime(range.end),
      room: String(raw?.room ?? '').trim(),
    });
  });
  if (!blocks.length) throw new Error('El archivo no tiene bloques válidos.');
  return { blocks, problems };
}

function pickScheduleFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      let json;
      try {
        json = JSON.parse(await file.text());
      } catch {
        throw new Error('El archivo no es un JSON válido.');
      }
      openScheduleImport(parseScheduleData(json), file.name);
    } catch (error) {
      toast(error.message || 'No se pudo leer el archivo.', 'error', 6000);
    }
  });
  input.click();
}

function openScheduleImport({ blocks, problems }, fileName) {
  const current = getState().schedule.blocks;
  const currentClasses = current.filter((b) => b.type === 'clase').length;
  const conflicts = findConflicts(blocks.map((b, i) => ({ ...b, id: `n${i}` })));
  const hours = sum(blocks, (b) => timeToMinutes(b.end) - timeToMinutes(b.start));

  const byDay = DAYS.map((name, index) => ({
    name,
    items: blocks.filter((b) => b.day === index + 1).sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start)),
  })).filter((d) => d.items.length);

  openModal({
    title: 'Importar horario',
    submitLabel: `Importar ${blocks.length} bloques`,
    wide: true,
    bodyHTML: `
      <p class="soft">${esc(fileName)} trae <b>${blocks.length} bloques</b> (${formatDuration(hours)} a la semana).</p>
      ${problems.length ? `<div class="notice">${icon('alert')}<ul style="margin:0">${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
      ${conflicts.length ? `<div class="notice">${icon('alert')}<span>El archivo trae ${conflicts.length} cruce(s) de horario; quedarán marcados en la grilla.</span></div>` : ''}
      <div class="list">
        ${byDay.map((d) => `
          <div class="list-row" style="align-items:flex-start">
            <b style="width:92px;flex:none">${d.name}</b>
            <div class="grow">
              ${d.items.map((b) => `
                <div class="row" style="gap:8px;padding:2px 0">
                  <span class="num soft nowrap">${b.start} a ${b.end}</span>
                  <span class="key ${typeClass(b.type)}"><i></i></span>
                  <span>${esc(b.title)}</span>
                  ${b.room ? `<span class="tag">${esc(b.room)}</span>` : ''}
                </div>`).join('')}
            </div>
          </div>`).join('')}
      </div>
      <div class="import-options">
        <label class="check-line">
          <input type="radio" name="mode" value="all" checked>
          <span><b>Reemplazar todo el horario.</b> Se borran tus ${current.length} bloques actuales (clases, estudio y tiempo libre).</span>
        </label>
        <label class="check-line">
          <input type="radio" name="mode" value="classes">
          <span><b>Reemplazar solo las clases.</b> Se borran tus ${currentClasses} bloques de clase y se conservan los demás.</span>
        </label>
      </div>`,
    onSubmit(data) {
      const mode = data.mode === 'classes' ? 'classes' : 'all';
      update((s) => {
        s.schedule.blocks = mode === 'all' ? [] : s.schedule.blocks.filter((b) => b.type !== 'clase');
        blocks.forEach((b) => s.schedule.blocks.push({ id: uid('blq'), ...b }));
      });
      toast(`Horario importado: ${blocks.length} bloques`);
      return undefined;
    },
  });
}

/* --------------------------------------- Tareas --------------------------------------- */

const priorityRank = (key) => PRIORITIES.find((p) => p.key === key)?.rank ?? 1;

/** Orden: pendientes primero, luego prioridad, luego fecha más cercana. */
export function sortTasks(tasks) {
  return [...tasks].sort((a, b) =>
    Number(a.done) - Number(b.done)
    || priorityRank(a.priority) - priorityRank(b.priority)
    || (a.due || '9999').localeCompare(b.due || '9999')
    || (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

function dueBadge(task) {
  if (!task.due) return '';
  const diff = daysBetween(todayISO(), task.due);
  const cls = task.done ? '' : diff <= 1 ? ' badge-warn' : '';
  const text = !task.done && diff < 0 ? `Venció ${relativeDay(task.due)}` : `${formatDate(task.due)} (${relativeDay(task.due)})`;
  return `<span class="badge${cls}">${esc(text)}</span>`;
}

function taskRow(task) {
  const priority = PRIORITIES.find((p) => p.key === task.priority) ?? PRIORITIES[1];
  return `
    <div class="list-row ${task.done ? 'done' : ''}">
      <button class="check" role="checkbox" aria-checked="${Boolean(task.done)}" data-action="toggle-task" data-id="${esc(task.id)}" aria-label="Marcar ${esc(task.title)} como ${task.done ? 'pendiente' : 'hecha'}">${icon('check')}</button>
      <span class="prio prio-${priority.key}" title="Prioridad ${priority.label.toLowerCase()}"></span>
      <div class="grow">
        <p class="title">${esc(task.title)}</p>
        <div class="row-wrap" style="margin-top:3px">
          <span class="badge">${esc(task.category)}</span>
          <span class="muted small">Prioridad ${priority.label.toLowerCase()}</span>
          ${dueBadge(task)}
        </div>
      </div>
      <button class="icon-btn" data-action="edit-task" data-id="${esc(task.id)}" aria-label="Editar ${esc(task.title)}">${icon('edit')}</button>
      <button class="icon-btn danger" data-action="delete-task" data-id="${esc(task.id)}" aria-label="Eliminar ${esc(task.title)}">${icon('trash')}</button>
    </div>`;
}

function categoryOptions(selected) {
  return TASK_CATEGORIES.map((c) => `<option value="${c}" ${c === selected ? 'selected' : ''}>${c}</option>`).join('');
}

function priorityOptions(selected) {
  return PRIORITIES.map((p) => `<option value="${p.key}" ${p.key === selected ? 'selected' : ''}>${p.label}</option>`).join('');
}

function tasksCard(state) {
  const pendingCount = state.tasks.filter((t) => !t.done).length;
  const visible = sortTasks(state.tasks.filter((task) =>
    (taskFilter.category === 'Todas' || task.category === taskFilter.category)
    && (taskFilter.showDone || !task.done)));

  return `
    <section class="card col-7" data-sec="Tareas">
      <div class="card-head">
        <div><h2>Tareas</h2><p class="sub">${pendingCount === 1 ? '1 pendiente' : `${pendingCount} pendientes`} de ${state.tasks.length}</p></div>
      </div>

      <form class="inline-form" data-form="task">
        ${field('Nueva tarea', '<input class="input" id="task-title" name="title" maxlength="120" placeholder="Ej. Entregar el informe de laboratorio">', { full: true })}
        ${field('Categoría', `<select class="select" id="task-category" name="category">${categoryOptions(taskFilter.category === 'Todas' ? 'Universidad' : taskFilter.category)}</select>`)}
        ${field('Prioridad', `<select class="select" id="task-priority" name="priority">${priorityOptions('media')}</select>`)}
        ${field('Fecha límite', '<input class="input" id="task-due" name="due" type="date">')}
        <button class="btn btn-primary" type="submit">${icon('plus')}Agregar</button>
      </form>

      <div class="row-wrap" style="margin:16px 0 4px">
        ${['Todas', ...TASK_CATEGORIES].map((category) => `
          <button class="chip" data-action="filter-category" data-category="${category}" aria-pressed="${taskFilter.category === category}">${category}</button>`).join('')}
        <button class="chip right" data-action="toggle-done-filter" aria-pressed="${taskFilter.showDone}">Mostrar completadas</button>
      </div>

      ${visible.length
        ? `<div class="list">${visible.map(taskRow).join('')}</div>`
        : `<div class="empty" style="margin-top:10px"><strong>Nada por aquí</strong>${state.tasks.length ? 'No hay tareas con este filtro.' : 'Agrega tu primera tarea con el formulario de arriba.'}</div>`}
    </section>`;
}

function openTaskForm(task) {
  openModal({
    title: 'Editar tarea',
    submitLabel: 'Guardar cambios',
    bodyHTML: `
      ${field('Tarea', `<input class="input" name="title" required maxlength="120" value="${esc(task.title)}">`)}
      <div class="form-grid">
        ${field('Categoría', `<select class="select" name="category">${categoryOptions(task.category)}</select>`)}
        ${field('Prioridad', `<select class="select" name="priority">${priorityOptions(task.priority)}</select>`)}
        ${field('Fecha límite', `<input class="input" name="due" type="date" value="${esc(task.due ?? '')}">`)}
      </div>`,
    onSubmit(data) {
      const title = validateRequired(data.title, 'La tarea');
      if (!title.ok) return title.message;
      update((s) => Object.assign(s.tasks.find((t) => t.id === task.id), {
        title: title.value, category: data.category, priority: data.priority, due: data.due || '',
      }));
      toast('Tarea actualizada');
      return undefined;
    },
  });
}

/* --------------------------------------- Hábitos --------------------------------------- */

function habitsCard(state) {
  const today = todayISO();
  const week = lastNDays(7);
  const doneToday = state.habits.filter((h) => h.log[today]).length;

  return `
    <section class="card col-5" data-sec="Hábitos">
      <div class="card-head">
        <div><h2>Hábitos de estudio</h2><p class="sub">Hoy: ${doneToday} de ${state.habits.length}</p></div>
      </div>

      ${state.habits.length ? `
        <div class="list">
          ${state.habits.map((habit) => {
            const streak = habitStreak(habit, today);
            return `
              <div class="list-row ${habit.log[today] ? 'done' : ''}">
                <button class="check" role="checkbox" aria-checked="${Boolean(habit.log[today])}" data-action="toggle-habit" data-id="${esc(habit.id)}" aria-label="Marcar ${esc(habit.name)}">${icon('check')}</button>
                <div class="grow">
                  <p class="title">${esc(habit.name)}</p>
                  <div class="row" style="margin-top:4px">
                    <span class="week-dots" title="Últimos 7 días" aria-label="${week.filter((d) => habit.log[d]).length} de los últimos 7 días">
                      ${week.map((d) => `<i class="${habit.log[d] ? 'on' : ''}" title="${esc(formatDate(d, { weekday: true }))}"></i>`).join('')}
                    </span>
                    ${streak ? `<span class="streak ${streak >= 3 ? 'hot' : ''}">${icon('flame')}${streak === 1 ? '1 día' : `${streak} días`} de racha</span>` : ''}
                  </div>
                </div>
                <button class="icon-btn danger" data-action="delete-habit" data-id="${esc(habit.id)}" aria-label="Eliminar hábito ${esc(habit.name)}">${icon('trash')}</button>
              </div>`;
          }).join('')}
        </div>` : `
        <div class="empty"><strong>Sin hábitos todavía</strong>Agrega algo pequeño que quieras repetir cada día.</div>`}

      <form class="inline-form" data-form="habit" style="margin-top:14px">
        ${field('Nuevo hábito', '<input class="input" id="habit-name" name="name" maxlength="60" placeholder="Ej. Leer 20 minutos">', { wide: true })}
        <button class="btn" type="submit">${icon('plus')}Agregar</button>
      </form>
    </section>`;
}

/* --------------------------------------- Render --------------------------------------- */

/** Página "Horario": la grilla semanal. */
export function render(root, params = [], { entering = false } = {}) {
  const state = getState();
  if (entering) selectedDay = null;
  root.innerHTML = `
    ${pageHead({ ico: 'clock', title: 'Horario', sub: 'Tu semana de clases, estudio y descanso', actions: `
      <button class="btn" data-action="import-schedule">${icon('upload')}Importar horario</button>
      ${isMobile() ? '' : `<button class="btn" data-action="new-gym">${icon('plus')}Agregar gym</button>`}
      <button class="btn btn-primary" data-action="new-block">${icon('plus')}Nuevo bloque</button>` })}
    ${isMobile() ? dayView(state) : weekView(state)}
  `;
  bindHandlers(root, state, () => render(replaceRoot(root), params));
}

/** Página "Tareas": tus pendientes y tus hábitos de estudio. */
export function renderTasks(root) {
  const state = getState();
  const pending = state.tasks.filter((t) => !t.done).length;
  root.innerHTML = `
    ${pageHead({ ico: 'checks', title: 'Tareas', sub: pending ? `${pending} ${pending === 1 ? 'pendiente' : 'pendientes'}` : 'Todo al día' })}
    <div class="grid grid-12">${tasksCard(state)}${habitsCard(state)}</div>
  `;
  bindHandlers(root, state, () => renderTasks(replaceRoot(root)));
}

function bindHandlers(root, state, rerender) {
  /* ----- Clics ----- */
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');

    // Clic en un hueco de la grilla: nuevo bloque con ese día y hora
    if (!button) {
      const column = event.target.closest('.day-col');
      if (!column) return;
      const offsetY = event.clientY - column.getBoundingClientRect().top;
      const start = Number(column.dataset.firstHour) * 60 + Math.floor((offsetY / HOUR_PX) * 2) * 30;
      openBlockForm(null, { day: Number(column.dataset.day), start: minutesToTime(start), end: minutesToTime(Math.min(start + 60, 24 * 60)) });
      return;
    }

    const { action, id } = button.dataset;
    switch (action) {
      case 'new-block': openBlockForm(null, isMobile() ? { day: selectedDay ?? weekdayIndex() } : {}); break;
      case 'pick-day':
        selectedDay = Number(button.dataset.day);
        rerender();
        break;
      case 'new-gym': openGymForm(); break;
      case 'import-schedule': pickScheduleFile(); break;
      case 'edit-block': {
        const block = state.schedule.blocks.find((b) => b.id === id);
        if (block) openBlockForm(block);
        break;
      }
      case 'toggle-task': {
        const task = state.tasks.find((t) => t.id === id);
        if (!task) break;
        update((s) => { const t = s.tasks.find((x) => x.id === id); t.done = !t.done; });
        toast(task.done ? 'Tarea completada' : 'Tarea marcada como pendiente', task.done ? 'success' : 'info');
        break;
      }
      case 'edit-task': {
        const task = state.tasks.find((t) => t.id === id);
        if (task) openTaskForm(task);
        break;
      }
      case 'delete-task': {
        const task = state.tasks.find((t) => t.id === id);
        if (!task) break;
        confirmDialog({ title: 'Eliminar tarea', message: `Se eliminará "${task.title}".` }).then((confirmed) => {
          if (!confirmed) return;
          update((s) => { s.tasks = s.tasks.filter((t) => t.id !== id); });
          toast('Tarea eliminada');
        });
        break;
      }
      case 'filter-category':
        taskFilter.category = button.dataset.category;
        rerender();
        break;
      case 'toggle-done-filter':
        taskFilter.showDone = !taskFilter.showDone;
        rerender();
        break;
      case 'toggle-habit':
        update((s) => {
          const habit = s.habits.find((h) => h.id === id);
          const today = todayISO();
          if (habit.log[today]) delete habit.log[today];
          else habit.log[today] = true;
        });
        break;
      case 'delete-habit': {
        const habit = state.habits.find((h) => h.id === id);
        if (!habit) break;
        confirmDialog({ title: 'Eliminar hábito', message: `Se eliminará "${habit.name}" y su historial de rachas.` }).then((confirmed) => {
          if (!confirmed) return;
          update((s) => { s.habits = s.habits.filter((h) => h.id !== id); });
          toast('Hábito eliminado');
        });
        break;
      }
      default: break;
    }
  });

  /* ----- Formularios en línea ----- */
  root.addEventListener('submit', (event) => {
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());

    if (form.dataset.form === 'task') {
      const title = validateRequired(data.title, 'La tarea');
      if (!title.ok) return toast(title.message, 'error');
      update((s) => s.tasks.push({
        id: uid('tar'), title: title.value, category: data.category, priority: data.priority,
        due: data.due || '', done: false, createdAt: Date.now(),
      }));
      return toast('Tarea agregada');
    }

    if (form.dataset.form === 'habit') {
      const name = validateRequired(data.name, 'El hábito');
      if (!name.ok) return toast(name.message, 'error');
      update((s) => s.habits.push({ id: uid('hab'), name: name.value, log: {} }));
      return toast('Hábito agregado');
    }
    return undefined;
  });
}

/**
 * Los filtros no cambian el store, así que redibujamos a mano: se sustituye el
 * contenedor por uno nuevo para no duplicar los listeners del anterior.
 */
function replaceRoot(oldRoot) {
  const fresh = document.createElement('div');
  fresh.className = 'view';
  oldRoot.replaceWith(fresh);
  return fresh;
}
