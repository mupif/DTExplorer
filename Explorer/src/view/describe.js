/**
 * What a node of the explored graph shows on the canvas, and the size of its box (after EDMEditor,
 * ``src/view/describe.js``, which describes entity *types*; here the nodes are stored entities and executions).
 *
 * - A **loaded entity** is a box with a header (``Type`` and the short ID) and one row per attribute it holds:
 *   ``name: value`` for a value (``format.js``, cut to ``BOX.VALUE_CHARS``), ``name → Type`` for a link and
 *   ``name[n] → Type`` for a list of *n* links. Links leave the box from a port at the right end of their row. The
 *   rows follow the order of the schema; attributes the schema does not know come last. Link attributes are not
 *   known for an entity read at the depth limit of a request (see ``GraphModel``): they have no row until it is
 *   expanded. A box with many values can be folded: it then shows its links and one summary row for its values.
 * - A **stub** (an entity known only by its ID) is a header without rows.
 * - An **execution** is a hexagon with two lines: ``⚙ Workflow vN`` and the status (``⚙ Execution`` and the short
 *   ID while nothing is known of it; a stub read for a list already shows its workflow and status).
 * - A **group** of the executions using an entity is a double-outlined hexagon: ``⚙ N executions`` /
 *   ``use this entity`` and how many of them are in the graph.
 *
 * The module has no DOM dependency: text widths come from a measuring function given by the caller (the canvas
 * measures with the browser's text metrics, the tests with an estimate).
 */
import {formatValue, shortId} from '../data/format.js';

/** Geometry of the boxes (canvas units). */
export const BOX = {
    HEADER_H: 26,    // height of the header
    ROW_H: 18,       // height of one attribute row
    PAD: 10,         // horizontal padding of texts
    BOTTOM: 6,       // space below the last row
    MIN_W: 150,      // minimal width of an entity box
    GRID: 10,        // sizes are rounded up to multiples of the grid
    FONT: 11,        // font size of the rows
    TITLE_FONT: 12,  // font size of the type name (bold)
    ID_FONT: 10,     // font size of the short ID in the header
    TITLE_GAP: 6,    // space between the type name and the ID
    PORT_R: 5,       // radius of the link ports
    TOGGLE_W: 14,    // room of the fold toggle (▾/▸) left of the type name
    BUTTON_W: 26,    // room of the expand button (+/−) at the right of the header
    VALUE_CHARS: 48, // longest value text in a row (longer ones are cut; the inspector shows all)
};

/** Geometry of the execution hexagon. */
export const HEX = {MIN_W: 150, H: 54, PAD: 26, FONT: 11, TITLE_FONT: 12};

/** Entities with more value rows than this are shown folded until the user unfolds them. */
export const AUTO_FOLD_VALUES = 12;

/**
 * @typedef {Object} Row
 * @property {?string} name - attribute name (null for the summary row of a folded box)
 * @property {string} text - the row as shown
 * @property {string} full - the whole value, or the linked IDs (tooltip)
 * @property {?string} link - linked type for a link row, null for a value
 * @property {boolean} [summary] - the summary row of a folded box
 * @property {string[]} [hidden] - the value attributes the summary row stands for
 */

/**
 * @typedef {Object} NodeDescription
 * @property {string} title - header: type name, or the first line of an execution
 * @property {string} subtitle - header: short ID, or the status of an execution
 * @property {Row[]} rows
 * @property {number} values - number of value rows (folded or not)
 */

/**
 * @param {string} text
 * @param {number} max
 * @returns {string} the text cut to *max* characters
 */
