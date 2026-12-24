// js/core/offline.js
// Solo en la versión publicada: registra el service worker, pide conservar los datos y
// avisa cuando hay una versión nueva (nunca recarga sola).

import { icon } from './ui.js';

let accepted = false; // el usuario tocó "Actualizar"

function offerUpdate(worker) {
  if (document.querySelector('.update-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'update-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = `<span>Hay una versión nueva</span>
    <button type="button" class="btn btn-primary">Actualizar</button>
    <button type="button" class="icon-btn" aria-label="Ahora no">${icon('x')}</button>`;
  const [apply, later] = bar.querySelectorAll('button');
  apply.addEventListener('click', () => { accepted = true; worker.postMessage('skip-waiting'); });
  later.addEventListener('click', () => bar.remove());
  document.body.appendChild(bar);
}

export function startOffline() {
  navigator.storage?.persist?.().catch(() => {});
  if (!('serviceWorker' in navigator)) return;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (accepted) location.reload();
  });

  navigator.serviceWorker.register('sw.js').then((registration) => {
    // Con un service worker ya al mando, uno nuevo instalado es una actualización
    const check = (worker) => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(worker);
    };
    const watch = (worker) => {
      if (!worker) return;
      check(worker);
      worker.addEventListener('statechange', () => check(worker));
    };
    watch(registration.waiting);
    watch(registration.installing);
    registration.addEventListener('updatefound', () => watch(registration.installing));
    // La app instalada puede pasar días abierta: al volver se busca una versión nueva
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) registration.update().catch(() => {});
    });
  }).catch((error) => console.warn('Sin modo sin conexión:', error));
}
