// js/core/visual.js
// Piezas visuales reutilizables (SVG/CSS puro, sin librerías):
// encabezado de página, anillos, franja del día, barra de evaluaciones e historial por ciclo.

import { esc } from './utils.js';
import { icon } from './ui.js';

/** Encabezado de página igual en todas las secciones: ícono, título, subtítulo opcional y acciones. */
export function pageHead({ ico, badge = '', title, sub = '', actions = '', crumbs = '', iconStyle = '' }) {
  const mark = badge ? esc(badge) : ico ? (ico.startsWith('<') ? ico : icon(ico)) : '';
  return `
    <header class="page-head">
      <div class="page-title">
        ${crumbs ? `<nav class="crumbs" aria-label="Ruta">${crumbs}</nav>` : ''}
        <h1>${mark ? `<span class="page-icon ${badge ? 'is-badge' : ''}" style="${iconStyle}">${mark}</span>` : ''}<span>${esc(title)}</span></h1>
        ${sub ? `<p class="page-sub">${sub}</p>` : ''}
      </div>
      ${actions ? `<div class="head-actions">${actions}</div>` : ''}
    </header>`;
}

/**
 * Anillo de progreso. `value` sobre `max` llena el anillo; en el centro va el número.
 * color: cualquier color CSS sólido (por ejemplo var(--h-blue)).
 */
export function ring({ value, max = 20, color = 'var(--accent)', size = 110, stroke = 9, text, label, sub } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Number.isFinite(value) ? Math.max(0, Math.min(1, value / max)) : 0;
  const shown = text ?? (Number.isFinite(value) ? value.toFixed(2) : '—');
  return `
    <div class="ring" style="--ring-size:${size}px">
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
        <circle class="ring-bg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
        <circle class="ring-arc" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"
          stroke-dasharray="${(c * pct).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
      </svg>
      <div class="ring-center"><b class="num">${esc(shown)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>
      ${label ? `<p class="ring-label">${label}</p>` : ''}
    </div>`;
}

/** Franja horizontal del día (de `from` a `to` horas) con los bloques y una línea de "ahora". */
export function dayStrip(blocks, { from = 7, to = 22, nowMinutes = null, colorFor = () => '' } = {}) {
  const span = (to - from) * 60;
  const pos = (m) => Math.max(0, Math.min(100, ((m - from * 60) / span) * 100));
  const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  const hours = [];
  for (let h = from; h <= to; h += 3) hours.push(h);
  return `
    <div class="strip" role="img" aria-label="Tu día de ${from}:00 a ${to}:00">
      <div class="strip-track">
        ${blocks.map((b) => {
          const s = toMin(b.start); const e = toMin(b.end);
          return `<span class="strip-block type-${esc(b.type)}" style="${colorFor(b)}left:${pos(s)}%;width:${pos(e) - pos(s)}%" title="${esc(b.title)} ${b.start} a ${b.end}">
            <b>${esc(b.title)}</b></span>`;
        }).join('')}
        ${nowMinutes !== null && nowMinutes >= from * 60 && nowMinutes <= to * 60 ? `<span class="strip-now" style="left:${pos(nowMinutes)}%"></span>` : ''}
      </div>
      <div class="strip-hours">${hours.map((h) => `<span style="left:${pos(h * 60)}%">${h}:00</span>`).join('')}</div>
    </div>`;
}

/**
 * Barra de evaluaciones: cada tramo mide lo que pesa. Las calificadas se pintan
 * con el color del curso; las pendientes quedan vacías con borde punteado.
 */
export function evalBar(evals, color = 'var(--accent)', { labels = false } = {}) {
  const total = evals.reduce((a, e) => a + (Number(e.weight) || 0), 0) || 100;
  return `
    <div class="evalbar ${labels ? 'with-labels' : ''}" style="--seg:${color}" role="img" aria-label="Evaluaciones por peso">
      ${evals.map((e) => {
        const graded = e.status === 'calificada' && Number.isFinite(e.grade);
        return `<span class="evalbar-seg ${graded ? 'done' : 'todo'}" style="flex:${Number(e.weight) || 0}"
          title="${esc(e.name)}: ${e.weight}%${graded ? `, nota ${e.grade}` : ', pendiente'}">
          ${labels ? `<i>${graded ? esc(e.grade) : '–'}</i><small>${esc(e.weight)}%</small>` : ''}</span>`;
      }).join('')}
      ${total < 100 ? `<span class="evalbar-seg missing" style="flex:${100 - total}"></span>` : ''}
    </div>`;
}

/**
 * Gráfico de líneas (SVG) con varias series en la misma escala.
 * - Cuadrícula suave con los valores a la izquierda.
 * - Cada serie tiene su nombre al final de la línea y en la leyenda.
 * - Al pasar el mouse por un punto aparece una ventanita con los valores.
 * series: [{ name, color, values: [número | null] }]
 */
