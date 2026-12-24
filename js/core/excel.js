// js/core/excel.js
// Lectura de archivos .xlsx directamente en el navegador, sin librerías ni internet.
//
// Un .xlsx es un .zip con archivos XML adentro. Aquí:
//   1. se lee el índice del zip y se descomprime cada XML con DecompressionStream (nativo del navegador),
//   2. se arma una tabla de celdas por hoja ({ valor, fórmula }),
//   3. se buscan los bloques de cada curso: nombre, evaluaciones, semana, peso, nota y créditos.

/* ------------------------------------ 1. Zip ------------------------------------ */

const SIG_END_OF_DIR = 0x06054b50;
const SIG_DIR_ENTRY = 0x02014b50;

function openZip(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // El "fin del directorio" está al final del archivo (puede llevar un comentario de hasta 64 KB)
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (view.getUint32(i, true) === SIG_END_OF_DIR) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('El archivo no es un Excel válido (.xlsx).');

  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries = new Map();

  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(offset, true) !== SIG_DIR_ENTRY) break;
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    entries.set(name, {
      method: view.getUint16(offset + 10, true),
      size: view.getUint32(offset + 20, true),
      localOffset: view.getUint32(offset + 42, true),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return { bytes, view, entries };
}

/** Devuelve el texto de un archivo del zip, o null si no existe. */
async function readZipText(zip, name) {
  const entry = zip.entries.get(name);
  if (!entry) return null;
  const local = entry.localOffset;
  const start = local + 30 + zip.view.getUint16(local + 26, true) + zip.view.getUint16(local + 28, true);
  const data = zip.bytes.subarray(start, start + entry.size);

  if (entry.method === 0) return new TextDecoder().decode(data); // sin comprimir
  if (entry.method !== 8) throw new Error('El Excel usa una compresión que no se puede leer.');
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Tu navegador no puede leer archivos Excel. Actualiza Chrome, Edge o Firefox.');
  }
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

/* --------------------------------- 2. Hojas y celdas --------------------------------- */

const parseXML = (text) => new DOMParser().parseFromString(text, 'application/xml');
const tags = (node, name) => [...node.getElementsByTagName(name)];

/** "G" -> 7, "AA" -> 27 */
export function columnNumber(letters) {
  return [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
}

/** 7 -> "G" */
export function columnLetters(number) {
  let n = number;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sharedStrings(xml) {
  if (!xml) return [];
  // Cada <si> puede tener texto simple o varios tramos con formato (<r><t>…</t></r>)
  return tags(parseXML(xml), 'si').map((si) => tags(si, 't').map((t) => t.textContent).join(''));
}

function readCells(xml, strings) {
  const rows = new Map();
  tags(parseXML(xml), 'c').forEach((c) => {
    const match = /^([A-Z]+)(\d+)$/.exec(c.getAttribute('r') ?? '');
    if (!match) return;
    const type = c.getAttribute('t');
    const raw = c.getElementsByTagName('v')[0]?.textContent ?? null;
    const formula = c.getElementsByTagName('f')[0]?.textContent || null;

    let value = null;
    if (type === 's') value = raw === null ? null : strings[Number(raw)] ?? null;
    else if (type === 'inlineStr') value = tags(c, 't').map((t) => t.textContent).join('');
    else if (type === 'str' || type === 'e') value = raw;
    else if (type === 'b') value = raw === '1';
    else if (raw !== null && raw !== '') value = Number(raw);

    if (value === null && !formula) return;
    const row = Number(match[2]);
    if (!rows.has(row)) rows.set(row, new Map());
    rows.get(row).set(columnNumber(match[1]), { value, formula });
  });
  return rows;
}

/**
 * Lee un File (.xlsx) y devuelve sus hojas:
 * [{ name, rows: Map<fila, Map<columna, { value, formula }>> }]
 */
export async function readWorkbook(file) {
  if (!/\.xlsx$/i.test(file.name)) {
    throw new Error('Elige un archivo .xlsx. Si es .xls o .csv, ábrelo en Excel y guárdalo como .xlsx.');
  }
  const zip = openZip(await file.arrayBuffer());
  const workbookXML = await readZipText(zip, 'xl/workbook.xml');
  if (!workbookXML) throw new Error('El archivo no es un Excel válido (.xlsx).');

  const strings = sharedStrings(await readZipText(zip, 'xl/sharedStrings.xml'));
  const relsXML = await readZipText(zip, 'xl/_rels/workbook.xml.rels');
  const targets = new Map(relsXML
    ? tags(parseXML(relsXML), 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')])
    : []);

  const sheets = [];
  const sheetNodes = tags(parseXML(workbookXML), 'sheet');
  for (let index = 0; index < sheetNodes.length; index += 1) {
    const node = sheetNodes[index];
    const target = targets.get(node.getAttribute('r:id')) ?? `worksheets/sheet${index + 1}.xml`;
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    const xml = await readZipText(zip, path);
    if (xml) sheets.push({ name: node.getAttribute('name') ?? `Hoja ${index + 1}`, rows: readCells(xml, strings) });
  }
  return sheets;
}

/* --------------------------------- 3. Bloques de cursos --------------------------------- */

const text = (cell) => (typeof cell?.value === 'string' ? cell.value.trim() : '');
const isNumber = (cell) => typeof cell?.value === 'number' && Number.isFinite(cell.value);
const HEADER_WORDS = new Set(['n', 'n°', 'nº', 'n.°', 'n.º', 'nro', 'semana', 'sem']);

/**
 * Créditos a partir de una fórmula de promedio general, por ejemplo
 * =(G7*4 + G14*4 + G21*3)/11  ->  { G7: 4, G14: 4, G21: 3 }
 */
function creditsFromFormulas(rows) {
  const credits = new Map();
  rows.forEach((cells) => cells.forEach(({ formula }) => {
    if (!formula) return;
    const found = [...formula.matchAll(/\b([A-Z]{1,3})(\d+)\s*\*\s*(\d+(?:\.\d+)?)/g)];
    if (found.length < 2) return; // una sola multiplicación no es un promedio de cursos
    found.forEach(([, col, row, value]) => credits.set(`${col}${row}`, Number(value)));
  }));
  return credits;
}

/**
 * Busca en una hoja los bloques con esta forma (como la hoja NOTAS):
 *
 *   N.° | Semana | NOMBRE DEL CURSO      | …    | NOTAS
 *   1   | 4      | Ejercicio individual  | 0.15 | 10
 *   …
 *                   PROMEDIO              =ROUND(…)
 *
 * Devuelve [{ name, credits, evals: [{ name, week, weight, grade }], warnings }]
 * con el peso en porcentaje (15) y la nota en null si todavía no hay.
 */
export function findCourseBlocks(sheet) {
  const credits = creditsFromFormulas(sheet.rows);
  const blocks = [];
  let current = null;

  [...sheet.rows.keys()].sort((a, b) => a - b).forEach((rowNumber) => {
    const cells = sheet.rows.get(rowNumber);
    const entries = [...cells.entries()].sort((a, b) => a[0] - b[0]);

    // ¿Fila de cabecera de un curso? Tiene una celda "NOTAS" y el nombre del curso a su izquierda.
    const gradeHeader = entries.find(([, cell]) => /^notas?$/i.test(text(cell)));
    if (gradeHeader) {
      const [gradeCol] = gradeHeader;
      const nameEntry = entries.find(([col, cell]) => col < gradeCol && text(cell) && !HEADER_WORDS.has(text(cell).toLowerCase()));
      if (nameEntry) {
        current = { name: text(nameEntry[1]), nameCol: nameEntry[0], gradeCol, avgRow: null, evals: [], warnings: [] };
        blocks.push(current);
        return;
      }
    }
    if (!current) return;

    // Fila "PROMEDIO": cierra el bloque y marca la celda que usa la fórmula de créditos
    if (entries.some(([col, cell]) => col < current.gradeCol && /^promedio/i.test(text(cell)))) {
      current.avgRow = rowNumber;
      current = null;
      return;
    }

    const name = text(cells.get(current.nameCol));
    if (!name) return;

    const weightEntry = entries.find(([col, cell]) => col > current.nameCol && col < current.gradeCol && isNumber(cell));
    if (!weightEntry) {
      current.warnings.push(`"${name}" no tiene peso y no se importará.`);
      return;
    }
    const weekEntry = entries.filter(([col, cell]) => col < current.nameCol && isNumber(cell)).pop();
    const gradeCell = cells.get(current.gradeCol);

    let grade = isNumber(gradeCell) ? gradeCell.value : null;
    if (grade !== null && (grade < 0 || grade > 20)) {
      current.warnings.push(`La nota ${grade} de "${name}" está fuera de 0 a 20 y quedará como pendiente.`);
      grade = null;
    }

    current.evals.push({
      name,
      week: weekEntry ? Math.round(weekEntry[1].value) : null,
      weight: weightEntry[1].value,
      grade,
    });
  });

  return blocks
    .filter((block) => block.evals.length)
    .map((block) => {
      // Pesos como fracción (0.15) o como porcentaje (15): se decide por bloque
      const raw = block.evals.reduce((total, e) => total + e.weight, 0);
      const factor = raw <= 1.5 ? 100 : 1;
      const evals = block.evals.map((e) => ({ ...e, weight: Math.round(e.weight * factor * 100) / 100 }));
      const weightSum = Math.round(evals.reduce((total, e) => total + e.weight, 0) * 100) / 100;
      const creditKey = block.avgRow ? `${columnLetters(block.gradeCol)}${block.avgRow}` : null;
      return {
        name: block.name,
        credits: creditKey && credits.has(creditKey) ? credits.get(creditKey) : null,
        evals,
        weightSum,
        warnings: block.warnings,
      };
    });
}

/** Busca la hoja de notas (la que se llame "notas" o, si no, la primera que tenga cursos). */
export function extractCourses(sheets) {
  const ordered = [...sheets].sort((a, b) => Number(/nota/i.test(b.name)) - Number(/nota/i.test(a.name)));
  for (const sheet of ordered) {
    const courses = findCourseBlocks(sheet);
    if (courses.length) return { sheetName: sheet.name, courses };
  }
  return { sheetName: null, courses: [] };
}
