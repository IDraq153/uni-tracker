// js/modules/settings.js
// Página "Ajustes": tu perfil, datos del ciclo, Pomodoro, apariencia y respaldos.

import { getState, update } from '../core/store.js';
import { esc, toNumber, isValidISODate, validatePositive, formatGrade, formatDate } from '../core/utils.js';
import { icon, toast, confirmDialog, field } from '../core/ui.js';
import { exportBackup, importBackup, resetToSeed, lastExport } from '../core/backup.js';
import { isMobile } from '../core/device.js';
import { pageHead } from '../core/visual.js';

function profileCard(state) {
  return `
    <section class="card col-6" data-sec="Perfil">
      <div class="card-head"><div><h2>Perfil</h2><p class="sub">Cómo te saluda la app y qué aparece en tu tarjeta</p></div></div>
      <form class="stack-form" data-form="profile">
        ${field('Tu nombre', `<input class="input" name="userName" maxlength="40" value="${esc(state.settings.userName ?? '')}" placeholder="Ej. Alex">`)}
        ${field('Carrera', `<input class="input" name="career" maxlength="60" value="${esc(state.record.career ?? '')}" placeholder="Ej. Arquitectura">`)}
        ${field('Puesto en el orden de mérito', `<input class="input" name="ranking" maxlength="40" value="${esc(state.record.ranking ?? '')}" placeholder="Ej. Décimo superior">`)}
        <div><button class="btn btn-primary" type="submit">${icon('check')}Guardar perfil</button></div>
      </form>
    </section>`;
}

function cycleCard(state) {
  const { settings } = state;
  return `
    <section class="card col-6" data-sec="Perfil">
      <div class="card-head"><div><h2>Ciclo y carrera</h2><p class="sub">Sirve para fechas, semanas del calendario y tu avance</p></div></div>
      <form class="stack-form" data-form="cycle">
        ${field('Ciclo actual', `<input class="input" name="cycleName" maxlength="10" value="${esc(settings.cycleName ?? '')}" placeholder="Ej. 2027-1">`)}
        ${field('Inicio del ciclo', `<input class="input" name="cycleStart" type="date" value="${esc(settings.cycleStart ?? '')}">`,
          { hint: 'El lunes de la semana 1. Con esta fecha las evaluaciones "semana 13" del sílabo toman fecha y el calendario muestra el número de semana.' })}
        ${field('Créditos para egresar', `<input class="input" name="careerCredits" type="number" min="0" max="400" step="1" value="${settings.careerCredits || ''}" placeholder="Ej. 220">`,
          { hint: 'Opcional. Con este número Rendimiento te muestra cuánto te falta para terminar la carrera.' })}
        ${field('Meta de mérito', `<input class="input" name="meritTarget" type="number" min="0" max="20" step="0.01" value="${settings.meritTarget ?? ''}" placeholder="Tu mérito actual">`,
          { hint: 'Opcional. La usa Notas para decirte cuánto necesitas. Vacío: tu mérito actual.' })}
        <div><button class="btn btn-primary" type="submit">${icon('check')}Guardar ciclo</button></div>
      </form>
    </section>`;
}

function pomodoroCard(state) {
  const config = state.settings.pomodoro;
  return `
    <section class="card col-6" data-sec="Preferencias">
      <div class="card-head"><div><h2>Pomodoro</h2><p class="sub">Duración de cada bloque de estudio</p></div></div>
      <form class="stack-form" data-form="pomodoro">
        <div class="form-grid">
          ${field('Enfoque (minutos)', `<input class="input" name="work" type="number" min="1" max="120" step="1" value="${config.work}">`)}
          ${field('Descanso (minutos)', `<input class="input" name="rest" type="number" min="1" max="60" step="1" value="${config.rest}">`)}
        </div>
        <label class="check-line"><input type="checkbox" name="sound" ${config.sound ? 'checked' : ''}><span>Sonido suave al terminar</span></label>
        <div><button class="btn btn-primary" type="submit">${icon('check')}Guardar Pomodoro</button></div>
      </form>
    </section>`;
}

function appearanceCard(state) {
  const theme = state.settings.theme === 'light' ? 'light' : 'dark';
  return `
    <section class="card col-6" data-sec="Preferencias">
      <div class="card-head"><div><h2>Apariencia</h2><p class="sub">También puedes cambiarlo con el ícono junto al nombre de la app</p></div></div>
      <div class="theme-pick">
        <button class="theme-opt is-dark ${theme === 'dark' ? 'is-on' : ''}" data-action="set-theme" data-theme="dark" aria-pressed="${theme === 'dark'}">
          <span class="theme-swatch"><i></i><i></i><i></i></span>Oscuro
        </button>
        <button class="theme-opt is-light ${theme === 'light' ? 'is-on' : ''}" data-action="set-theme" data-theme="light" aria-pressed="${theme === 'light'}">
          <span class="theme-swatch"><i></i><i></i><i></i></span>Claro
        </button>
      </div>
    </section>`;
}

