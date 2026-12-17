/**
 * A read-only, collapsible tree of a JSON value with search (the Data tab of the inspector; replaces the JSONEditor
 * of the former DynamicVisualizer, which came from a CDN and did not follow the theme).
 *
 * - Objects and arrays are ``<details>`` elements (the first two levels open), with their size in the summary.
 * - Strings which are IDs of nodes in the graph are links (``isLink``/``onLink``): clicking one selects and centres
 *   the node.
 * - The search field marks the keys and values containing the text (case ignored), opens their ancestors and
 *   counts them; Enter goes to the next match.
 *
 * ``searchJson`` and ``scalarText`` have no DOM dependency (tested in Node); ``JsonTree`` uses ``document``.
 */
import {h} from './Dialogs.js';

/** Levels of the tree open when it is shown. */
export const OPEN_LEVELS = 2;

/**
 * @param {*} v - a JSON scalar (string, number, boolean, null)
 * @returns {string} as shown: strings quoted, the rest as JSON
 */
export function scalarText(v){
    return typeof v === 'string' ? JSON.stringify(v) : String(v);
}

/**
 * Paths of the keys and values containing a text.
 *
 * @param {*} value - JSON value
 * @param {string} query - text to look for (case ignored); empty: no match
 * @returns {{path: (string|number)[], on: 'key'|'value'}[]} matches in document order; ``on: 'key'`` when the key
 *     (the last element of the path) matches, ``'value'`` when the scalar value does (both may be reported)
 */
export function searchJson(value, query){
    const q = query.trim().toLowerCase();
    const out = [];
    if(!q) return out;
    const walk = (v, path) => {
        if(path.length && typeof path[path.length - 1] === 'string' && path[path.length - 1].toLowerCase().includes(q))
            out.push({path, on: 'key'});
        if(v !== null && typeof v === 'object'){
            for(const [k, child] of Array.isArray(v) ? v.entries() : Object.entries(v)) walk(child, [...path, k]);
        }else if(String(v).toLowerCase().includes(q)){
            out.push({path, on: 'value'});
        }
    };
    walk(value, []);
    return out;
}

export class JsonTree{
    /**
     * @param {HTMLElement} el - container (emptied)
     * @param {Object} [options]
     * @param {function(string): boolean} [options.isLink] - whether a string is the ID of a node in the graph
     * @param {function(string): void} [options.onLink] - called with a clicked ID
     */
    constructor(el, {isLink = () => false, onLink = () => {}} = {}){
        this.el = el;
        this.isLink = isLink;
        this.onLink = onLink;
        this.value = undefined;
        /** Elements of the marked matches. @type {HTMLElement[]} */
        this.matches = [];
        this.current = -1;
        this.search = h('input', {type: 'search', className: 'json-search', placeholder: 'Search keys and values',
            spellcheck: false});
        this.count = h('span', {className: 'json-count'});
        this.tree = h('div', {className: 'json-tree'});
        this.search.addEventListener('input', () => this.find(this.search.value));
        this.search.addEventListener('keydown', evt => {
            if(evt.key === 'Enter'){
                evt.preventDefault();
                this.next(evt.shiftKey ? -1 : 1);
            }
        });
        el.replaceChildren(h('div', {className: 'json-bar'}, this.search, this.count), this.tree);
    }

    /**
     * Show a value (the search text is kept and applied).
     *
     * @param {*} value
     */
    show(value){
        this.value = value;
        this.tree.replaceChildren(this.node(null, value, 0, []));
        this.find(this.search.value);
    }

    /**
     * Element of a key/value pair (or of the root, *key* null).
     *
     * @param {?(string|number)} key
     * @param {*} value
     * @param {number} level
     * @param {(string|number)[]} path
     * @returns {HTMLElement}
     */
    node(key, value, level, path){
        const keyEl = key === null ? null : h('span', {className: 'json-key', textContent: Array.isArray(value) || typeof key === 'number' ? String(key) : key});
        const pathText = JSON.stringify(path);
        if(value !== null && typeof value === 'object'){
            const entries = Array.isArray(value) ? [...value.entries()] : Object.entries(value);
            const size = Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`;
            const details = h('details', {className: 'json-node', open: level < OPEN_LEVELS},
                h('summary', {}, ...(keyEl ? [keyEl, ' '] : []), h('span', {className: 'json-size', textContent: size})));
            details.dataset.path = pathText;
            for(const [k, child] of entries) details.append(this.node(k, child, level + 1, [...path, k]));
            return details;
        }
        const valueEl = typeof value === 'string' && this.isLink(value)
            ? h('a', {href: '#', className: 'json-value json-link', textContent: scalarText(value), title: 'Show in the graph',
                onclick: evt => { evt.preventDefault(); this.onLink(value); }})
            : h('span', {className: `json-value json-${value === null ? 'null' : typeof value}`, textContent: scalarText(value)});
        const row = h('div', {className: 'json-leaf'}, ...(keyEl ? [keyEl, ': '] : []), valueEl);
        row.dataset.path = pathText;
        return row;
    }

    /**
     * Mark the matches of a text, open their ancestors and show the first one.
     *
     * @param {string} query
     */
    find(query){
        for(const m of this.tree.querySelectorAll('.json-match')) m.classList.remove('json-match', 'json-current');
        this.matches = [];
        this.current = -1;
        const found = this.value === undefined ? [] : searchJson(this.value, query);
        const byPath = new Map([...this.tree.querySelectorAll('[data-path]')].map(e => [e.dataset.path, e]));
        for(const {path, on} of found){
            const holder = byPath.get(JSON.stringify(path));
            if(!holder) continue;
            const target = on === 'key'
                ? (holder.tagName === 'DETAILS' ? holder.querySelector(':scope > summary > .json-key') : holder.querySelector(':scope > .json-key'))
                : holder.querySelector(':scope > .json-value');
            if(!target || this.matches.includes(target)) continue;
            target.classList.add('json-match');
            this.matches.push(target);
            for(let e = holder.parentElement?.closest('details'); e; e = e.parentElement?.closest('details')) e.open = true;
            if(holder.tagName === 'DETAILS' && on === 'key') holder.open = true;
        }
        this.count.textContent = query.trim() ? `${this.matches.length} found` : '';
        if(this.matches.length) this.next(1);
    }

    /**
     * Go to the next (or previous) match.
     *
     * @param {number} step - 1 or -1
     */
    next(step){
        if(!this.matches.length) return;
        this.matches[this.current]?.classList.remove('json-current');
        this.current = (this.current + step + this.matches.length) % this.matches.length;
        const m = this.matches[this.current];
        m.classList.add('json-current');
        m.scrollIntoView?.({block: 'nearest'});
        this.count.textContent = `${this.current + 1} of ${this.matches.length}`;
    }
}
