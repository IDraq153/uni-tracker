// js/core/ui.js
// Piezas de interfaz compartidas por todos los módulos:
// iconos SVG, toasts, modales con formulario, diálogo de confirmación y sonidos suaves.

import { esc } from './utils.js';

/* ----------------------------------- Iconos ----------------------------------- */

const ICONS = {
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  book: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
  dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="2"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  play: '<path d="M7 4.5 19 12 7 19.5z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  skip: '<path d="M5 5l10 7-10 7zM19 5v14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  alert: '<path d="M12 3.5 2.5 20h19zM12 10v4.5M12 17.3v.2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8v.2"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  'chevron-left': '<path d="M15 18l-6-6 6-6"/>',
  'chevron-right': '<path d="M9 18l6-6-6-6"/>',
  'chevron-down': '<path d="M6 9l6 6 6-6"/>',
  award: '<circle cx="12" cy="9" r="6"/><path d="M8.5 14 7 21l5-3 5 3-1.5-7"/>',
  cap: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  checks: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>',
  note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6M12 2v3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  steps: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  droplet: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  scale: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 8.5a5.5 5.5 0 0 1 8 0M12 8.5l1.5 3"/>',
};

/** Devuelve el SVG de un icono listo para insertar en una plantilla HTML. */
export function icon(name) {
  const body = ICONS[name] ?? ICONS.info;
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
}

/** Rellena cualquier elemento con el atributo data-icon="nombre" (usado en index.html). */
export function hydrateIcons(scope = document) {
  scope.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = icon(el.dataset.icon);
  });
}

/* ----------------------------------- Toasts ----------------------------------- */

const TOAST_ICON = { success: 'check', error: 'alert', warning: 'alert', info: 'info' };

/** Notificación breve. type: 'success' | 'error' | 'warning' | 'info'. */
export function toast(message, type = 'success', duration = 3200) {
  const host = document.getElementById('toasts');
  if (!host) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${icon(TOAST_ICON[type] ?? 'info')}<span>${esc(message)}</span>`;
  host.appendChild(el);

  const remove = () => {
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 220);
  };
  const timer = setTimeout(remove, duration);
  el.addEventListener('click', () => {
    clearTimeout(timer);
    remove();
  });

  // No acumular más de 4 toasts a la vez
  while (host.children.length > 4) host.firstElementChild.remove();
}

/* ----------------------------------- Modales ----------------------------------- */

/** Envuelve un control en una etiqueta de formulario con texto de ayuda opcional. */
export function field(label, controlHTML, { hint = '', full = false, wide = false } = {}) {
  return `<label class="field${full ? ' full' : ''}${wide ? ' wide' : ''}"><span>${esc(label)}</span>${controlHTML}${hint ? `<small class="hint">${esc(hint)}</small>` : ''}</label>`;
}

/**
 * Abre un modal con formulario.
 * - onSubmit(datos, form): devuelve un texto para mostrar un error y mantener el modal abierto,
 *   `false` para mantenerlo abierto sin mensaje, o nada para cerrarlo.
 * - onDelete(): si se pasa, aparece un botón "Eliminar" a la izquierda.
 * - onOpen(form): para enganchar listeners propios (validación en vivo, etc.).
 * Devuelve la función que cierra el modal.
 */
export function openModal({
  title,
  bodyHTML,
  submitLabel = 'Guardar',
  cancelLabel = 'Cancelar',
  submitClass = 'btn-primary',
  onSubmit,
  onDelete,
  deleteLabel = 'Eliminar',
  onOpen,
  onClose,
  wide = false,
}) {
  const root = document.getElementById('modal-root');
  const previousFocus = document.activeElement;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <form class="modal${wide ? ' modal-wide' : ''}" novalidate role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head">
        <h2>${esc(title)}</h2>
        <button type="button" class="icon-btn" data-modal-close aria-label="Cerrar">${icon('x')}</button>
      </div>
      <div class="modal-body">
        ${bodyHTML}
        <p class="modal-error" role="alert"></p>
      </div>
      <div class="modal-foot">
        ${onDelete ? `<button type="button" class="btn btn-danger left" data-modal-delete>${icon('trash')}${esc(deleteLabel)}</button>` : ''}
        <button type="button" class="btn btn-ghost" data-modal-close>${esc(cancelLabel)}</button>
        <button type="submit" class="btn ${submitClass}">${esc(submitLabel)}</button>
      </div>
    </form>`;

  const form = overlay.querySelector('form');
  const errorEl = overlay.querySelector('.modal-error');
  let closed = false;

  function close(result) {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeydown, true);
    overlay.remove();
    if (previousFocus && document.contains(previousFocus)) previousFocus.focus?.();
    onClose?.(result);
  }

  function onKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      close(false);
      return;
    }
    // Mantener el foco dentro del modal
    if (event.key === 'Tab') {
      const focusable = [...form.querySelectorAll('button, input, select, textarea, [tabindex]')]
        .filter((el) => !el.disabled && el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) close(false);
  });
  overlay.querySelectorAll('[data-modal-close]').forEach((btn) => btn.addEventListener('click', () => close(false)));
  overlay.querySelector('[data-modal-delete]')?.addEventListener('click', () => {
    close(false);
    onDelete?.();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    errorEl.textContent = '';
    const data = Object.fromEntries(new FormData(form).entries());
    const result = onSubmit ? onSubmit(data, form) : undefined;
    if (typeof result === 'string') {
      errorEl.textContent = result;
      return;
    }
    if (result === false) return;
    close(true);
  });

  document.addEventListener('keydown', onKeydown, true);
  root.appendChild(overlay);
  onOpen?.(form);

  const firstInput = form.querySelector('[autofocus]')
    ?? form.querySelector('.modal-body input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), .modal-body select, .modal-body textarea');
  (firstInput ?? form.querySelector('button[type="submit"]'))?.focus();
  if (firstInput?.select && firstInput.type !== 'date' && firstInput.type !== 'time') firstInput.select();

  return close;
}

/** Diálogo de confirmación. Resuelve true si el usuario confirma. */
export function confirmDialog({ title, message, confirmLabel = 'Eliminar', danger = true }) {
  return new Promise((resolve) => {
    openModal({
      title,
      bodyHTML: `<p class="soft">${esc(message)}</p>`,
      submitLabel: confirmLabel,
      submitClass: danger ? 'btn-danger-solid' : 'btn-primary',
      onClose: (confirmed) => resolve(Boolean(confirmed)),
    });
  });
}

/* ----------------------------------- Sonido ----------------------------------- */

let audioContext = null;

/** Campanita suave con Web Audio (sin archivos). kind: 'done' | 'soft'. */
export function playChime(kind = 'done') {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioContext ??= new Ctx();
    if (audioContext.state === 'suspended') audioContext.resume();

    const notes = kind === 'done' ? [523.25, 659.25, 783.99] : [659.25, 523.25];
    notes.forEach((frequency, index) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const start = audioContext.currentTime + index * 0.2;
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.6);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.65);
    });
  } catch (error) {
    // El audio es un extra: si el navegador lo bloquea, la alerta visual sigue funcionando.
    console.warn('No se pudo reproducir el sonido:', error);
  }
}