function cutTo(text, max){
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

/**
 * The rows of a loaded entity.
 *
 * @param {import('../graph/GraphModel.js').EntityNode} node
 * @param {?import('../model/Schema.js').Schema} schema - schema of its database (null if not known)
 * @returns {Row[]}
 */
function entityRows(node, schema){
    const attrs = schema?.types?.get(node.type) ?? new Map();
    const data = node.data ?? {};
    const names = [...[...attrs.keys()].filter(n => n in data), ...Object.keys(data).filter(n => !attrs.has(n))];
    return names.map(name => {
        const attr = attrs.get(name) ?? null;
        const value = data[name];
        const isLink = attr ? attr.link != null : false;
        if(isLink && value !== null && value !== undefined){
            const n = Array.isArray(value) ? `[${value.length}]` : '';
            return {name, text: `${name}${n} → ${attr.link}`, full: [value].flat().join(', '), link: attr.link};
        }
        const full = formatValue(value, attr);
        return {name, text: `${name}: ${cutTo(full, BOX.VALUE_CHARS)}`, full, link: null};
    });
}

/**
 * What a node shows.
 *
 * @param {import('../graph/GraphModel.js').EntityNode|import('../graph/GraphModel.js').ExecutionNode} node
 * @param {?import('../model/Schema.js').Schema} schema - schema of the entity's database
 * @param {{folded?: boolean, shown?: number}} [options] - *folded*: show the links and one summary row for the
 *     values; *shown*: for a group, how many of its executions are in the graph
 * @returns {NodeDescription}
 */
export function describeNode(node, schema, {folded = false, shown = 0} = {}){
    if(node.kind === 'group')
        return {title: `⚙ ${node.total} executions`, subtitle: `use this entity${shown ? ` (${shown} in graph)` : ''}`, rows: [], values: 0};
    if(node.kind === 'execution'){
        const r = node.record ?? node.preview;
        return r
            ? {title: `⚙ ${r.WorkflowID ?? '?'} v${r.WorkflowVersion ?? '?'}`, subtitle: r.Status ?? '', rows: [], values: 0}
            : {title: '⚙ Execution', subtitle: shortId(node.id), rows: [], values: 0};
    }
    const head = {title: node.type, subtitle: shortId(node.id)};
    if(node.state !== 'loaded') return {...head, rows: [], values: 0};
    const rows = entityRows(node, schema);
    const hidden = rows.filter(r => r.link === null).map(r => r.name);
    if(!folded || hidden.length === 0) return {...head, rows, values: hidden.length};
    const kept = rows.filter(r => r.link !== null);
    kept.push({name: null, text: `… ${hidden.length} value${hidden.length > 1 ? 's' : ''}`, full: hidden.join(', '),
        link: null, summary: true, hidden});
    return {...head, rows: kept, values: hidden.length};
}

/**
 * @param {number} v
 * @returns {number} v rounded up to a multiple of the grid
 */
function roundUp(v){
    return Math.ceil(v / BOX.GRID) * BOX.GRID;
}

/**
 * Size of the box of a node.
 *
 * @param {import('../graph/GraphModel.js').EntityNode|import('../graph/GraphModel.js').ExecutionNode} node
 * @param {NodeDescription} desc
 * @param {function(string, number, boolean): number} measure - measure(text, fontSize, bold) → width
 * @returns {{w: number, h: number}}
 */
export function measureNode(node, desc, measure){
    if(node.kind === 'execution' || node.kind === 'group'){
        const textW = Math.max(measure(desc.title, HEX.TITLE_FONT, true), measure(desc.subtitle, HEX.FONT, false));
        return {w: roundUp(Math.max(HEX.MIN_W, textW + 2 * HEX.PAD)), h: HEX.H};
    }
    const headerW = BOX.TOGGLE_W + measure(desc.title, BOX.TITLE_FONT, true) + BOX.TITLE_GAP
        + measure(desc.subtitle, BOX.ID_FONT, false) + BOX.BUTTON_W;
    const textW = Math.max(headerW, ...desc.rows.map(r => measure(r.text, BOX.FONT, false) + BOX.PORT_R));
    return {
        w: roundUp(Math.max(BOX.MIN_W, textW + 2 * BOX.PAD)),
        h: desc.rows.length ? roundUp(BOX.HEADER_H + desc.rows.length * BOX.ROW_H + BOX.BOTTOM) : BOX.HEADER_H,
    };
}

/**
 * @param {number} index - row index
 * @returns {number} vertical center of the row, relative to the top of the box
 */
export function rowCenter(index){
    return BOX.HEADER_H + (index + 0.5) * BOX.ROW_H;
}

/**
 * Text width estimate for environments without text metrics (tests): average character widths of a sans-serif
 * font.
 *
 * @param {string} text
 * @param {number} size - font size
 * @param {boolean} bold
 * @returns {number}
 */
export function estimateTextWidth(text, size, bold){
    return text.length * size * (bold ? 0.62 : 0.56);
}
