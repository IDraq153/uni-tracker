# Uni Tracker

Organizador local de tus estudios: notas por curso, horario, calendario de evaluaciones,
apuntes, Pomodoro por curso, récord académico y orden de mérito.
HTML + CSS + ES Modules nativos, sin instalación ni base de datos: todo se guarda en `localStorage`
y funciona sin internet.

## Cómo levantarlo

Los ES Modules no cargan con doble clic (`file://`), así que hace falta un servidor local.
Desde esta carpeta:

```bash
python -m http.server 8080
```

y abre <http://localhost:8080>. Alternativa con Node: `npx serve -l 8080`.

## Secciones

| Sección | Para qué sirve |
| --- | --- |
| Inicio | Tu día, pendientes, tus promedios, Pomodoro y hábitos |
| Calendario | Mes completo con evaluaciones (en el color de cada curso) y tareas con fecha |
| Tareas | Pendientes por prioridad y hábitos de estudio con racha |
| Cursos | Evaluaciones por %, nota que necesitas, sílabos, cerrar ciclo y ciclos anteriores |
| Horario | Grilla semanal con cruces de horario |
| Apuntes | Notas por curso con búsqueda y formato simple (`#`, `-`, `- [ ]`, `**negrita**`) |
| Enfoque | Pomodoro eligiendo el curso y minutos de estudio por día y por curso |
| Rendimiento | PPA, PPP, historial por ciclo, orden de mérito (últimos 3 ciclos) y avance de carrera |
| Ajustes | Perfil, ciclo, Pomodoro, tema y respaldos (exportar / importar) |

## Importar datos

- **Cursos → Importar → Notas desde Excel**: un bloque por curso con la columna `NOTAS`,
  una fila por evaluación y al final una fila `PROMEDIO`. Antes de importar ves una vista previa.
- **Cursos → Importar → Sílabos**: `plan-6to-ciclo.json` con fechas, temas y guías de cada evaluación.
- **Rendimiento → Importar récord**: `record-academico.json` con tus ciclos (PPA, PPP y créditos).
- **Horario → Importar horario**: `horario-universidad.json` con tus bloques de clase.

## Estructura

```text
index.html               Layout base y barra lateral
css/styles.css           Tema estilo Notion (oscuro/claro) y componentes
js/app.js                Enrutador por hash, tema y contadores de la barra lateral
js/core/store.js         Estado centralizado reactivo + localStorage
js/core/backup.js        Exportar / importar .json y datos de ejemplo
js/core/utils.js         Fechas, formatos y validaciones
js/core/ui.js            Iconos, toasts, modales y sonido
js/core/visual.js        Encabezados, anillos, gráfico de líneas y barras (SVG/CSS, sin librerías)
js/core/pomodoro.js      Temporizador compartido por Inicio y Enfoque
js/core/excel.js         Lector de .xlsx sin librerías
js/modules/dashboard.js  Inicio
js/modules/calendar.js   Calendario
js/modules/courses.js    Cursos, simulador y cierre de ciclo
js/modules/schedule.js   Horario, tareas y hábitos
js/modules/notes.js      Apuntes
js/modules/focus.js      Enfoque
js/modules/record.js     Rendimiento y orden de mérito
js/modules/settings.js   Ajustes
```

`js/modules/gym.js` ya no se usa (la app es solo de estudios) y se puede borrar.


## Plan de vacaciones

Página **Plan** (`#/plan`): ciberseguridad y redes como prioridad, con chino, del 14 dic 2026 al 4 abr 2027. "Aplicar" llena el Horario y el Calendario; "Quitar plan" devuelve tu horario anterior. Los datos del plan están en `js/core/planData.js` (semana tipo, fases y fechas clave).

## Versión para iPhone (PWA)

La app del iPhone sale de estos mismos archivos. `publicar/` es la copia lista para GitHub Pages: no incluye tus JSON
personales, el plan de vacaciones, el gym ni la conexión con la IA local.

1. En GitHub (cuenta IDraq153) crea un repositorio público llamado `uni-tracker`, vacío.
2. En el repositorio: *uploading an existing file* y arrastra **el contenido** de `publicar/` (no la carpeta, ni el resto del proyecto). *Commit changes*.
3. *Settings → Pages → Deploy from a branch → main, / (root) → Save*. En unos minutos queda en <https://idraq153.github.io/uni-tracker/>.
4. En el iPhone abre esa dirección en Safari: *Compartir → Agregar a inicio*, y abre la app desde el ícono.
5. En la PC: *Ajustes → Exportar respaldo*. Pasa el `.json` al iPhone e impórtalo **desde la app instalada**.

Importar reemplaza todos los datos de ese aparato: pasa siempre el respaldo más reciente. No subas nunca el `.json` a GitHub.

Si cambias el código, ejecuta `node herramientas/publicar.mjs` (Node 20 o superior) y vuelve a subir el contenido de `publicar/`.
