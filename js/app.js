// js/app.js
// Punto de entrada: inicializa el store, enruta las páginas por hash (sin recargar la página),
// aplica el tema y mantiene al día la barra lateral (perfil y contadores).

import { initStore, getState, update, subscribe, createEmptyState } from './core/store.js';
import { startOffline } from './core/offline.js';
import { createSeedData } from './core/backup.js';
const startSync = async () => null; // sin IA local en la versión publicada
import { icon, hydrateIcons, toast } from './core/ui.js';
import * as dashboard from './modules/dashboard.js';
import * as calendar from './modules/calendar.js';
import * as courses from './modules/courses.js';
import * as schedule from './modules/schedule.js';
import * as notes from './modules/notes.js';
import * as focus from './modules/focus.js';
import * as plan from './modules/plan.js';
import * as performance from './modules/record.js';
import * as settings from './modules/settings.js';
import * as grades from './modules/grades.js';
import { sectionize } from './core/sections.js';
import { mobileQuery, isMobile, isPublished } from './core/device.js';
import { recordCycles, meritAverage, userName } from './modules/record.js';
import { esc, todayISO, addDays, isValidISODate } from './core/utils.js';

const APP_NAME = 'Uni Tracker';

/* ------------------------------------- Rutas ------------------------------------- */
// Cada módulo expone render(contenedor, parámetros). Ejemplos de URL:
//   #/hoy  #/calendario  #/tareas  #/cursos  #/cursos/<id>  #/horario
//   #/apuntes  #/apuntes/curso/<id>  #/enfoque  #/plan  #/rendimiento  #/ajustes  #/notas

const routes = {
  hoy: { title: 'Inicio', module: dashboard },
  calendario: { title: 'Calendario', module: calendar },
  tareas: { title: 'Tareas', module: { render: schedule.renderTasks } },
  cursos: { title: 'Cursos', module: courses },
  horario: { title: 'Horario', module: schedule },
  apuntes: { title: 'Apuntes', module: notes },
  enfoque: { title: 'Enfoque', module: focus },
  plan: { title: 'Plan', module: plan },
  rendimiento: { title: 'Rendimiento', module: performance },
  ajustes: { title: 'Ajustes', module: settings },
  notas: { title: 'Notas', module: grades },
};

const viewEl = document.getElementById('view');
const mainEl = document.getElementById('main');
let currentRouteKey = null;
let cleanupView = null; // lo que la vista anterior deba apagar (temporizadores, listeners)

function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  // Rutas viejas: las pestañas de récord y mérito ahora son la página Rendimiento
  if (parts[0] === 'hoy' && ['universidad', 'merito'].includes(parts[1])) return { name: 'rendimiento', params: [] };
  if (parts[0] === 'horario' && parts[1] === 'tareas') return { name: 'tareas', params: [] };
  const name = routes[parts[0]] ? parts[0] : 'hoy';
  return { name, params: parts.slice(1) };
}

/**
 * Dibuja la vista activa. Se crea un contenedor nuevo en cada render para que los
 * listeners del anterior desaparezcan con él (cada módulo los engancha a su raíz).
 */
