// js/core/next.js
// "Qué sigue": el próximo bloque del horario a partir de una fecha. Funciones puras (sin DOM ni estado).

import { DAYS, timeToMinutes, weekdayIndex, formatDuration } from './utils.js';

/**
 * Próxima clase (o la que está en curso) dentro de los próximos 7 días, dando la vuelta a la semana.
 * Si no hay ningún bloque 'clase', usa el más cercano de otro tipo, menos 'gym'.
 * blocks: [{ type, day: 1..7, start: 'HH:MM', end: 'HH:MM' }]; now: Date.
 * Devuelve { block, ongoing, dayOffset, minutesUntil, minutesLeft } o null.
 */
export function nextUp(blocks, now = new Date()) {
  const valid = (blocks ?? []).filter((b) => b.day >= 1 && b.day <= 7 && timeToMinutes(b.end) > timeToMinutes(b.start));
  const classes = valid.filter((b) => b.type === 'clase');
  const pool = classes.length ? classes : valid.filter((b) => b.type !== 'gym');
  const today = weekdayIndex(now);
  const minute = now.getHours() * 60 + now.getMinutes();

  const found = pool.map((block) => {
    const start = timeToMinutes(block.start);
    const end = timeToMinutes(block.end);
    let dayOffset = (block.day - today + 7) % 7;
    if (dayOffset === 0 && minute >= end) dayOffset = 7; // ya pasó hoy: la semana que viene
    const ongoing = dayOffset === 0 && minute >= start;
    return {
      block, ongoing, dayOffset,
      minutesUntil: ongoing ? 0 : dayOffset * 1440 + start - minute,
      minutesLeft: ongoing ? end - minute : 0,
    };
  });
  // Lo que está en curso va primero (si hay cruce, el que termina antes); luego lo que empieza antes
  found.sort((a, b) => Number(b.ongoing) - Number(a.ongoing) || a.minutesUntil - b.minutesUntil || a.minutesLeft - b.minutesLeft);
  return found[0] ?? null;
}

/** "en 1 h 20 min", "mañana 07:00", "jueves 07:00" o "Ahora, termina en 25 min". */
export function nextUpText(next) {
  if (next.ongoing) return `Ahora, termina en ${formatDuration(next.minutesLeft)}`;
  if (next.dayOffset === 0) return `en ${formatDuration(next.minutesUntil)}`;
  if (next.dayOffset === 1) return `mañana ${next.block.start}`;
  const day = DAYS[next.block.day - 1].toLowerCase();
  return `${next.dayOffset === 7 ? 'el próximo ' : ''}${day} ${next.block.start}`;
}
