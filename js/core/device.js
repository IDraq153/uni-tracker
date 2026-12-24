// js/core/device.js
// Dónde se está viendo la app: pantalla de celular y/o versión publicada en GitHub Pages.

/** Debe coincidir con los @media (max-width: 860px) de styles.css. */
export const mobileQuery = window.matchMedia('(max-width: 860px)');
export const isMobile = () => mobileQuery.matches;

/** Versión publicada (sin IA local ni datos del PC). La marca index.html antes de pintar. */
export const isPublished = () => document.documentElement.dataset.build === 'published';
