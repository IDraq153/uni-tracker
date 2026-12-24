// js/core/utils.js
// Helpers puros (sin estado ni DOM): fechas, formatos, números y validaciones.

export const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const DAYS_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

const LOCALE = 'es-PE';

/* ------------------------------ Identificadores ------------------------------ */

/** Genera un id corto y único, p. ej. "cur_lq3k2x9ab". */
export function uid(prefix = 'id') {
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${time}${rand}`;
}

/* ---------------------------------- Fechas ---------------------------------- */

export function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Date -> "YYYY-MM-DD" en hora local (evita el desfase de toISOString en UTC). */
export function toISODate(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayISO() {
  return toISODate(new Date());
}

export function isValidISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** "YYYY-MM-DD" -> Date local a medianoche (o null si no es válida). */
export function parseISODate(iso) {
  if (!isValidISODate(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, amount) {
  const date = parseISODate(iso) ?? new Date();
  date.setDate(date.getDate() + amount);
  return toISODate(date);
}

/** Días completos entre dos fechas ISO (positivo si `toIso` es posterior). */
export function daysBetween(fromIso, toIso) {
  const from = parseISODate(fromIso);
  const to = parseISODate(toIso);
  if (!from || !to) return 0;
  return Math.round((to.getTime() - from.getTime()) / 86400000);
}

/** Día de la semana con lunes = 1 … domingo = 7. Acepta Date o "YYYY-MM-DD". */
export function weekdayIndex(dateOrIso = new Date()) {
  const date = typeof dateOrIso === 'string' ? parseISODate(dateOrIso) ?? new Date() : dateOrIso;
  const js = date.getDay(); // 0 = domingo
  return js === 0 ? 7 : js;
}

/** "2026-11-12" -> "12 nov" (o "jue 12 nov" con weekday). */
export function formatDate(iso, { weekday = false, year = false } = {}) {
  const date = parseISODate(iso);
  if (!date) return 'Sin fecha';
  const options = { day: 'numeric', month: 'short' };
  if (weekday) options.weekday = 'short';
  if (year) options.year = 'numeric';
  return new Intl.DateTimeFormat(LOCALE, options).format(date).replace(/\./g, '');
}

/** Date -> "jueves, 12 de noviembre". */
export function formatLongDate(date = new Date()) {
  return new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
}

/** Texto relativo a hoy: "hoy", "mañana", "en 3 días", "hace 2 días". */
export function relativeDay(iso) {
  if (!isValidISODate(iso)) return '';
  const diff = daysBetween(todayISO(), iso);
  if (diff === 0) return 'hoy';
  if (diff === 1) return 'mañana';
  if (diff === -1) return 'ayer';
  return diff > 0 ? `en ${diff} días` : `hace ${Math.abs(diff)} días`;
}

/** Lista de las últimas `n` fechas ISO, de la más antigua a `endIso`. */
export function lastNDays(n, endIso = todayISO()) {
  const days = [];
  for (let i = n - 1; i >= 0; i -= 1) days.push(addDays(endIso, -i));
  return days;
}

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return 'Buenos días';
  if (hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

/* ----------------------------------- Horas ----------------------------------- */

/** "08:30" -> 510 (minutos desde medianoche). Devuelve NaN si el formato es inválido. */
export function timeToMinutes(hhmm) {
  if (typeof hhmm !== 'string' || !/^\d{1,2}:\d{2}$/.test(hhmm)) return NaN;
  const [h, m] = hhmm.split(':').map(Number);
  if (h > 24 || m > 59) return NaN;
  return h * 60 + m;
}

export function minutesToTime(totalMinutes) {
  const minutes = clamp(Math.round(totalMinutes), 0, 24 * 60);
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

/** 95 -> "01:35" (para cronómetros). */
export function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  return `${pad2(Math.floor(seconds / 60))}:${pad2(seconds % 60)}`;
}

/** 90 -> "1 h 30 min". */
export function formatDuration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h && m) return `${h} h ${m} min`;
  if (h) return `${h} h`;
  return `${m} min`;
}

/** ¿Se solapan dos rangos [inicio, fin)? Tocar el borde no cuenta como cruce. */
export function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

/* ---------------------------------- Números ---------------------------------- */

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function sum(list, selector = (x) => x) {
  return list.reduce((total, item) => total + (Number(selector(item)) || 0), 0);
}

/** Convierte la entrada de un formulario a número; '' / null / inválido -> null. Acepta coma decimal. */
export function toNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim().replace(',', '.');
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/** 8432 -> "8,432" según la configuración regional. */
export function formatNumber(value, decimals = 0) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(Number(value));
}

/** Nota en escala 0–20. `fixed` fuerza dos decimales (para promedios). */
export function formatGrade(value, fixed = false) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const rounded = round(Number(value), 2);
  return fixed ? rounded.toFixed(2) : String(rounded);
}

/* ----------------------------------- Texto ----------------------------------- */

/** Escapa texto del usuario antes de insertarlo como HTML. */
export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function deepClone(value) {
  return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

/* -------------------------------- Validaciones -------------------------------- */
// Todas devuelven { ok, value, message } para mostrar el motivo exacto al usuario.

export function validateRequired(value, label = 'Este campo') {
  const text = String(value ?? '').trim();
  if (!text) return { ok: false, value: '', message: `${label} no puede quedar vacío.` };
  return { ok: true, value: text, message: '' };
}

export function validateGrade(value, label = 'La nota') {
  const n = toNumber(value);
  if (n === null) return { ok: false, value: null, message: `${label} debe ser un número entre 0 y 20.` };
  if (n < 0 || n > 20) return { ok: false, value: n, message: `${label} debe estar entre 0 y 20.` };
  return { ok: true, value: round(n, 2), message: '' };
}

export function validateWeight(value) {
  const n = toNumber(value);
  if (n === null) return { ok: false, value: null, message: 'El peso debe ser un porcentaje, por ejemplo 20.' };
  if (n <= 0 || n > 100) return { ok: false, value: n, message: 'El peso debe ser mayor que 0 y como máximo 100.' };
  return { ok: true, value: round(n, 2), message: '' };
}

export function validatePositive(value, label = 'El valor', { allowZero = false, integer = false, max = Infinity } = {}) {
  const n = toNumber(value);
  if (n === null) return { ok: false, value: null, message: `${label} debe ser un número.` };
  if (n < 0 || (!allowZero && n === 0)) return { ok: false, value: n, message: `${label} debe ser mayor que ${allowZero ? 'o igual a ' : ''}0.` };
  if (n > max) return { ok: false, value: n, message: `${label} no puede pasar de ${max}.` };
  if (integer && !Number.isInteger(n)) return { ok: false, value: n, message: `${label} debe ser un número entero.` };
  return { ok: true, value: n, message: '' };
}

export function validateTimeRange(start, end) {
  const s = timeToMinutes(start);
  const e = timeToMinutes(end);
  if (Number.isNaN(s) || Number.isNaN(e)) return { ok: false, message: 'Indica la hora de inicio y de fin.' };
  if (e <= s) return { ok: false, message: 'La hora de fin debe ser posterior a la de inicio.' };
  return { ok: true, start: s, end: e, message: '' };
}
