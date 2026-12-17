/**
 * The inspector in the sidebar: what the selected node or edge is (the *Metadata* tab, after the former
 * DynamicVisualizer) and its stored data (the *Data* tab, a ``JsonTree``).
 *
 * - The header shows the type (or *Execution*, or the relation of an edge), the full ID and a *Copy* button.
 * - **Entity**: type, database, ID, state (loaded, expanded, stub — with the action loading or expanding it),
 *   parent, upstream, the execution which produced it (its workflow and status once loaded, else *Load execution
 *   details*), *Used by* (*➡ Find executions*, or their number with links to them and to their list), the other
 *   keys of ``meta``.
 * - **Execution**: workflow and version, status badge, who requested it, the dates, duration and attempts, its
 *   ``EDMMapping`` roots (inputs and outputs) and the tables of its inputs and outputs (an ``EDMPath`` of an entity
 *   in the graph is a link).
 * - **Edge**: the relation, its label and both ends.
 * - **Group** of the executions using an entity: the executions page by page (only the records of the page shown
 *   are read), with workflow, status and creation date; *+ Add* adds one to the graph, *+ Add this page* all of
 *   the page; those in the graph are links. A page arriving after another element was selected is dropped.
 *
 * IDs of nodes in the graph are links: clicking one selects and centres the node (``onFocus``). The actions call
 * ``onActivate`` (load, expand) of the application.
 *
 * ``parseServerDate``, ``formatDate`` and ``formatDuration`` have no DOM dependency (tested in Node).
 */
import {h} from './Dialogs.js';
import {JsonTree} from './JsonTree.js';
import {executionRoots, executionKey} from '../graph/GraphModel.js';
import {shortId} from '../data/format.js';
import {showStatus} from './status.js';

/**
 * @param {*} value - a date of the API: an ISO string with microseconds, e.g. ``2026-09-24T14:22:12.594780``
 * @returns {?number} milliseconds since the epoch, null if not a date
 */
export function parseServerDate(value){
    const time = value ? Date.parse(String(value).replace(/(\.\d{3})\d+/, '$1')) : NaN;
    return Number.isFinite(time) ? time : null;
}

/**
 * @param {*} value - a date of the API
 * @returns {string} ``2026-09-24 14:22:12``; empty if none
 */
export function formatDate(value){
    return value ? String(value).replace('T', ' ').replace(/\.\d+/, '').replace(/(Z|[+-]\d\d:\d\d)$/, '') : '';
}

/**
 * @param {number} ms
 * @returns {string} e.g. ``1 h 2 min 5 s``, ``3 min 0 s``, ``12 s``
 */
export function formatDuration(ms){
    const total = Math.round(ms / 1000);
    const hours = Math.floor(total / 3600), min = Math.floor(total % 3600 / 60), s = total % 60;
    return [hours ? `${hours} h` : '', hours || min ? `${min} min` : '', `${s} s`].filter(Boolean).join(' ');
}

/** Text shown for a missing value. */
const NONE = '—';

/** Names of the edge kinds. */
const RELATIONS = {link: 'Link', derived: 'Derived from', parent: 'Belongs to', input: 'Execution input', output: 'Execution output',
    uses: 'Used by executions'};

