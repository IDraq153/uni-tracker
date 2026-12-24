// js/core/backup.js
// Portabilidad de datos: exportar / importar respaldos .json y datos de ejemplo (semilla).

import { createEmptyState, getState, replaceState, STATE_VERSION } from './store.js';
import { addDays, todayISO, weekdayIndex, round } from './utils.js';

const APP_ID = 'uni-gym-tracker';

/** Ids de los cursos de ejemplo (la importación de Excel ofrece quitarlos). */
export const SEED_COURSE_IDS = ['cur_eda2', 'cur_gestfin', 'cur_redes', 'cur_estad'];

/* ------------------------------- Exportar / importar ------------------------------- */

/** Fecha del último respaldo exportado. Va aparte del estado: es de este dispositivo. */
export const LAST_EXPORT_KEY = 'uni-tracker:last-export';

export function lastExport() {
  return localStorage.getItem(LAST_EXPORT_KEY) || '';
}

function download(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exporta todo el estado como archivo .json: en el celular con la hoja de compartir
 * (en la app instalada del iPhone las descargas fallan) y en el PC como descarga.
 * Devuelve el nombre del archivo, o null si se canceló.
 */
export async function exportBackup() {
  const payload = {
    app: APP_ID,
    version: STATE_VERSION,
    exportedAt: new Date().toISOString(),
    data: getState(),
  };
  const fileName = `uni-gym-tracker-respaldo-${todayISO()}.json`;
  const file = new File([JSON.stringify(payload, null, 2)], fileName, { type: 'application/json' });
  let shared = false;
  if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      // Se llama sin esperar nada antes: iOS exige que venga directo del toque
      await navigator.share({ files: [file] });
      shared = true;
    } catch (error) {
      if (error?.name === 'AbortError') return null;
    }
  }
  if (!shared) download(file);
  localStorage.setItem(LAST_EXPORT_KEY, todayISO());
  return fileName;
}

/** Comprueba que un objeto tenga la forma mínima de un respaldo de esta app. */
function looksLikeState(candidate) {
  return Boolean(
    candidate &&
    typeof candidate === 'object' &&
    Array.isArray(candidate.courses) &&
    candidate.gym && typeof candidate.gym === 'object' &&
    Array.isArray(candidate.tasks),
  );
}

/**
 * Lee un archivo .json elegido por el usuario y reemplaza el estado actual.
 * Acepta tanto el formato exportado ({ app, data }) como el estado "crudo".
 * Rechaza con un Error de mensaje legible si el archivo no sirve.
 */
export async function importBackup(file) {
  if (!file) throw new Error('No se seleccionó ningún archivo.');

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }

  const data = parsed && parsed.app === APP_ID && parsed.data ? parsed.data : parsed;
  if (!looksLikeState(data)) {
    throw new Error('El archivo no parece un respaldo de Uni Tracker.');
  }

  replaceState(data);
  return {
    courses: data.courses.length,
    sessions: Array.isArray(data.gym.sessions) ? data.gym.sessions.length : 0,
    tasks: data.tasks.length,
  };
}

/** Borra todo y vuelve a cargar los datos de ejemplo. */
export function resetToSeed() {
  const seed = createSeedData();
  seed.settings.theme = getState()?.settings?.theme ?? seed.settings.theme; // conserva el tema elegido
  replaceState(seed);
}

/* --------------------------------- Datos semilla --------------------------------- */

/**
 * Datos de ejemplo. Todas las fechas se calculan respecto a hoy para que el
 * dashboard siempre muestre evaluaciones próximas e historial reciente.
 */
