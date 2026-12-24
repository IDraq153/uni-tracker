// js/core/store.js
// Estado centralizado y reactivo de toda la app + persistencia automática en localStorage.
//
// Flujo:  módulo -> update(mutador) -> se guarda en localStorage -> se avisa a los suscriptores
//         (app.js está suscrito y vuelve a renderizar la vista activa).

export const STORAGE_KEY = 'uni-gym-tracker:v1';
export const STATE_VERSION = 1;

let state = null;
const listeners = new Set();

/* ------------------------------ Forma del estado ------------------------------ */

/** Estado vacío: define todas las claves que la app espera encontrar. */
export function createEmptyState() {
  return {
    version: STATE_VERSION,
    settings: {
      theme: 'dark',
      cycleName: '',
      userName: '', // cómo te saluda la app
      cycleStart: '', // lunes de la semana 1 (para convertir "semana N" en fecha)
      careerCredits: 0, // créditos que pide la carrera para egresar (0 = no definido)
      meritTarget: null, // meta de mérito 0-20 (null = tu mérito actual)
      pomodoro: { work: 25, rest: 5, sound: true },
      goals: { steps: 8000, sleep: 8, water: 8 },
    },
    // Cursos: { id, name, credits, color, minGrade, targetGrade, evals: [{ id, name, date, week, weight, status, grade }] }
    courses: [],
    gym: {
      // Rutinas: { id, name, focus, days: [1..7], exercises: [{ id, name, sets, repMin, repMax, rest }] }
      routines: [],
      // Sesiones: { id, date, routineId, routineName, durationMin, entries: [{ exerciseId, name, sets: [{ kg, reps }] }] }
      sessions: [],
      // Sesión en curso (o null): igual que una sesión, con `done` por serie y `startedAt`
      activeSession: null,
      // Peso corporal: { id, date, kg }
      bodyWeight: [],
    },
    // Registro diario por fecha ISO: { steps, sleep, water, pomodoros }
    dailyLogs: {},
    // Bloques del horario: { id, title, type, day: 1..7, start: 'HH:MM', end: 'HH:MM', room }
    schedule: { blocks: [] },
    // Tareas: { id, title, category, priority, due, done, createdAt }
    tasks: [],
    // Hábitos recurrentes: { id, name, log: { 'YYYY-MM-DD': true } }
    habits: [],
    // Récord académico: { career, ranking, cycles: [{ id, cycle, level, ppa, ppp, credits, program }] }
    record: { career: '', ranking: '', cycles: [] },
    // Ciclos cerrados: { id, cycle, closedAt, ppp, credits, courses: [curso completo con sus evaluaciones] }
    archive: [],
    // Apuntes: { id, title, body, courseId, updatedAt }
    notes: [],
    // Enfoque: bloques de estudio terminados { id, date, minutes, at, courseId, courseName, color }
    focus: { sessions: [] },
    // Plan de vacaciones: applied = ya está en el horario; done = sesiones marcadas { 'fecha|idBloque': true };
    // savedClasses = bloques del horario anterior, guardados para poder volver a ellos
    plan: { applied: false, done: {}, savedClasses: [], skips: { redes: [], ciber: [], frances: [] } },
  };
}

const asArray = (value) => (Array.isArray(value) ? value : []);
const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

/**
 * Completa cualquier dato parcial (respaldo antiguo, importación manual) con los valores
 * por defecto, para que el resto de la app nunca encuentre claves faltantes.
 */