export class Inspector{
    /**
     * @param {import('../graph/GraphModel.js').GraphModel} model
     * @param {{head: HTMLElement, meta: HTMLElement, data: HTMLElement}} els - header, Metadata and Data panes
     * @param {Object} hooks
     * @param {function(string): void} hooks.onFocus - select and centre a node (key)
     * @param {function(string): void} hooks.onActivate - load or expand a node (key)
     * @param {function(string): void} [hooks.onFindConsumers] - find the executions using an entity (key)
     * @param {function(string, number): Promise<{ids: string[], total: number, records: Map<string, Object>}>} [hooks.loadConsumerPage]
     *     - a page of the executions of a group (key, page from 1)
     * @param {function(string, string[]): void} [hooks.onAddConsumers] - add executions of a group (key, IDs) to the graph
     * @param {function(Object): boolean} [hooks.canFindConsumers] - whether the executions using a node can be found
     * @param {number} [hooks.pageSize] - executions per page of a group
     */
    constructor(model, els, {onFocus, onActivate, onFindConsumers = () => {}, loadConsumerPage = null, onAddConsumers = () => {},
        canFindConsumers = () => false, pageSize = 20}){
        this.model = model;
        this.els = els;
        this.onFocus = onFocus;
        this.onActivate = onActivate;
        this.onFindConsumers = onFindConsumers;
        this.loadConsumerPage = loadConsumerPage;
        this.onAddConsumers = onAddConsumers;
        this.canFindConsumers = canFindConsumers;
        this.pageSize = pageSize;
        /** Page of the list shown for each group. @type {Map<string, number>} */
        this.groupPages = new Map();
        /** Increased by every selection: a page of a list arriving later is dropped. */
        this.groupToken = 0;
        this.dataBox = h('div', {className: 'insp-data'});
        this.dataHint = h('p', {className: 'insp-hint'});
        els.data.replaceChildren(h('div', {className: 'insp-section'}, this.dataHint, this.dataBox));
        this.tree = new JsonTree(this.dataBox, {
            isLink: id => this.model.findById(id) !== undefined,
            onLink: id => { const n = this.model.findById(id); if(n) this.onFocus(n.key); },
        });
        /** @type {import('./GraphView.js').Selection} */
        this.selection = null;
        /** Key of the node whose data the tree shows (kept with its search and folding while it does not change). */
        this.treeOf = null;
        this.treeRev = -1;
        this.show(null);
    }

    /**
     * Show a selection (also called again after the graph changed).
     *
     * @param {import('./GraphView.js').Selection} sel
     */
    show(sel){
        this.selection = sel;
        this.groupToken++;
        const node = sel?.node !== undefined ? this.model.node(sel.node) : null;
        const edge = sel?.edge !== undefined ? this.model.edge(sel.edge) : null;
        if(node) this.showNode(node);
        else if(edge) this.showEdge(edge);
        else{
            this.els.head.replaceChildren(h('div', {className: 'insp-section'}, h('p', {className: 'insp-hint', textContent:
                'Click an entity, an execution or an edge to inspect it. Double click (or +) expands a node; right click for more.'})));
            this.els.meta.replaceChildren();
            this.setData(null, 'Nothing selected.');
        }
    }

    /**
     * The header: a title, the full ID and a Copy button.
     *
     * @param {string} title
     * @param {?string} id
     * @param {string} [sub] - a line below the title
     */
    header(title, id, sub = ''){
        const parts = [h('h3', {textContent: title})];
        if(sub) parts.push(h('p', {className: 'insp-sub', textContent: sub}));
        if(id){
            const copy = h('button', {className: 'copy-id', textContent: 'Copy', title: 'Copy the ID'});
            copy.addEventListener('click', () => this.copy(id));
            parts.push(h('div', {className: 'insp-id'}, h('code', {textContent: id}), copy));
        }
        this.els.head.replaceChildren(h('div', {className: 'insp-section insp-head'}, ...parts));
    }

    /** @param {string} text - copy to the clipboard */
    async copy(text){
        try{
            await navigator.clipboard.writeText(text);
            showStatus('ID copied');
        }catch{
            showStatus('The clipboard is not available: select the ID and copy it.', {error: true});
        }
    }

    /**
     * A link to a node (or plain text when the ID is not in the graph).
     *
     * @param {?string} id
     * @param {string} [db]
     * @param {string} [text] - default: the ID
     * @returns {Node}
     */
    idLink(id, db = undefined, text = undefined){
        if(!id) return document.createTextNode(NONE);
        const node = this.model.findById(id, db);
        if(!node) return h('code', {textContent: text ?? id});
        return h('a', {href: '#', className: 'id-link', textContent: text ?? id, title: 'Show in the graph',
            onclick: evt => { evt.preventDefault(); this.onFocus(node.key); }});
    }

    /**
     * @param {string} label
     * @param {function(): void} action
     * @param {string} [title]
     * @returns {HTMLButtonElement}
     */
    action(label, action, title = ''){
        const b = h('button', {textContent: label, title});
        b.addEventListener('click', action);
        return b;
    }

    /**
     * @param {[string, (Node|string)][]} rows - label, content
     * @returns {HTMLTableElement}
     */
    table(rows){
        return h('table', {className: 'meta-table'}, h('tbody', {}, ...rows.map(([label, content]) =>
            h('tr', {}, h('th', {textContent: label}), h('td', {}, content === '' || content === null || content === undefined ? NONE : content)))));
    }

