// Versión publicada: sin plan personal. Las fechas y colores solo sirven para mostrar bloques importados.
export const PLAN_START = '2026-12-14';
export const PLAN_END = '2027-04-04';
export const MILESTONES = [];
const COLORS = {"frances":"orange","aws":"red","ciber":"green","redes":"aqua","repaso":"violet","plan":"yellow"};
export const areaColor = (area) => `var(--h-${COLORS[area] ?? 'blue'})`;
const toMinutes = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const blockMinutes = (start, end) => toMinutes(end) - toMinutes(start);
