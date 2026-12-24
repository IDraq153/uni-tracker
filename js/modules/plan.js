// Versión publicada: sin plan personal. No toca los bloques ni el estado importados.
export function refreshPlan() { return false; }
export function planSessionsOn() { return []; }
export function dayDetailHTML() { return ''; }
export function togglePlanSession() {}
export function togglePlanSkip() {}
export function render(root) {
  root.innerHTML = '<div class="empty"><strong>No disponible en esta versión</strong><a class="btn" href="#/hoy">Ir a Inicio</a></div>';
}