    /**
     * @param {string} status
     * @returns {HTMLElement} a coloured badge of an execution status
     */
    statusBadge(status){
        return h('span', {className: `status-badge status-${String(status || 'Unknown').replace(/[^A-Za-z]/g, '')}`,
            textContent: status || 'Unknown'});
    }

    /** @param {import('../graph/GraphModel.js').EntityNode|import('../graph/GraphModel.js').ExecutionNode} node */
    showNode(node){
        if(node.kind === 'execution') return this.showExecution(node);
        if(node.kind === 'group') return this.showGroup(node);
        this.header(node.type, node.id, `Entity in ${node.db}`);
        const meta = node.meta ?? {};
        let state;
        if(node.state !== 'loaded') state = h('span', {}, 'not loaded ', this.action('Load', () => this.onActivate(node.key)));
        else if(!node.expanded) state = h('span', {}, 'loaded, links not shown ', this.action('Expand', () => this.onActivate(node.key)));
        else state = h('span', {}, 'loaded, links shown ', this.action('Collapse', () => this.onActivate(node.key), 'Unload the entity (it becomes a stub again)'));
        let execution = this.idLink(meta.execution);
        if(meta.execution){
            const x = this.model.findById(meta.execution);
            const box = h('div', {}, execution);
            if(x?.record) box.append(h('div', {className: 'meta-sub'}, `⚙ ${x.record.WorkflowID} v${x.record.WorkflowVersion} `,
                this.statusBadge(x.record.Status)));
            else if(x) box.append(h('div', {className: 'meta-sub'}, this.action('Load execution details', () => this.onActivate(x.key))));
            execution = box;
        }
        const known = ['id', 'type', 'parent', 'upstream', 'execution'];
        const rows = [
            ['Type', node.type],
            ['Database', node.db],
            ['State', state],
            ['Parent', this.idLink(meta.parent, node.db)],
            ['Upstream', this.idLink(meta.upstream, node.db)],
            ['Execution', execution],
            ['Used by', this.usedBy(node)],
            ...Object.keys(meta).filter(k => !known.includes(k)).map(k => [k, typeof meta[k] === 'object' ? JSON.stringify(meta[k]) : String(meta[k])]),
        ];
        const {incoming, outgoing} = this.model.edgesOf(node.key);
        this.els.meta.replaceChildren(h('div', {className: 'insp-section'}, this.table(rows),
            h('p', {className: 'insp-hint', textContent: `${incoming.length} incoming, ${outgoing.length} outgoing edges shown`})));
        if(node.state === 'loaded') this.setData(node, null, () => ({meta: node.meta, ...node.data}));
        else this.setData(null, 'Not loaded yet: expand the entity (double click, + or the Load button) to read it.');
    }

    /**
     * The executions using an entity as input: a button until they are looked up, then their number, a link to
     * their list (grouped) and links to those in the graph.
     *
     * @param {import('../graph/GraphModel.js').EntityNode} node
     * @returns {Node|string}
     */
    usedBy(node){
        if(!node.consumers)
            return this.canFindConsumers(node) ? this.action('➡ Find executions', () => this.onFindConsumers(node.key),
                'Find the executions which used this entity as input') : '';
        const n = node.consumers.total;
        const box = h('div', {}, `${n} execution${n === 1 ? '' : 's'}`);
        const group = [...this.model.nodes.values()].find(g => g.kind === 'group' && g.entity === node.key);
        if(group) box.append(h('div', {className: 'meta-sub'}, h('a', {href: '#', className: 'id-link', textContent: 'Show list',
            onclick: evt => { evt.preventDefault(); this.onFocus(group.key); }})));
        for(const x of this.model.consumersShown(node.key)) box.append(h('div', {className: 'meta-sub'}, this.idLink(x.id)));
        return box;
    }