function render({ animate = false } = {}) {
  const { name, params } = parseHash();
  const route = routes[name];

  // Recordar qué campo tenía el foco para devolvérselo tras redibujar
  const active = document.activeElement;
  const focusId = active && viewEl.contains(active) ? active.id : '';

  if (typeof cleanupView === 'function') cleanupView();
  cleanupView = null;

  const root = document.createElement('div');
  root.className = `view${animate ? ' view-enter' : ''}`;
  viewEl.replaceChildren(root);

  document.body.dataset.title = `${route.title} | ${APP_NAME}`;
  document.title = document.body.dataset.title;

  try {
    cleanupView = route.module.render(root, params, { entering: animate });
  } catch (error) {
    console.error(error);
    root.innerHTML = `
      <div class="empty" role="alert">
        <strong>No se pudo mostrar esta vista</strong>
        ${icon('alert')} Revisa la consola del navegador. Si el problema continúa, usa "Restablecer ejemplo" en la barra lateral.
      </div>`;
  }

  if (isMobile()) sectionize(root, `${name}/${params.join('/')}`, mainEl);

  renderProfile();
  renderBadges();

  document.querySelectorAll('.sidebar a[data-route], .m-tabs a, .m-sheet a').forEach((link) => {
    if (link.dataset.route === name) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  // En celular, "Más" queda marcado si la sección actual vive dentro de él
  document.getElementById('btn-more').classList.toggle('is-on', Boolean(document.querySelector(`.m-sheet a[data-route="${name}"]`)));

  if (focusId) {
    const target = document.getElementById(focusId);
    if (target) {
      target.focus({ preventScroll: true });
    }
  }
}

function onRouteChange() {
  const { name, params } = parseHash();
  const key = `${name}/${params.join('/')}`;
  const changedSection = key !== currentRouteKey;
  currentRouteKey = key;
  render({ animate: changedSection });
  if (changedSection) mainEl.scrollTop = 0;
}

/* ------------------------------ Barra lateral: perfil ------------------------------ */

/** Tarjeta con tu nombre y tus dos números clave (PPA y promedio de mérito). */
function renderProfile() {
  const el = document.getElementById('side-profile');
  if (!el) return;
  const state = getState();
  const name = userName(state) || 'Tu perfil';
  const cycles = recordCycles(state);
  const last = cycles[cycles.length - 1];
  const merit = meritAverage(cycles);
  const initial = name.trim().charAt(0).toUpperCase() || 'U';
  el.innerHTML = `
    <span class="avatar" aria-hidden="true">${esc(initial)}</span>
    <span class="profile-text">
      <span class="profile-name">${esc(name)}</span>
      <span class="profile-sub">${esc(state.record.ranking || state.record.career || 'Agrega tu récord')}</span>
    </span>
    ${last ? `<span class="profile-stats">
      <span><b class="num">${last.ppa.toFixed(2)}</b><i>PPA</i></span>
      ${merit ? `<span><b class="num">${merit.value.toFixed(2)}</b><i>Mérito</i></span>` : ''}
    </span>` : ''}`;
}

/* -------------------------------------- Tema -------------------------------------- */

function applyTheme() {
  const theme = getState().settings.theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  const isDark = theme === 'dark';
  const button = document.getElementById('btn-theme');
  button.setAttribute('aria-pressed', String(!isDark));
  document.getElementById('theme-icon').innerHTML = icon(isDark ? 'sun' : 'moon');
  document.getElementById('theme-label').textContent = isDark ? 'Modo claro' : 'Modo oscuro';
  button.title = isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
}

/* --------------------------- Barra lateral: contadores --------------------------- */

/** Números pequeños junto a Tareas y Calendario (pendientes y evaluaciones de la semana). */
function renderBadges() {
  const state = getState();
  const today = todayISO();
  const week = addDays(today, 7);
  const pending = state.tasks.filter((t) => !t.done).length;
  const soon = state.courses.reduce((n, c) => n + c.evals.filter((e) =>
    !(e.status === 'calificada' && Number.isFinite(e.grade)) && isValidISODate(e.date) && e.date >= today && e.date <= week).length, 0);
  const set = (route, value, title) => {
    const el = document.querySelector(`#nav a[data-route="${route}"] .nav-count`);
    if (!el) return;
    el.textContent = value ? String(value) : '';
    el.title = value ? title : '';
  };
  set('tareas', pending, `${pending} tareas pendientes`);
  set('calendario', soon, `${soon} evaluaciones en los próximos 7 días`);
}

function bindSidebar() {
  document.getElementById('btn-theme').addEventListener('click', () => {
    update((s) => { s.settings.theme = s.settings.theme === 'light' ? 'dark' : 'light'; });
  });
}

/* -------------------------------- Celular: hoja Más -------------------------------- */

function bindMoreSheet() {
  const sheet = document.getElementById('m-sheet');
  const button = document.getElementById('btn-more');
  const toggle = (open) => {
    sheet.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) sheet.querySelector('a').focus({ preventScroll: true });
  };
  button.addEventListener('click', () => toggle(sheet.hidden));
  sheet.addEventListener('click', (event) => {
    if (event.target === sheet || event.target.closest('a')) toggle(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !sheet.hidden) { toggle(false); button.focus(); }
  });
  window.addEventListener('hashchange', () => toggle(false));
  document.getElementById('btn-theme-m').addEventListener('click', () => {
    toggle(false);
    document.getElementById('btn-theme').click();
  });
}

/* ------------------------------- Enlace a la IA local ------------------------------- */

function syncAiLink() {}

/* ----------------------------------- Arranque ----------------------------------- */

function start() {
  // La versión publicada empieza vacía (los datos llegan con un respaldo); en el PC, con ejemplos
  const { firstRun } = initStore(isPublished() ? createEmptyState : createSeedData);

  hydrateIcons();
  applyTheme();
  bindSidebar();
  bindMoreSheet();
  syncAiLink();

  // Al cruzar los 860px (o girar el celular) se redibuja con el diseño que toca
  mobileQuery.addEventListener('change', () => {
    document.getElementById('m-sheet').hidden = true;
    syncAiLink();
    render();
  });

  // Reactividad: cualquier update() del store vuelve a pintar la vista activa
  subscribe(() => {
    applyTheme();
    render();
  });

  // Si la app (PWA) se quedó abierta de un día para otro, al volver se redibuja
  let day = todayISO();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !isMobile() || day === todayISO()) return;
    day = todayISO();
    render();
  });

  window.addEventListener('hashchange', onRouteChange);
  if (!location.hash) history.replaceState(null, '', '#/hoy');
  onRouteChange();

  if (firstRun && !isPublished()) {
    toast('Cargamos datos de ejemplo para que explores. Edítalos o bórralos cuando quieras.', 'info', 6000);
  }

  // Copia compartida con la IA local: solo actúa si la web la sirve su servidor (/api/state)
  // La versión publicada no tiene servidor de la IA: ni se consulta
  (isPublished() ? Promise.resolve() : startSync({ firstRun, toast }))
    .catch((error) => console.error('Sync:', error))
    .then(() => { if (plan.refreshPlan()) toast('Horario del plan actualizado'); });

  if (isPublished()) startOffline();
}

start();
