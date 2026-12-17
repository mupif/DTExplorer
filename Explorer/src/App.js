/**
 * The application: the explored graph with its canvas and inspector, the menus, signing in and loading data.
 *
 * Commands (menus, toolbar, keyboard): open an entity (``Ctrl+O``), clear the graph, sign out; fit, arrange,
 * minimap, sidebar, theme; the depth of reading (toolbar). On the canvas a node is *activated* by its +/− button or
 * a double click: a stub or an entity whose links are not shown is read (to the chosen depth) and merged, an
 * expanded entity is collapsed; an execution is loaded (``GET executions/{id}``), collapsed or expanded again. The
 * context menu offers the same and *Inspect*, *Center*.
 *
 * Everything read goes through ``ExplorerApi`` (read-only). Signing in is asked when it is first needed.
 */
import {GraphModel} from './graph/GraphModel.js';
import {ExplorerApi} from './api/ExplorerApi.js';
import {GraphView} from './view/GraphView.js';
import {Inspector} from './view/Inspector.js';
import {AppShell} from './view/AppShell.js';
import {ThemeManager} from './view/Theme.js';
import {PanelLayout} from './view/Panels.js';
import {openContextMenu} from './view/ContextMenu.js';
import {showStatus} from './view/status.js';
import {signInDialog, openEntityDialog} from './view/ExplorerDialogs.js';
import {UNKNOWN_TYPE} from './graph/GraphModel.js';

/** Choices of the depth of reading (``max_level``): label, value. */
export const DEPTHS = [['1 level', 1], ['2 levels', 2], ['3 levels', 3], ['5 levels', 5], ['all', -1]];

export class App{
    /**
     * @param {Object} options
     * @param {string} options.apiUrl - the configured API (``config.js``), resolved against the page
     * @param {number} options.depth - initial depth of reading
     */
    constructor({apiUrl, depth}){
        this.apiUrl = apiUrl;
        this.depth = depth;
        this.model = new GraphModel();
        /** Reads of the signed-in user; null before signing in. @type {?ExplorerApi} */
        this.api = null;
        /** Database and type of the last opened entity (preselected by *Open entity*). */
        this.last = {db: null, type: null};
        /** Number of requests running (the page shows a busy cursor). */
        this.busy = 0;

        this.view = new GraphView(this.model, document.getElementById('canvas'), db => this.api?.schemaIfLoaded(db) ?? null);
        this.theme = new ThemeManager(this.view);
        const panes = this.createTabs(document.getElementById('sidebar'));
        this.inspector = new Inspector(this.model, panes, {
            onFocus: key => this.focus(key),
            onActivate: key => this.activate(key),
        });
        this.shell = new AppShell(document.getElementById('menus'), this.menus(), id => this.run(id));
        this.createToolbar();

        this.view.onSelect = sel => {
            this.inspector.show(sel);
            if(sel) this.panels.setOpen(true);
        };
        this.view.onActivate = key => this.activate(key);
        this.view.onContextMenu = (target, evt) => openContextMenu(this.contextItems(target), evt.clientX, evt.clientY,
            err => showStatus(err.message, {error: true}));
        document.getElementById('empty-open').addEventListener('click', () => this.run('open'));
        document.addEventListener('keydown', evt => this.onKey(evt));
        this.updateTitle();
    }

    /** @returns {import('./view/AppShell.js').MenuDef[]} */
    menus(){
        return [
            {label: 'File', items: [
                {id: 'open', label: 'Open entity…', shortcut: 'Ctrl+O'},
                {id: 'clear', label: 'Clear the graph', enabled: () => this.model.nodes.size > 0},
                '-',
                {id: 'signOut', label: 'Sign out of MuPIF DB', enabled: () => this.api !== null},
            ]},
            {label: 'View', items: [
                {id: 'fit', label: 'Fit to window'},
                {id: 'arrange', label: 'Arrange all nodes'},
                '-',
                {id: 'sidebar', label: 'Sidebar', checked: () => this.panels.isOpen()},
                {id: 'minimap', label: 'Minimap', checked: () => this.view.minimap.visible},
                '-',
                {id: 'theme:light', label: 'Light theme', checked: () => this.theme.preference === 'light'},
                {id: 'theme:dark', label: 'Dark theme', checked: () => this.theme.preference === 'dark'},
                {id: 'theme:system', label: 'Theme of the system', checked: () => this.theme.preference === 'system'},
            ]},
        ];
    }