export function createSeedData() {
  const today = todayISO();
  const day = (offset) => addDays(today, offset);
  const now = new Date();
  const state = createEmptyState();

  state.settings.cycleName = `Ciclo ${now.getFullYear()}-${now.getMonth() < 7 ? 1 : 2}`;

  /* ----- Cursos y evaluaciones (cada curso suma 100 %) ----- */
  const graded = (id, name, offset, weight, grade) => ({ id, name, date: day(offset), weight, status: 'calificada', grade });
  const pending = (id, name, offset, weight) => ({ id, name, date: day(offset), weight, status: 'pendiente', grade: null });

  state.courses = [
    {
      id: 'cur_eda2', name: 'Estructuras de Datos y Algoritmos II', credits: 4, color: 'violet', minGrade: 10.5, targetGrade: 14,
      evals: [
        graded('eva_eda_1', 'EVA 1', -52, 15, 14),
        graded('eva_eda_p', 'Parcial', -30, 25, 13),
        graded('eva_eda_2', 'EVA 2', -16, 15, 12),
        pending('eva_eda_pf', 'Proyecto final', 12, 20),
        pending('eva_eda_f', 'Examen final', 24, 25),
      ],
    },
    {
      id: 'cur_gestfin', name: 'Gestión Financiera', credits: 3, color: 'aqua', minGrade: 10.5, targetGrade: 16,
      evals: [
        graded('eva_gf_1', 'EVA 1', -48, 20, 16),
        graded('eva_gf_p', 'Parcial', -29, 25, 15),
        pending('eva_gf_2', 'EVA 2', 6, 20),
        pending('eva_gf_t', 'Trabajo de ciclo', 15, 15),
        pending('eva_gf_f', 'Examen final', 26, 20),
      ],
    },
    {
      id: 'cur_redes', name: 'Redes de Computadoras', credits: 4, color: 'blue', minGrade: 10.5, targetGrade: 12,
      evals: [
        graded('eva_red_l1', 'Laboratorio 1', -45, 10, 11),
        graded('eva_red_1', 'EVA 1', -38, 15, 9),
        graded('eva_red_p', 'Parcial', -28, 25, 8),
        pending('eva_red_l2', 'Laboratorio 2', 4, 10),
        pending('eva_red_pr', 'Proyecto', 18, 15),
        pending('eva_red_f', 'Examen final', 27, 25),
      ],
    },
    {
      id: 'cur_estad', name: 'Estadística Aplicada', credits: 3, color: 'orange', minGrade: 10.5, targetGrade: 11,
      evals: [
        graded('eva_est_1', 'EVA 1', -44, 20, 5),
        graded('eva_est_p', 'Parcial', -27, 30, 4),
        pending('eva_est_2', 'EVA 2', 9, 20),
        pending('eva_est_f', 'Examen final', 25, 30),
      ],
    },
  ];

  /* ----- Rutinas: Push / Pull / Legs ----- */
  // base = peso inicial del historial de ejemplo; inc = cuánto sube por semana
  const exercise = (id, name, sets, repMin, repMax, rest, base, inc) => ({ id, name, sets, repMin, repMax, rest, base, inc });
  const routineDefs = [
    {
      id: 'rut_push', name: 'Push', focus: 'Pecho, hombros y tríceps', days: [1, 4],
      exercises: [
        exercise('ej_banca', 'Press banca', 4, 6, 10, 120, 55, 2.5),
        exercise('ej_militar', 'Press militar', 3, 8, 12, 90, 32.5, 2.5),
        exercise('ej_inclinado', 'Press inclinado con mancuernas', 3, 8, 12, 90, 20, 2),
        exercise('ej_laterales', 'Elevaciones laterales', 4, 12, 15, 60, 8, 1),
        exercise('ej_triceps', 'Extensión de tríceps en polea', 3, 10, 15, 60, 22.5, 2.5),
      ],
    },
    {
      id: 'rut_pull', name: 'Pull', focus: 'Espalda y bíceps', days: [2, 5],
      exercises: [
        exercise('ej_jalon', 'Jalón al pecho', 4, 6, 10, 120, 50, 2.5),
        exercise('ej_remo', 'Remo con barra', 4, 8, 12, 120, 45, 2.5),
        exercise('ej_remo_polea', 'Remo sentado en polea', 3, 10, 12, 90, 40, 2.5),
        exercise('ej_facepull', 'Face pull', 3, 12, 15, 60, 17.5, 2.5),
        exercise('ej_curl', 'Curl de bíceps con barra', 3, 8, 12, 60, 25, 2.5),
      ],
    },
    {
      id: 'rut_legs', name: 'Legs', focus: 'Cuádriceps, femorales y glúteos', days: [3, 6],
      exercises: [
        exercise('ej_sentadilla', 'Sentadilla', 4, 5, 8, 180, 70, 5),
        exercise('ej_rumano', 'Peso muerto rumano', 3, 8, 12, 120, 60, 5),
        exercise('ej_prensa', 'Prensa', 3, 10, 15, 120, 120, 10),
        exercise('ej_femoral', 'Curl femoral', 3, 10, 15, 90, 30, 2.5),
        exercise('ej_talones', 'Elevación de talones', 4, 12, 20, 60, 40, 5),
      ],
    },
  ];

  state.gym.routines = routineDefs.map((routine) => ({
    id: routine.id,
    name: routine.name,
    focus: routine.focus,
    days: routine.days,
    exercises: routine.exercises.map(({ id, name, sets, repMin, repMax, rest }) => ({ id, name, sets, repMin, repMax, rest })),
  }));

  /* ----- Historial: 3 semanas de sesiones con sobrecarga progresiva ----- */
  for (let offset = -21; offset <= -1; offset += 1) {
    const iso = day(offset);
    const routine = routineDefs.find((r) => r.days.includes(weekdayIndex(iso)));
    if (!routine) continue;
    const week = Math.floor((offset + 21) / 7); // 0, 1, 2

    state.gym.sessions.push({
      id: `ses_seed_${offset + 21}`,
      date: iso,
      routineId: routine.id,
      routineName: routine.name,
      durationMin: 62 + ((offset + 21) % 4) * 6,
      entries: routine.exercises.map((ex) => ({
        exerciseId: ex.id,
        name: ex.name,
        sets: Array.from({ length: ex.sets }, (_, index) => ({
          kg: ex.base + week * ex.inc,
          reps: Math.min(ex.repMax, Math.max(ex.repMin, ex.repMin + 2 + (week % 2) - Math.floor((index + 1) / 2))),
        })),
      })),
    });
  }

  /* ----- Peso corporal: 8 semanas ----- */
  const wiggle = [0, 0.3, -0.1, 0.2, 0.1, -0.2, 0.2, 0];
  state.gym.bodyWeight = wiggle.map((delta, index) => ({
    id: `pc_seed_${index}`,
    date: day(-49 + index * 7),
    kg: round(72.4 + index * 0.22 + delta, 1),
  }));

  /* ----- Registro diario: pasos, sueño y agua de las últimas 2 semanas ----- */
  for (let offset = -13; offset <= -1; offset += 1) {
    const n = Math.abs(offset);
    state.dailyLogs[day(offset)] = {
      steps: 5200 + ((n * 1931) % 5600),
      sleep: 6 + ((n * 7) % 5) * 0.5,
      water: 5 + ((n * 3) % 4),
      pomodoros: (n * 5) % 4,
    };
  }
  state.dailyLogs[today] = { steps: 4200, sleep: 7, water: 3, pomodoros: 0 };

  /* ----- Horario semanal (1 = lunes … 7 = domingo) ----- */
  const block = (id, title, type, dayIndex, start, end) => ({ id: `blq_${id}`, title, type, day: dayIndex, start, end });
  state.schedule.blocks = [
    block('eda_l', 'EDA II', 'clase', 1, '08:00', '10:00'),
    block('eda_x', 'EDA II', 'clase', 3, '08:00', '10:00'),
    block('gf_m', 'Gestión Financiera', 'clase', 2, '10:00', '12:00'),
    block('gf_j', 'Gestión Financiera', 'clase', 4, '10:00', '12:00'),
    block('red_l', 'Redes', 'clase', 1, '14:00', '16:00'),
    block('red_v', 'Laboratorio de Redes', 'clase', 5, '08:00', '11:00'),
    block('est_m', 'Estadística Aplicada', 'clase', 2, '14:00', '16:00'),
    block('est_j', 'Estadística Aplicada', 'clase', 4, '14:00', '16:00'),
    block('std_l', 'Estudio: Redes', 'estudio', 1, '16:30', '18:30'),
    block('std_m', 'Estudio: Estadística', 'estudio', 2, '16:30', '18:00'),
    block('std_x', 'Avance del proyecto de EDA II', 'estudio', 3, '18:00', '19:30'),
    block('std_s', 'Repaso semanal', 'estudio', 6, '15:00', '17:00'),
    block('lib_v', 'Tiempo libre', 'libre', 5, '21:00', '23:00'),
    block('lib_d', 'Descanso y familia', 'libre', 7, '16:00', '19:00'),
  ];

  /* ----- Tareas ----- */
  const task = (id, title, category, priority, dueOffset, done = false) => ({
    id: `tar_${id}`, title, category, priority, due: dueOffset === null ? '' : day(dueOffset), done, createdAt: Date.now() - id * 1000,
  });
  state.tasks = [
    task(1, 'Avanzar el informe del proyecto final de EDA II', 'Universidad', 'alta', 3),
    task(2, 'Configurar la topología del laboratorio de Redes', 'Universidad', 'alta', 4),
    task(3, 'Resolver la práctica dirigida de Estadística', 'Universidad', 'media', 2),
    task(4, 'Leer el capítulo de costo de capital', 'Universidad', 'media', 5),
    task(7, 'Renovar el carné universitario', 'Personal', 'baja', 10),
    task(8, 'Ordenar los apuntes de la semana', 'Personal', 'baja', -1, true),
  ];

  /* ----- Hábitos recurrentes (con algo de historial para ver rachas) ----- */
  const habit = (id, name, pattern) => {
    const log = {};
    pattern.forEach((done, index) => {
      if (done) log[day(-(index + 1))] = true;
    });
    return { id: `hab_${id}`, name, log };
  };
  state.habits = [
    habit('leer', 'Leer 20 minutos', [1, 1, 1, 0, 1, 1, 0]),
    habit('estirar', 'Estirar 10 minutos', [1, 1, 0, 1, 1, 0, 1]),
    habit('repasar', 'Repasar los apuntes del día', [1, 0, 1, 1, 0, 1, 1]),
    habit('dormir', 'Acostarme antes de las 12', [0, 1, 1, 0, 0, 1, 0]),
  ];

  return state;
}