    /**
     * The list of a group of executions, one page at a time.
     *
     * @param {import('../graph/GraphModel.js').GroupNode} node
     * @param {number} [page] - default: the page shown last
     */
    async showGroup(node, page = this.groupPages.get(node.key) ?? 1){
        const token = ++this.groupToken;
        this.groupPages.set(node.key, page);
        this.header('Executions using an entity', null, `${node.type} ${node.id}`);
        this.setData(null, 'The executions are listed on the Metadata tab.');
        const summary = () => this.table([['Entity', this.idLink(node.id, node.db, `${node.type} ${node.id}`)], ['Executions', String(node.total)]]);
        this.els.meta.replaceChildren(h('div', {className: 'insp-section'}, summary(), h('p', {className: 'insp-hint', textContent: 'Loading executions…'})));
        let res;
        try{
            res = await this.loadConsumerPage(node.key, page);
        }catch(err){
            if(token === this.groupToken)
                this.els.meta.replaceChildren(h('div', {className: 'insp-section'}, summary(),
                    h('p', {className: 'insp-hint', textContent: `Failed to load the executions: ${err.message}`})));
            return;
        }
        if(token !== this.groupToken) return;
        const pages = Math.max(1, Math.ceil(res.total / this.pageSize));
        const inGraph = id => this.model.nodes.has(executionKey(id));
        const missing = res.ids.filter(id => !inGraph(id));
        const rows = res.ids.map(id => {
            const r = res.records.get(id);
            const idCell = inGraph(id) ? this.idLink(id, undefined, shortId(id)) : h('code', {textContent: shortId(id)});
            idCell.title = id;
            return h('tr', {},
                h('td', {}, idCell),
                h('td', {}, r ? `${r.WorkflowID} ` : h('span', {className: 'muted', textContent: 'not available'}),
                    r ? h('span', {className: 'muted', textContent: `v${r.WorkflowVersion}`}) : ''),
                h('td', {}, r ? this.statusBadge(r.Status) : '—'),
                h('td', {textContent: r ? formatDate(r.CreatedDate) || '—' : '—'}),
                h('td', {}, inGraph(id) ? h('span', {className: 'muted', textContent: 'in graph'})
                    : this.action('+ Add', () => this.onAddConsumers(node.key, [id]), 'Add the execution to the graph')));
        });
        const pager = h('div', {className: 'pager'},
            Object.assign(this.action('‹ Prev', () => this.showGroup(node, page - 1)), {disabled: page <= 1}),
            h('span', {textContent: `Page ${page} / ${pages}`}),
            Object.assign(this.action('Next ›', () => this.showGroup(node, page + 1)), {disabled: page >= pages}),
            ...(missing.length ? [this.action('+ Add this page', () => this.onAddConsumers(node.key, missing), 'Add the executions of this page to the graph')] : []));
        this.els.meta.replaceChildren(h('div', {className: 'insp-section'}, summary(), pager,
            h('table', {className: 'io-table consumers'},
                h('thead', {}, h('tr', {}, ...['Execution', 'Workflow', 'Status', 'Created', ''].map(t => h('th', {textContent: t})))),
                h('tbody', {}, ...rows))));
    }

    /** @param {import('../graph/GraphModel.js').ExecutionNode} node */
    showExecution(node){
        const r = node.record;
        this.header('Execution', node.id, r ? `${r.WorkflowID} v${r.WorkflowVersion}` : '');
        if(!r){
            this.els.meta.replaceChildren(h('div', {className: 'insp-section'},
                h('p', {className: 'insp-hint', textContent: 'The details of the execution are not loaded yet.'}),
                this.action('Load execution details', () => this.onActivate(node.key))));
            this.setData(null, 'The details of the execution are not loaded yet.');
            return;
        }
        const start = parseServerDate(r.StartDate), end = parseServerDate(r.EndDate);
        const duration = start !== null && end !== null ? formatDuration(end - start) : (start !== null ? 'still running' : '');
        const rows = [
            ['Workflow', `${r.WorkflowID} v${r.WorkflowVersion}`],
            ['Status', this.statusBadge(r.Status)],
            ['Requested by', r.RequestedBy ?? ''],
            ['Created', formatDate(r.CreatedDate)],
            ['Submitted', formatDate(r.SubmittedDate)],
            ['Started', formatDate(r.StartDate)],
            ['Ended', formatDate(r.EndDate)],
            ['Duration', duration],
            ['Attempts', String(r.Attempts ?? '')],
            ...(r.label ? [['Label', r.label]] : []),
            ['Inputs and outputs', node.expanded ? 'shown in the graph'
                : h('span', {}, 'not shown ', this.action('Show', () => this.onActivate(node.key)))],
        ];
        const roots = executionRoots(r);
        const rootRows = roots.map(root => h('tr', {},
            h('td', {textContent: root.name}),
            h('td', {textContent: root.type}),
            h('td', {textContent: root.outputs.length ? 'output' : 'input'}),
            h('td', {}, ...[...root.inputs, ...root.outputs].flatMap((id, i) => [i ? ', ' : '', this.idLink(id, root.db || node.db)]))));
        this.els.meta.replaceChildren(h('div', {className: 'insp-section'}, this.table(rows),
            h('h4', {}, 'EDM roots ', h('span', {className: 'muted', textContent: `(${roots.length})`})),
            roots.length ? h('table', {className: 'io-table'}, h('thead', {}, h('tr', {}, ...['Name', 'Type', 'Role', 'Entities'].map(t => h('th', {textContent: t})))),
                h('tbody', {}, ...rootRows)) : h('p', {className: 'insp-hint', textContent: 'None'}),
            this.ioTable('Inputs', r.InputsData, node), this.ioTable('Outputs', r.OutputsData, node)));
        this.setData(node, null, () => r);
    }