    /**
     * The sidebar: the inspector's header, and the Metadata and Data tabs.
     *
     * @param {HTMLElement} sidebar
     * @returns {{head: HTMLElement, meta: HTMLElement, data: HTMLElement}}
     */
    createTabs(sidebar){
        const tabs = Object.assign(document.createElement('div'), {className: 'sidebar-tabs'});
        tabs.setAttribute('role', 'tablist');
        const head = Object.assign(document.createElement('div'), {className: 'sidebar-head', id: 'inspector-head'});
        const meta = Object.assign(document.createElement('div'), {className: 'sidebar-pane', id: 'metadata-pane'});
        const data = Object.assign(document.createElement('div'), {className: 'sidebar-pane', id: 'data-pane', hidden: true});
        const show = name => {
            this.currentTab = name;
            meta.hidden = name !== 'metadata';
            data.hidden = name !== 'data';
            for(const b of tabs.children) b.classList.toggle('active', b.dataset.tab === name);
            this.panels?.apply();
        };
        for(const [name, label] of [['metadata', 'Metadata'], ['data', 'Data']]){
            const b = Object.assign(document.createElement('button'), {textContent: label});
            b.dataset.tab = name;
            b.setAttribute('role', 'tab');
            b.addEventListener('click', () => show(name));
            tabs.append(b);
        }
        sidebar.append(tabs, head, meta, data);
        show('metadata');
        this.showTab = show;
        this.panels = new PanelLayout(sidebar, {tabs: [['metadata', 'Metadata'], ['data', 'Data']], currentTab: () => this.currentTab,
            showTab: show, onResize: () => this.view.minimap.updateViewport()});
        return {head, meta, data};
    }

    /** Toolbar: open, fit, arrange and the depth of reading. */
    createToolbar(){
        const bar = document.getElementById('toolbar');
        const button = (label, title, id) => {
            const b = Object.assign(document.createElement('button'), {textContent: label, title});
            b.addEventListener('click', () => this.run(id));
            bar.append(b);
        };
        button('Open…', 'Open an entity (Ctrl+O)', 'open');
        button('Fit', 'Show the whole graph', 'fit');
        button('Arrange', 'Lay out all nodes anew', 'arrange');
        const select = Object.assign(document.createElement('select'), {id: 'depth', title: 'Depth of the links read when an entity is opened or expanded'});
        for(const [label, value] of DEPTHS) select.append(Object.assign(document.createElement('option'), {value, textContent: label}));
        if(!DEPTHS.some(([, v]) => v === this.depth))
            select.append(Object.assign(document.createElement('option'), {value: this.depth, textContent: `${this.depth} levels`}));
        select.value = String(this.depth);
        select.addEventListener('change', () => { this.depth = Number(select.value); });
        const label = Object.assign(document.createElement('label'), {className: 'toolbar-field', textContent: 'Depth '});
        label.append(select);
        bar.append(label);
    }

    /**
     * Run a command.
     *
     * @param {string} id
     */
    run(id){
        try{
            switch(id){
            case 'open': this.openDialog(); break;
            case 'clear': this.clear(); break;
            case 'signOut': this.api?.client.logout(); this.api = null; this.updateTitle(); showStatus('Signed out of MuPIF DB'); break;
            case 'fit': this.view.zoom.fit(); break;
            case 'arrange': this.view.arrange(); break;
            case 'minimap': this.view.minimap.setVisible(!this.view.minimap.visible); break;
            case 'sidebar': this.panels.toggle(); break;
            case 'theme:light': case 'theme:dark': case 'theme:system': this.theme.setPreference(id.split(':')[1]); break;
            default: throw new Error(`Unknown command ${id}`);
            }
        }catch(err){
            showStatus(err.message, {error: true});
        }
    }

