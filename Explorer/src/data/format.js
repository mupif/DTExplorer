/**
 * Copied from EDMEditor (src/data/format.js, commit 45fbae8).
 *
 * Presentation of stored entities in the data inspection (no DOM; tested in Node).
 *
 * ``describeEntity`` turns an entity as returned by ``GET /api/EDM/{db}/{type}/{id}?max_level=1&meta=true`` into
 * rows: for every attribute of the schema its value as text, or its links (type and ID of each linked entity,
 * which the panel shows as clickable chips); attributes of the schema the entity does not store are marked
 * missing, stored keys the schema does not have are marked unknown.
 */
import {META} from '../model/Schema.js';

/** Longest text shown for a value (longer ones are cut, the full value is in the tooltip). */
export const MAX_TEXT = 160;

/**
 * @typedef {Object} EntityRow
 * @property {string} name - attribute
 * @property {'value'|'link'|'missing'|'unknown'} kind
 * @property {string} text - the value as text (for links: the linked type)
 * @property {string} full - the complete value (tooltip; for values the stored form, unrounded)
 * @property {{type: string, id: string}[]} links - linked entities (links only)
 */

/**
 * @param {string} text
 * @returns {string} the text cut to MAX_TEXT characters
 */
export function cut(text){
    return text.length > MAX_TEXT ? text.slice(0, MAX_TEXT - 1) + '…' : text;
}

/** Significant digits of float values (MuPIF DB stores dtype ``f`` as 32-bit floats: more digits are noise). */
export const FLOAT_DIGITS = 7;

/**
 * @param {*} v - a number or nested lists of numbers
 * @returns {*} the same, numbers rounded to FLOAT_DIGITS significant digits
 */
export function roundFloats(v){
    if(Array.isArray(v)) return v.map(roundFloats);
    return typeof v === 'number' && Number.isFinite(v) ? Number(v.toPrecision(FLOAT_DIGITS)) : v;
}

/**
 * A stored value as text: ``2.5 m``, ``[1, 2, 3] mm``, a string, ``(bytes: 120 characters, base64)``, JSON.
 *
 * @param {*} stored - the stored form (``{"value", "unit"}``, ``{"value"}``, ``{"value", "encoding"}``, any JSON)
 * @param {?import('../model/Schema.js').Attribute} attr - its attribute in the schema (null if unknown)
 * @returns {string}
 */
export function formatValue(stored, attr){
    if(stored === null || stored === undefined) return '—';
    if(attr?.dtype === 'object' || typeof stored !== 'object' || Array.isArray(stored) || !('value' in stored))
        return JSON.stringify(stored);
    if(attr?.dtype === 'bytes' || 'encoding' in stored)
        return `(bytes: ${String(stored.value).length} characters${stored.encoding ? `, ${stored.encoding}` : ''})`;
    const v = attr?.dtype === 'f' ? roundFloats(stored.value) : stored.value;
    const value = typeof v === 'string' ? v : JSON.stringify(v);
    return stored.unit ? `${value} ${stored.unit}` : value;
}

/**
 * @param {*} linked - a linked entity as returned with max_level=1 (``{meta: {id, type}, ...}``), or its ID
 * @param {string} type - the linked type of the schema
 * @returns {{type: string, id: string}}
 */
function linkTarget(linked, type){
    if(typeof linked === 'string') return {type, id: linked};
    return {type: linked?.meta?.type ?? type, id: linked?.meta?.id ?? '?'};
}

/**
 * The rows of a stored entity.
 *
 * @param {import('../model/Schema.js').Schema} schema
 * @param {string} type
 * @param {Object} entity - as returned by the API (max_level=1, meta=true)
 * @returns {EntityRow[]}
 */
export function describeEntity(schema, type, entity){
    const attrs = schema.types.get(type) ?? new Map();
    const rows = [];
    for(const [name, attr] of attrs){
        if(!(name in entity)){
            rows.push({name, kind: 'missing', text: '—', full: 'not stored', links: []});
            continue;
        }
        const stored = entity[name];
        if(attr.isLink()){
            const links = (Array.isArray(stored) ? stored : [stored]).map(l => linkTarget(l, attr.link));
            rows.push({name, kind: 'link', text: attr.isList() ? `${links.length} × ${attr.link}` : attr.link, full: links.map(l => l.id).join(', '), links});
        }else{
            const text = formatValue(stored, attr);
            rows.push({name, kind: 'value', text: cut(text), full: `stored: ${JSON.stringify(stored)}`, links: []});
        }
    }
    for(const [name, stored] of Object.entries(entity)){
        if(name === META || attrs.has(name)) continue;
        const full = formatValue(stored, null);
        rows.push({name, kind: 'unknown', text: cut(full), full, links: []});
    }
    return rows;
}

/**
 * @param {string} id - an entity ID
 * @returns {string} its short form (the last 8 characters) for lists
 */
export function shortId(id){
    return id.length > 10 ? `…${id.slice(-8)}` : id;
}

/**
 * URL of the EDM Visualizer showing an entity (served by MuPIF DB under ``/edm_visualizer/``, next to ``/api/``).
 *
 * @param {string} apiUrl - e.g. ``https://server/api/``
 * @param {string} db
 * @param {string} type
 * @param {string} id
 * @returns {string}
 */
export function visualizerUrl(apiUrl, db, type, id){
    const url = new URL('../edm_visualizer/', apiUrl);
    url.search = new URLSearchParams({db, type, id}).toString();
    return url.toString();
}

/**
 * Parse a MongoDB filter typed by the user.
 *
 * @param {string} text - JSON object; empty for all entities
 * @returns {Object}
 * @throws {Error} if it is not a JSON object
 */
export function parseFilter(text){
    if(text.trim() === '') return {};
    let filter;
    try{ filter = JSON.parse(text); }catch(err){ throw new Error(`The filter is not valid JSON: ${err.message}`); }
    if(filter === null || typeof filter !== 'object' || Array.isArray(filter)) throw new Error('The filter must be a JSON object, e.g. {"meta.execution": "…"}.');
    return filter;
}