    /**
     * A table of the inputs or outputs of an execution.
     *
     * @param {string} title
     * @param {?Object[]} items - ``InputsData``/``OutputsData``
     * @param {import('../graph/GraphModel.js').ExecutionNode} node
     * @returns {HTMLElement}
     */
    ioTable(title, items, node){
        items = items ?? [];
        const box = h('div', {}, h('h4', {}, `${title} `, h('span', {className: 'muted', textContent: `(${items.length})`})));
        if(!items.length){
            box.append(h('p', {className: 'insp-hint', textContent: 'None'}));
            return box;
        }
        const value = v => {
            if(v === null || v === undefined || v === '') return NONE;
            const t = typeof v === 'object' ? JSON.stringify(v) : String(v);
            return t.length > 60 ? t.slice(0, 57) + '…' : t;
        };
        const path = item => item.EDMPath
            ? (item.edmEntityId ? this.idLink(item.edmEntityId, item.edmEntityDatabase || node.db, item.EDMPath) : h('code', {textContent: item.EDMPath}))
            : NONE;
        box.append(h('table', {className: 'io-table'},
            h('thead', {}, h('tr', {}, ...['Name', 'EDMPath', 'Units', 'Value'].map(t => h('th', {textContent: t})))),
            h('tbody', {}, ...items.map(item => h('tr', {},
                h('td', {textContent: item.Name ?? ''}), h('td', {}, path(item)), h('td', {textContent: item.Units || NONE}),
                h('td', {textContent: value(item.Value), title: typeof item.Value === 'object' ? JSON.stringify(item.Value) : String(item.Value ?? '')}))))));
        return box;
    }

    /** @param {import('../graph/GraphModel.js').Edge} edge */
    showEdge(edge){
        const relation = RELATIONS[edge.kind];
        this.header(relation, null, edge.label);
        const end = key => {
            const n = this.model.node(key);
            return n.kind === 'execution' ? this.idLink(n.id, undefined, `Execution ${n.id}`) : this.idLink(n.id, n.db, `${n.type} ${n.id}`);
        };
        const rows = [['Relation', relation], ['Label', edge.label], ['From', end(edge.source)], ['To', end(edge.target)]];
        if(edge.kind === 'link') rows.splice(2, 0, ['Attribute', edge.attribute + (edge.index !== null ? `[${edge.index}]` : '')]);
        this.els.meta.replaceChildren(h('div', {className: 'insp-section'}, this.table(rows)));
        this.setData(null, 'An edge has no data of its own: select one of its ends.');
    }

    /**
     * The Data tab: the tree of a node's data (kept while the node does not change), or a hint.
     *
     * @param {?(import('../graph/GraphModel.js').EntityNode|import('../graph/GraphModel.js').ExecutionNode)} node
     * @param {?string} hint
     * @param {function(): *} [value] - the data to show
     */
    setData(node, hint, value = null){
        this.dataHint.textContent = hint ?? '';
        this.dataHint.hidden = !hint;
        this.dataBox.hidden = !node;
        if(!node){
            this.treeOf = null;
            return;
        }
        if(this.treeOf === node.key && this.treeRev === node.rev) return;
        this.treeOf = node.key;
        this.treeRev = node.rev;
        this.tree.show(value());
    }
}