    /** @param {KeyboardEvent} evt */
    onKey(evt){
        if(evt.target.closest?.('input, textarea, select, .dialog-overlay')) return;
        if((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === 'o'){
            evt.preventDefault();
            this.run('open');
        }
    }

    /** Show the database and the server in the title bar, and the hint of an empty graph. */
    updateTitle(){
        const roots = [...this.model.roots].map(k => this.model.node(k)).filter(Boolean);
        const dbs = [...new Set(roots.map(n => n.db))];
        document.getElementById('doc-name').textContent = (dbs.length ? `${dbs.join(', ')} · ` : '') +
            new URL(this.apiUrl).host + (this.api ? '' : ' (not signed in)');
        document.getElementById('empty-hint').hidden = this.model.nodes.size > 0;
    }

    /**
     * The reads of the signed-in user; asks to sign in if needed.
     *
     * @returns {Promise<?ExplorerApi>} null if the user cancelled
     */
    async signedIn(){
        if(this.api?.client.isLoggedIn()) return this.api;
        const client = await signInDialog(this.apiUrl);
        if(!client) return null;
        this.api = new ExplorerApi(client);
        this.updateTitle();
        return this.api;
    }

    /**
     * Run a request with the busy cursor; errors are shown.
     *
     * @param {string} what - for the error message, e.g. 'Cannot read the entity'
     * @param {function(): Promise<*>} job
     * @returns {Promise<*>} its result; undefined after an error
     */
    async request(what, job){
        this.busy++;
        document.body.classList.add('busy');
        try{
            return await job();
        }catch(err){
            showStatus(`${what}: ${err.message}`, {error: true});
            return undefined;
        }finally{
            if(--this.busy === 0) document.body.classList.remove('busy');
        }
    }

    /** File › Open entity…: choose an entity and open it. */
    async openDialog(){
        const api = await this.signedIn();
        if(!api) return;
        const choice = await openEntityDialog(api, this.last);
        if(choice) await this.openEntity(choice.db, choice.type, choice.id);
    }

    /**
     * Open an entity: read it to the depth, add it to the graph as a root, select and centre it.
     *
     * @param {string} db
     * @param {string} type
     * @param {string} id
     * @returns {Promise<boolean>} whether it was opened
     */
    async openEntity(db, type, id){
        const api = await this.signedIn();
        if(!api) return false;
        const first = this.model.nodes.size === 0;
        const key = await this.request(`Cannot open ${type} ${id}`, async () => {
            const [schema, json] = await Promise.all([api.schema(db), api.getEntity(db, type, id, this.depth)]);
            return this.model.mergeEntity(db, schema, json, {depth: this.depth, root: true});
        });
        if(key === undefined) return false;
        this.last = {db, type};
        this.view.render({relayout: true, anchor: key, fit: first});
        if(!first) this.view.reveal([key]);
        this.focus(key);
        this.updateTitle();
        return true;
    }

    /**
     * Activate a node (its +/− button, a double click): load, expand or collapse it.
     *
     * @param {string} key
     */
    async activate(key){
        const node = this.model.node(key);
        if(!node) return;
        if(node.kind === 'entity') return node.expanded ? this.collapse(key) : this.expandEntity(key);
        // executions are not collapsed (as in the interactive browser): loaded and shown, nothing to do
        if(node.kind === 'execution' && !node.expanded) return this.expandExecution(key);
    }

    /**
     * Read an entity to the depth and merge it (a stub becomes loaded; links are shown).
     *
     * @param {string} key
     */
    async expandEntity(key){
        const node = this.model.node(key);
        if(node.type === UNKNOWN_TYPE){
            showStatus('The type of this entity is not known (its execution record does not say it): it cannot be read.', {error: true});
            return;
        }
        const api = await this.signedIn();
        if(!api) return;
        const before = new Set(this.model.nodes.keys());
        const ok = await this.request(`Cannot read ${node.type} ${node.id}`, async () => {
            const [schema, json] = await Promise.all([api.schema(node.db), api.getEntity(node.db, node.type, node.id, this.depth)]);
            this.model.mergeEntity(node.db, schema, json, {depth: this.depth});
            return true;
        });
        if(ok) this.changed(key, before);
    }

    /**
     * Load an execution record (if not yet) and show its EDMMapping roots.
     *
     * @param {string} key
     */
    async expandExecution(key){
        const node = this.model.node(key);
        const api = await this.signedIn();
        if(!api) return;
        const before = new Set(this.model.nodes.keys());
        const ok = await this.request(`Cannot read the execution ${node.id}`, async () => {
            const record = node.record ?? await api.getExecution(node.id);
            this.model.mergeExecution(node.id, record);
            // the schemas of the roots' databases give the types of their links once they are read
            await Promise.all([...new Set(this.model.edgesOf(key).outgoing.concat(this.model.edgesOf(key).incoming)
                .map(e => this.model.node(e.source === key ? e.target : e.source)?.db).filter(Boolean))]
                .map(db => api.schema(db).catch(() => null)));
            return true;
        });
        if(ok) this.changed(key, before);
    }

    /**
     * Collapse a node (no request).
     *
     * @param {string} key
     */
    collapse(key){
        const removed = this.model.collapse(key);
        this.changed(key, new Set(this.model.nodes.keys()));
        if(removed.length) showStatus(`${removed.length} node${removed.length > 1 ? 's' : ''} hidden`);
    }

    /**
     * The graph changed around a node: lay it out again keeping the node in place, show the nodes it brought,
     * refresh the inspector.
     *
     * @param {string} anchor
     * @param {Set<string>} [before] - the nodes shown before the change (the others are new and revealed)
     */
    changed(anchor, before = null){
        this.view.render({relayout: true, anchor});
        if(before) this.view.reveal([anchor, ...[...this.model.nodes.keys()].filter(k => !before.has(k))]);
        this.inspector.show(this.view.selection);
        this.updateTitle();
    }

    /**
     * Select a node, centre it and show it in the inspector.
     *
     * @param {string} key
     */
    focus(key){
        this.view.select({node: key});
        this.view.center(key);
    }

    /** Remove everything from the graph. */
    clear(){
        this.model.clear();
        this.view.reset();
        this.view.render();
        this.inspector.show(null);
        this.updateTitle();
    }

    /**
     * Items of the context menu of a node, an edge or the blank canvas.
     *
     * @param {?({node: string}|{edge: string})} target
     * @returns {import('./view/ContextMenu.js').MenuItem[]}
     */
    contextItems(target){
        if(target?.edge){
            const edge = this.model.edge(target.edge);
            return [
                {label: 'Inspect', action: () => { this.view.select({edge: edge.key}); this.showTab('metadata'); }},
                {label: 'Go to the source', action: () => this.focus(edge.source), separator: true},
                {label: 'Go to the target', action: () => this.focus(edge.target)},
            ];
        }
        if(target?.node){
            const node = this.model.node(target.node);
            const key = node.key;
            const items = [];
            if(node.kind === 'entity'){
                if(!node.expanded)
                    items.push({label: node.state === 'loaded' ? 'Expand (read the links)' : 'Fetch and expand', action: () => this.expandEntity(key),
                        disabled: node.type === UNKNOWN_TYPE});
                if(node.state === 'loaded') items.push({label: 'Collapse (unload)', action: () => this.collapse(key)});
                if(node.meta?.execution){
                    const x = this.model.findById(node.meta.execution);
                    if(x && x.state !== 'loaded') items.push({label: 'Load execution details', action: () => this.expandExecution(x.key)});
                }
            }else{
                if(!node.expanded)
                    items.push({label: node.state === 'loaded' ? 'Show the inputs and outputs' : 'Load execution details',
                        action: () => this.expandExecution(key)});
            }
            items.push({label: 'Inspect', action: () => { this.view.select({node: key}); this.showTab('metadata'); }, separator: true});
            items.push({label: 'Show data', action: () => { this.view.select({node: key}); this.showTab('data'); },
                disabled: node.state !== 'loaded'});
            items.push({label: 'Center', action: () => this.view.center(key)});
            return items;
        }
        return [
            {label: 'Open entity…', action: () => this.run('open')},
            {label: 'Fit to window', action: () => this.run('fit'), separator: true},
            {label: 'Arrange all nodes', action: () => this.run('arrange')},
        ];
    }
}