export function lineChart({ labels, series, height = 240, decimals = 2, ariaLabel = 'Gráfico' }) {
  const values = series.flatMap((s) => s.values).filter(Number.isFinite);
  if (!values.length || !labels.length) return '';
  const W = 720;
  const H = height;
  const padL = 38; const padR = 92; const padT = 16; const padB = 30;
  let min = Math.max(0, Math.floor(Math.min(...values) - 0.4));
  let max = Math.min(20, Math.ceil(Math.max(...values) + 0.4));
  if (max - min < 2) min = Math.max(0, max - 2);
  const n = labels.length;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const x = (i) => padL + (n === 1 ? innerW / 2 : (i * innerW) / (n - 1));
  const y = (v) => padT + (1 - (v - min) / (max - min)) * innerH;
  const step = max - min <= 3 ? 0.5 : 1;
  const ticks = [];
  for (let t = min; t <= max + 1e-9; t += step) ticks.push(Math.round(t * 10) / 10);

  // Etiquetas al final de cada línea, separadas si quedan muy juntas
  const ends = series.map((s) => {
    const lastIndex = s.values.map((v, i) => (Number.isFinite(v) ? i : -1)).filter((i) => i >= 0).pop();
    return { s, i: lastIndex, ly: lastIndex === undefined ? null : y(s.values[lastIndex]) };
  }).filter((e) => e.ly !== null).sort((a, b) => a.ly - b.ly);
  for (let k = 1; k < ends.length; k += 1) {
    if (ends[k].ly - ends[k - 1].ly < 16) ends[k].ly = ends[k - 1].ly + 16;
  }

  const band = n === 1 ? innerW : innerW / (n - 1);
  const fmt = (v) => (Number.isFinite(v) ? v.toFixed(decimals) : '—');

  return `
    <div class="lc">
      <div class="lc-plot">
        <svg class="lc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">
          ${ticks.map((t) => `
            <line class="lc-grid" x1="${padL}" x2="${W - padR}" y1="${y(t)}" y2="${y(t)}"/>
            <text class="lc-tick" x="${padL - 8}" y="${y(t) + 4}" text-anchor="end">${t % 1 ? t.toFixed(1) : t}</text>`).join('')}
          ${labels.map((label, i) => `<text class="lc-x" x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(label)}</text>`).join('')}
          ${series.map((s) => {
            const pts = s.values.map((v, i) => (Number.isFinite(v) ? `${x(i)},${y(v)}` : null)).filter(Boolean).join(' ');
            return `<polyline class="lc-line" points="${pts}" stroke="${s.color}"/>`;
          }).join('')}
          ${series.map((s) => s.values.map((v, i) => (Number.isFinite(v)
            ? `<circle class="lc-dot" cx="${x(i)}" cy="${y(v)}" r="4.5" fill="${s.color}"/>` : '')).join('')).join('')}
          ${ends.map((e) => `
            <line x1="${x(e.i) + 9}" x2="${x(e.i) + 19}" y1="${e.ly}" y2="${e.ly}" stroke="${e.s.color}" stroke-width="2.5" stroke-linecap="round"/>
            <text class="lc-end" x="${x(e.i) + 24}" y="${e.ly + 4}">${esc(e.s.name)}</text>`).join('')}
        </svg>
        <div class="lc-hover">
          ${labels.map((label, i) => `
            <div class="lc-col ${i === 0 ? 'is-first' : ''} ${i === n - 1 ? 'is-last' : ''}"
              style="left:${((x(i) - band / 2) / W) * 100}%;width:${(band / W) * 100}%;--top:${(padT / H) * 100}%;--bottom:${(padB / H) * 100}%">
              <span class="lc-cross"></span>
              <div class="lc-tip">
                <b>${esc(label)}</b>
                ${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)} <b class="num">${fmt(s.values[i])}</b></span>`).join('')}
              </div>
            </div>`).join('')}
        </div>
      </div>
      <div class="lc-legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.long ?? s.name)}</span>`).join('')}</div>
    </div>`;
}

/** Barras verticales simples (por ejemplo, minutos por día). items: [{ label, value, hint, highlight }] */
export function vBars(items, { color = 'var(--accent)', height = 140, format = (v) => String(v) } = {}) {
  const max = Math.max(1, ...items.map((it) => it.value));
  return `
    <div class="vbars" style="--vb-h:${height}px">
      ${items.map((it) => `
        <div class="vb-col ${it.highlight ? 'is-on' : ''}" title="${esc(it.hint ?? `${it.label}: ${format(it.value)}`)}">
          <span class="vb-val num">${it.value ? format(it.value) : ''}</span>
          <div class="vb-track"><div class="vb-bar" style="height:${it.value ? Math.max(4, (it.value / max) * 100) : 0}%;background:${it.highlight ? color : `color-mix(in srgb, ${color} 45%, var(--surface-2))`}"></div></div>
          <span class="vb-label">${esc(it.label)}</span>
        </div>`).join('')}
    </div>`;
}

/** Barras horizontales con etiqueta y valor (por ejemplo, minutos por curso). items: [{ label, value, color }] */
export function hBars(items, { format = (v) => String(v) } = {}) {
  const max = Math.max(1, ...items.map((it) => it.value));
  return `
    <div class="hbars">
      ${items.map((it) => `
        <div class="hb-row">
          <span class="hb-label">${esc(it.label)}</span>
          <span class="hb-track"><span style="width:${(it.value / max) * 100}%;background:${it.color ?? 'var(--accent)'}"></span></span>
          <b class="num hb-val">${format(it.value)}</b>
        </div>`).join('')}
    </div>`;
}