export function normalizeState(raw) {
  const base = createEmptyState();
  const input = asObject(raw);
  const settings = asObject(input.settings);
  const gym = asObject(input.gym);

  return {
    version: STATE_VERSION,
    settings: {
      ...base.settings,
      ...settings,
      theme: settings.theme === 'light' ? 'light' : 'dark',
      meritTarget: typeof settings.meritTarget === 'number' && settings.meritTarget >= 0 && settings.meritTarget <= 20 ? settings.meritTarget : null,
      pomodoro: { ...base.settings.pomodoro, ...asObject(settings.pomodoro) },
      goals: { ...base.settings.goals, ...asObject(settings.goals) },
    },
    courses: asArray(input.courses).map((course) => ({
      minGrade: 10.5,
      targetGrade: 15,
      credits: 3,
      color: 'blue',
      ...course,
      evals: asArray(course?.evals),
    })),
    gym: {
      routines: asArray(gym.routines).map((routine) => ({
        ...routine,
        days: asArray(routine?.days),
        exercises: asArray(routine?.exercises),
      })),
      sessions: asArray(gym.sessions).map((session) => ({ ...session, entries: asArray(session?.entries) })),
      activeSession: gym.activeSession && Array.isArray(gym.activeSession.entries) ? gym.activeSession : null,
      bodyWeight: asArray(gym.bodyWeight),
    },
    dailyLogs: asObject(input.dailyLogs),
    schedule: { blocks: asArray(asObject(input.schedule).blocks).filter((b) => b && typeof b === 'object') },
    tasks: asArray(input.tasks).filter((t) => String(t?.category).toLowerCase() !== 'gym'),
    habits: asArray(input.habits).map((habit) => ({ ...habit, log: asObject(habit?.log) })),
    record: { ...base.record, ...asObject(input.record), cycles: asArray(asObject(input.record).cycles) },
    archive: asArray(input.archive).map((entry) => ({ ...entry, courses: asArray(entry?.courses) })),
    notes: asArray(input.notes).filter((n) => n && typeof n === 'object'),
    focus: { sessions: asArray(asObject(input.focus).sessions).filter((x) => x && Number(x.minutes) > 0) },
    plan: {
      applied: Boolean(asObject(input.plan).applied),
      done: asObject(asObject(input.plan).done),
      savedClasses: asArray(asObject(input.plan).savedClasses),
      skips: Object.fromEntries(['redes', 'ciber', 'frances'].map((a) => [a, [...new Set(asArray(asObject(asObject(input.plan).skips)[a]).filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort()])),
    },
  };
}

/* -------------------------------- Persistencia -------------------------------- */

const persistListeners = new Set();

/** Avisa cada vez que el estado se guarda (lo usa sync.js para copiar los datos a la IA local). */
export function onPersist(listener) {
  persistListeners.add(listener);
  return () => persistListeners.delete(listener);
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    persistListeners.forEach((listener) => {
      try { listener(state); } catch (error) { console.error('Error en un oyente de guardado:', error); }
    });
    return true;
  } catch (error) {
    console.error('No se pudo guardar en localStorage:', error);
    return false;
  }
}

function load() {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    return text ? JSON.parse(text) : null;
  } catch (error) {
    console.error('Los datos guardados están dañados; se cargarán los datos de ejemplo.', error);
    return null;
  }
}

function notify() {
  listeners.forEach((listener) => {
    try {
      listener(state);
    } catch (error) {
      console.error('Error en un suscriptor del store:', error);
    }
  });
}

/* --------------------------------- API pública --------------------------------- */

/**
 * Carga el estado guardado. Si es la primera vez (o los datos están dañados),
 * usa `seedFactory()` para precargar datos de ejemplo.
 * Devuelve { firstRun } para que app.js pueda dar la bienvenida.
 */
export function initStore(seedFactory) {
  const saved = load();
  if (saved) {
    state = normalizeState(saved);
    return { firstRun: false };
  }
  state = normalizeState(typeof seedFactory === 'function' ? seedFactory() : null);
  persist();
  return { firstRun: true };
}

/** Estado actual (solo lectura por convención: para cambiarlo usa update). */
export function getState() {
  return state;
}

/**
 * Único punto de escritura. Recibe una función que modifica el estado; al terminar
 * se guarda en localStorage y se avisa a los suscriptores.
 * Con { silent: true } se guarda sin re-renderizar (útil mientras el usuario escribe).
 */
export function update(mutator, { silent = false } = {}) {
  mutator(state);
  const saved = persist();
  if (!silent) notify();
  return saved;
}

/** Reemplaza todo el estado (importar respaldo / restablecer ejemplo). */
export function replaceState(next) {
  state = normalizeState(next);
  const saved = persist();
  notify();
  return saved;
}

/** Suscribe una función a los cambios. Devuelve la función para desuscribirse. */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/* ---------------------------------- Selectores ---------------------------------- */

const EMPTY_LOG = Object.freeze({ steps: null, sleep: null, water: 0, pomodoros: 0 });

/** Lee el registro diario de una fecha sin modificar el estado. */
export function dailyLog(iso) {
  return { ...EMPTY_LOG, ...(state?.dailyLogs?.[iso] ?? {}) };
}

/** Para usar dentro de update(): devuelve (creándolo si falta) el registro de una fecha. */
export function ensureDailyLog(draft, iso) {
  if (!draft.dailyLogs[iso]) draft.dailyLogs[iso] = { ...EMPTY_LOG };
  return draft.dailyLogs[iso];
}