function dataCard(state) {
  const counts = [
    [state.courses.length, 'cursos'], [state.record.cycles.length, 'ciclos en el récord'], [state.archive.length, 'ciclos archivados'],
    [state.notes.length, 'apuntes'], [state.tasks.length, 'tareas'], [state.focus.sessions.length, 'bloques de estudio'],
  ];
  return `
    <section class="card col-12" data-sec="Datos">
      <div class="card-head"><div><h2>Tus datos</h2><p class="sub">Todo se guarda solo en este navegador. Exporta un respaldo antes de limpiar el navegador o cambiar de computadora.</p></div></div>
      ${isMobile() ? `<p class="last-export">${lastExport() ? `Último respaldo exportado: <b>${esc(formatDate(lastExport(), { year: true }))}</b>` : 'Aún no exportas un respaldo desde aquí.'}</p>` : ''}
      <div class="data-counts">${counts.map(([n, label]) => `<span><b class="num">${n}</b>${label}</span>`).join('')}</div>
      <div class="row-wrap" style="margin-top:14px">
        <button class="btn btn-primary" data-action="export">${icon('download')}Exportar respaldo</button>
        <button class="btn" data-action="import">${icon('upload')}Importar respaldo</button>
        <button class="btn btn-danger" data-action="reset">${icon('refresh')}Restablecer datos de ejemplo</button>
      </div>
    </section>`;
}

/** Abre el selector de archivos y reemplaza los datos (también lo usa Inicio). */
export function pickBackup() {
  document.getElementById('backup-file')?.remove(); // uno anterior que se canceló
  const input = document.createElement('input');
  input.type = 'file';
  input.id = 'backup-file';
  input.accept = '.json,application/json';
  input.hidden = true;
  document.body.appendChild(input); // iOS necesita que esté en el documento
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    const ok = await confirmDialog({
      title: 'Importar respaldo',
      message: `Se reemplazarán todos tus datos actuales por los de "${file.name}". Si quieres conservarlos, exporta un respaldo antes.`,
      confirmLabel: 'Importar y reemplazar',
    });
    if (!ok) return;
    try {
      const summary = await importBackup(file);
      toast(`Respaldo importado: ${summary.courses} cursos y ${summary.tasks} tareas`);
    } catch (error) {
      toast(error.message || 'No se pudo importar el archivo', 'error', 5000);
    }
  });
  input.click();
}

export function render(root) {
  const state = getState();
  root.innerHTML = `
    ${pageHead({ ico: 'gear', title: 'Ajustes' })}
    <div class="grid grid-12">
      ${isMobile() ? dataCard(state) : ''}
      ${profileCard(state)}
      ${cycleCard(state)}
      ${pomodoroCard(state)}
      ${appearanceCard(state)}
      ${isMobile() ? '' : dataCard(state)}
    </div>`;

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    switch (button.dataset.action) {
      case 'set-theme':
        update((s) => { s.settings.theme = button.dataset.theme === 'light' ? 'light' : 'dark'; });
        break;
      case 'export':
        try {
          const name = await exportBackup();
          if (!name) break;
          toast(`Respaldo exportado: ${name}`);
          if (isMobile()) {
            const line = document.querySelector('.last-export');
            if (line) line.innerHTML = `Último respaldo exportado: <b>${esc(formatDate(lastExport(), { year: true }))}</b>`;
          }
        } catch { toast('No se pudo exportar el respaldo', 'error'); }
        break;
      case 'import': pickBackup(); break;
      case 'reset': {
        const ok = await confirmDialog({
          title: 'Restablecer datos de ejemplo',
          message: 'Se borrarán tus cursos, notas, récord, apuntes, horario y tareas, y se cargarán datos de ejemplo. Exporta un respaldo antes si quieres conservarlos.',
          confirmLabel: 'Restablecer',
        });
        if (!ok) return;
        resetToSeed();
        location.hash = '#/hoy';
        toast('Datos de ejemplo restablecidos');
        break;
      }
      default: break;
    }
  });

  root.addEventListener('submit', (event) => {
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());

    if (form.dataset.form === 'profile') {
      update((s) => {
        s.settings.userName = String(data.userName ?? '').trim();
        s.record.career = String(data.career ?? '').trim();
        s.record.ranking = String(data.ranking ?? '').trim();
      });
      toast('Perfil guardado');
    }

    if (form.dataset.form === 'cycle') {
      if (data.cycleStart && !isValidISODate(data.cycleStart)) { toast('La fecha de inicio no es válida', 'error'); return; }
      const credits = toNumber(data.careerCredits);
      if (credits !== null && (credits < 0 || credits > 400)) { toast('Los créditos deben estar entre 0 y 400', 'error'); return; }
      const merit = toNumber(data.meritTarget);
      if (String(data.meritTarget ?? '').trim() && (merit === null || merit < 0 || merit > 20)) { toast('La meta de mérito debe estar entre 0 y 20', 'error'); return; }
      update((s) => {
        s.settings.meritTarget = merit;
        s.settings.cycleName = String(data.cycleName ?? '').trim();
        s.settings.cycleStart = data.cycleStart || '';
        s.settings.careerCredits = credits ? Math.round(credits) : 0;
      });
      toast('Ciclo guardado');
    }

    if (form.dataset.form === 'pomodoro') {
      const work = validatePositive(data.work, 'El tiempo de enfoque', { integer: true, max: 120 });
      if (!work.ok) { toast(work.message, 'error'); return; }
      const rest = validatePositive(data.rest, 'El tiempo de descanso', { integer: true, max: 60 });
      if (!rest.ok) { toast(rest.message, 'error'); return; }
      update((s) => { s.settings.pomodoro = { work: work.value, rest: rest.value, sound: data.sound === 'on' }; });
      toast(`Pomodoro: ${formatGrade(work.value)} min de enfoque y ${formatGrade(rest.value)} de descanso`);
    }
  });
}
