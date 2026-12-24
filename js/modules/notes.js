// js/modules/notes.js
// Página "Apuntes": notas por curso al estilo Notion. Lista a la izquierda (con búsqueda
// y filtro por curso) y editor a la derecha que guarda solo mientras escribes.
// Admite un formato simple: # títulos, - listas, - [ ] pendientes, **negrita**, `código`.

import { getState, update } from '../core/store.js';
import { uid, esc } from '../core/utils.js';
import { icon, toast, confirmDialog } from '../core/ui.js';
import { pageHead } from '../core/visual.js';
import { courseColor } from './courses.js';

// Estado de la vista (no se guarda)
const view = { noteId: null, course: 'all', query: '', mode: 'edit', focusTitle: false };

/* ---------------------------------- Utilidades ---------------------------------- */

function timeAgo(ms) {
  if (!ms) return '';
  const minutes = Math.round((Date.now() - ms) / 60000);
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'ayer' : `hace ${days} días`;
}

function snippet(body) {
  return String(body ?? '').replace(/[#*`>\-[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
}

/** Convierte el formato simple a HTML seguro (todo se escapa antes). */
export function renderMarkdown(text) {
  const inline = (s) => s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>');
  const lines = esc(text ?? '').split('\n');
  const out = [];
  let list = null; // 'ul' | 'ol' | 'checks'
  const close = () => { if (list) { out.push(list === 'ol' ? '</ol>' : '</ul>'); list = null; } };
  lines.forEach((raw) => {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^\s*[-*] \[( |x|X)\] (.*)$/))) {
      if (list !== 'checks') { close(); out.push('<ul class="md-checks">'); list = 'checks'; }
      out.push(`<li class="${m[1].trim() ? 'is-done' : ''}"><span class="md-box">${m[1].trim() ? '✓' : ''}</span>${inline(m[2])}</li>`);
    } else if ((m = line.match(/^\s*[-*] (.*)$/))) {
      if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = line.match(/^\s*\d+[.)] (.*)$/))) {
      if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; }
      out.push(`<li>${inline(m[1])}</li>`);
    } else {
      close();
      if ((m = line.match(/^### (.*)$/))) out.push(`<h5>${inline(m[1])}</h5>`);
      else if ((m = line.match(/^## (.*)$/))) out.push(`<h4>${inline(m[1])}</h4>`);
      else if ((m = line.match(/^# (.*)$/))) out.push(`<h3>${inline(m[1])}</h3>`);
      else if ((m = line.match(/^&gt; (.*)$/))) out.push(`<blockquote>${inline(m[1])}</blockquote>`);
      else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
      else out.push('<div class="md-gap"></div>');
    }
  });
  close();
  return out.join('');
}

/* ------------------------------------ Vista ------------------------------------ */

function visibleNotes(state) {
  const q = view.query.trim().toLowerCase();
  return [...state.notes]
    .filter((n) => view.course === 'all' || (view.course === 'none' ? !n.courseId : n.courseId === view.course))
    .filter((n) => !q || `${n.title} ${n.body}`.toLowerCase().includes(q))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

function courseLabel(state, courseId) {
  const course = state.courses.find((c) => c.id === courseId);
  return course ? { name: course.name, color: courseColor(course) } : { name: 'General', color: 'var(--text-3)' };
}

function listPane(state, notes) {
  return `
    <section class="card notes-list">
      <div class="notes-tools">
        <label class="search">${icon('search')}<input class="input" id="note-search" type="search" placeholder="Buscar en tus apuntes" value="${esc(view.query)}"></label>
        <select class="select" id="note-filter" aria-label="Filtrar por curso">
          <option value="all" ${view.course === 'all' ? 'selected' : ''}>Todos los cursos</option>
          ${state.courses.map((c) => `<option value="${esc(c.id)}" ${view.course === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          <option value="none" ${view.course === 'none' ? 'selected' : ''}>General</option>
        </select>
      </div>
      ${notes.length ? `
        <div class="notes-items">
          ${notes.map((n) => {
            const c = courseLabel(state, n.courseId);
            return `
              <button class="note-item ${n.id === view.noteId ? 'is-active' : ''}" data-action="open-note" data-id="${esc(n.id)}">
                <span class="note-item-title">${esc(n.title || 'Sin título')}</span>
                <span class="note-item-meta"><span class="dot" style="--course:${c.color}"></span>${esc(c.name)}, ${esc(timeAgo(n.updatedAt))}</span>
                ${snippet(n.body) ? `<span class="note-item-snip">${esc(snippet(n.body))}</span>` : ''}
              </button>`;
          }).join('')}
        </div>` : `
        <div class="empty"><strong>${state.notes.length ? 'Nada coincide' : 'Aún no tienes apuntes'}</strong>
          ${state.notes.length ? 'Prueba con otra búsqueda o con otro curso.' : 'Crea una nota para resumir un tema, guardar fórmulas o preparar un examen.'}</div>`}
    </section>`;
}

function editorPane(state, note) {
  if (!note) {
    return `<section class="card notes-editor"><div class="empty"><strong>Elige o crea una nota</strong>
      Tus apuntes se guardan solos mientras escribes.
      <div><button class="btn btn-primary" data-action="new-note">${icon('plus')}Nueva nota</button></div></div></section>`;
  }
  return `
    <section class="card notes-editor">
      <div class="note-bar">
        <select class="select" id="note-course" aria-label="Curso de la nota">
          <option value="">General</option>
          ${state.courses.map((c) => `<option value="${esc(c.id)}" ${note.courseId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
        <div class="seg" role="group" aria-label="Modo">
          <button class="seg-btn" data-action="note-mode" data-mode="edit" aria-pressed="${view.mode === 'edit'}">${icon('edit')}Editar</button>
          <button class="seg-btn" data-action="note-mode" data-mode="read" aria-pressed="${view.mode === 'read'}">${icon('eye')}Leer</button>
        </div>
        <span class="muted small note-saved" id="note-saved">Guardado ${esc(timeAgo(note.updatedAt))}</span>
        <button class="icon-btn danger" data-action="delete-note" aria-label="Eliminar nota" title="Eliminar nota">${icon('trash')}</button>
      </div>
      <input class="note-title" id="note-title" maxlength="120" value="${esc(note.title)}" placeholder="Sin título" aria-label="Título">
      ${view.mode === 'edit' ? `
        <textarea class="note-body" id="note-body" placeholder="Escribe aquí. Usa # para títulos, - para listas y - [ ] para pendientes." aria-label="Contenido">${esc(note.body)}</textarea>
        <p class="muted small">Formato: <code># Título</code> <code>- lista</code> <code>- [ ] pendiente</code> <code>**negrita**</code> <code>\`código\`</code></p>`
        : `<div class="note-read">${note.body.trim() ? renderMarkdown(note.body) : '<p class="muted">Esta nota está vacía.</p>'}</div>`}
    </section>`;
}

export function render(root, params = []) {
  const state = getState();
  if (params[0] === 'curso' && params[1]) {
    view.course = state.courses.some((c) => c.id === params[1]) ? params[1] : 'all';
  }
  const notes = visibleNotes(state);
  if (!notes.some((n) => n.id === view.noteId)) view.noteId = notes[0]?.id ?? null;
  const note = state.notes.find((n) => n.id === view.noteId) ?? null;

  root.innerHTML = `
    ${pageHead({ ico: 'note', title: 'Apuntes', sub: `${state.notes.length} ${state.notes.length === 1 ? 'nota' : 'notas'}`,
      actions: `<button class="btn btn-primary" data-action="new-note">${icon('plus')}Nueva nota</button>` })}
    <div class="notes-layout">
      ${listPane(state, notes)}
      ${editorPane(state, note)}
    </div>`;

  if (view.focusTitle) {
    view.focusTitle = false;
    const title = root.querySelector('#note-title');
    title?.focus();
    title?.select();
  }

  const redraw = (focusId) => {
    const fresh = document.createElement('div');
    fresh.className = 'view';
    root.replaceWith(fresh);
    render(fresh);
    if (focusId) {
      const el = fresh.querySelector(`#${focusId}`);
      if (el) { el.focus(); const len = el.value?.length ?? 0; el.setSelectionRange?.(len, len); }
    }
  };

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    switch (button.dataset.action) {
      case 'new-note': {
        const id = uid('not');
        view.noteId = id;
        view.mode = 'edit';
        view.query = '';
        view.focusTitle = true;
        update((s) => s.notes.push({
          id, title: '', body: '', updatedAt: Date.now(),
          courseId: view.course !== 'all' && view.course !== 'none' ? view.course : '',
        }));
        break;
      }
      case 'open-note': view.noteId = button.dataset.id; redraw(); break;
      case 'note-mode': view.mode = button.dataset.mode; redraw(); break;
      case 'delete-note': {
        if (!note) break;
        confirmDialog({ title: 'Eliminar nota', message: `Se eliminará "${note.title || 'Sin título'}".`, confirmLabel: 'Eliminar' }).then((ok) => {
          if (!ok) return;
          view.noteId = null;
          update((s) => { s.notes = s.notes.filter((n) => n.id !== note.id); });
          toast('Nota eliminada');
        });
        break;
      }
      default: break;
    }
  });

  // Guardado mientras escribes: sin redibujar para no perder el cursor
  root.addEventListener('input', (event) => {
    const el = event.target;
    if (el.id === 'note-search') {
      view.query = el.value;
      redraw('note-search');
      return;
    }
    if (!note || (el.id !== 'note-title' && el.id !== 'note-body')) return;
    const key = el.id === 'note-title' ? 'title' : 'body';
    update((s) => {
      const target = s.notes.find((n) => n.id === note.id);
      if (target) { target[key] = el.value; target.updatedAt = Date.now(); }
    }, { silent: true });
    const saved = root.querySelector('#note-saved');
    if (saved) saved.textContent = 'Guardado ahora';
    const item = root.querySelector(`.note-item[data-id="${CSS.escape(note.id)}"] .note-item-title`);
    if (item && key === 'title') item.textContent = el.value || 'Sin título';
  });

  root.addEventListener('change', (event) => {
    const el = event.target;
    if (el.id === 'note-filter') { view.course = el.value; redraw(); return; }
    if (el.id === 'note-course' && note) {
      update((s) => {
        const target = s.notes.find((n) => n.id === note.id);
        if (target) { target.courseId = el.value; target.updatedAt = Date.now(); }
      });
    }
  });
}
