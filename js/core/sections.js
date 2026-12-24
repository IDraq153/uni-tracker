// js/core/sections.js
// Solo celular: reparte una pantalla larga en pestañas. Cada bloque dice a cuál pertenece con data-sec="Nombre".

const chosen = new Map(); // pestaña elegida en cada pantalla (se recuerda al redibujar)

export function sectionize(root, key, scroller) {
  const blocks = [...root.querySelectorAll('[data-sec]')];
  const names = [...new Set(blocks.map((b) => b.dataset.sec))];
  if (names.length < 2) return;

  const bar = document.createElement('div');
  bar.className = 'sec-tabs';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Secciones de esta pantalla');
  const buttons = names.map((name) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    bar.appendChild(button);
    return button;
  });

  const show = (current) => {
    chosen.set(key, current);
    blocks.forEach((b) => b.classList.toggle('sec-off', b.dataset.sec !== current));
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === current)));
  };
  bar.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    event.stopPropagation();
    show(button.textContent);
    if (scroller) scroller.scrollTop = 0;
  });

  const head = root.querySelector('.page-head');
  if (head) head.after(bar); else root.prepend(bar);
  show(names.includes(chosen.get(key)) ? chosen.get(key) : names[0]);
}
