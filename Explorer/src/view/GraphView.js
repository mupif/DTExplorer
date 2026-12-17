/**
 * The SVG canvas of DTExplorer (JointJS): a box per entity, a hexagon per execution, an edge per relation (after
 * EDMEditor, ``src/view/CanvasView.js``: zoom and pan, minimap, light and dark theme).
 *
 * Model -> view
 * -------------
 * ``GraphModel`` is the source of truth; the application calls ``render`` after changing it. The canvas is
 * rebuilt in one ``graph.resetCells``: the rows and sizes of the boxes come from ``describe.js``, the positions
 * from ``Layout.js`` (``relayout``, after the nodes or edges changed) or are kept (theme, folding). A selection
 * only changes the marks of the cells concerned (``markSelected``).
 *
 * View -> application (hooks set by ``App``)
 * -------------------------------------------
 * - clicking a box, a row or an edge selects it (``onSelect``; the inspector shows it), clicking the blank canvas
 *   clears the selection;
 * - the +/− button of a node and a double click call ``onActivate`` (expand, collapse, load);
 * - right clicks call ``onContextMenu``;
 * - the ▾/▸ toggle of a box folds its values into a summary row (clicking the summary row unfolds it); boxes with
 *   many values start folded;
 * - dropping a dragged node keeps it where it was put: later layouts do not move it (until *Arrange*).
 */
import {describeNode, measureNode, AUTO_FOLD_VALUES} from './describe.js';
import {defineShapes, createEntityCell, createExecutionCell, createGroupCell, createEdgeCell, measureText, COLORS, setCanvasTheme, markSelected} from './Shapes.js';
import {layoutGraph} from '../graph/Layout.js';
import {CanvasZoomPan, ZOOM_MIN} from './ZoomPan.js';
import {CanvasMinimap} from './Minimap.js';

/**
 * @param {Event} evt - a pointer event on a cell
 * @returns {string} the ``joint-selector`` of the clicked part of the cell (texts are rendered in ``<tspan>``
 *     children, which have none: the nearest ancestor with one counts)
 */
function selectorOf(evt){
    return evt.target?.closest?.('[joint-selector]')?.getAttribute('joint-selector') ?? '';
}

/**
 * @typedef {{node: string, attribute?: ?string}|{edge: string}|null} Selection
 */

export class GraphView{
    /**
     * @param {import('../graph/GraphModel.js').GraphModel} model
     * @param {HTMLElement} el - element the paper fills
     * @param {function(string): ?import('../model/Schema.js').Schema} schemaOf - schema of a database (null if not
     *     read yet)
     */
    constructor(model, el, schemaOf){
        defineShapes();
        this.model = model;
        this.schemaOf = schemaOf;
        this.graph = new joint.dia.Graph({}, {cellNamespace: joint.shapes});
        this.paper = new joint.dia.Paper({
            el,
            model: this.graph,
            cellViewNamespace: joint.shapes,
            width: '100%',
            height: '100%',
            gridSize: 10,
            drawGrid: {name: 'dot', args: {color: COLORS.grid}},
            background: {color: COLORS.paper},
            async: false,
            interactive: {elementMove: true, linkMove: false, labelMove: false, addLinkFromMagnet: false},
            defaultConnectionPoint: {name: 'boundary', args: {offset: 1}},
        });
        this.zoom = new CanvasZoomPan(this.paper);
        this.minimap = new CanvasMinimap(this);
        /** Position of every node shown. @type {Map<string, {x: number, y: number}>} */
        this.positions = new Map();
        /** Nodes moved by the user (kept by the layout). @type {Set<string>} */
        this.kept = new Set();
        /** Folding chosen by the user (else: boxes with many values are folded). @type {Map<string, boolean>} */
        this.folding = new Map();
        /** @type {Selection} */
        this.selection = null;
        /** Hook: called with the new selection. */
        this.onSelect = null;
        /** Hook: called with the key of a node whose +/− button was clicked or which was double-clicked. */
        this.onActivate = null;
        /** Hook: called with ({node} | {edge} | null, event) on a right click. */
        this.onContextMenu = null;

        this.paper.on('element:pointerclick', (view, evt) => this.onElementClick(view, evt));
        this.paper.on('element:pointerdblclick', (view, evt) => {
            if(!selectorOf(evt).startsWith('button')) this.onActivate?.(view.model.id);
        });
        this.paper.on('link:pointerclick', view => this.select({edge: view.model.id}));
        this.paper.on('blank:pointerclick', () => this.select(null));
        this.paper.on('element:pointerup', view => this.onElementDrop(view));
        this.paper.on('element:contextmenu', (view, evt) => {
            evt.preventDefault();
            this.onContextMenu?.({node: view.model.id}, evt);
        });
        this.paper.on('link:contextmenu', (view, evt) => {
            evt.preventDefault();
            this.onContextMenu?.({edge: view.model.id}, evt);
        });
        this.paper.on('blank:contextmenu', evt => {
            evt.preventDefault();
            this.onContextMenu?.(null, evt);
        });
    }

    /**
     * @param {string} key - node key
     * @param {number} values - number of value rows of the node
     * @returns {boolean} whether the box of the node shows its values folded
     */
    isFolded(key, values){
        return this.folding.get(key) ?? values > AUTO_FOLD_VALUES;
    }

    /**
     * The descriptions and sizes of all nodes (browser text metrics).
     *
     * @returns {{descs: Map<string, import('./describe.js').NodeDescription>, sizes: Map<string, {w: number, h: number}>}}
     */
    measure(){
        const descs = new Map(), sizes = new Map();
        for(const [key, node] of this.model.nodes){
            const schema = node.kind === 'entity' ? this.schemaOf(node.db) : null;
            const shown = node.kind === 'group' ? this.model.consumersShown(node.entity).length : 0;
            let desc = describeNode(node, schema, {shown});
            if(this.isFolded(key, desc.values)) desc = describeNode(node, schema, {folded: true});
            descs.set(key, desc);
            sizes.set(key, measureNode(node, desc, measureText));
        }
        return {descs, sizes};
    }

    /**
     * Rebuild the canvas from the model.
     *
     * @param {Object} [options]
     * @param {boolean} [options.relayout=false] - lay the graph out again (its nodes or edges changed)
     * @param {?string} [options.anchor=null] - node staying in place in the new layout (the one just expanded)
     * @param {boolean} [options.arrange=false] - lay out everything anew, moved nodes included (View › Arrange)
     * @param {boolean} [options.fit=false] - fit the view to the graph
     */
    render({relayout = false, anchor = null, arrange = false, fit = false} = {}){
        const {descs, sizes} = this.measure();
        for(const key of [...this.positions.keys()]) if(!this.model.nodes.has(key)) this.positions.delete(key);
        for(const key of [...this.kept]) if(!this.model.nodes.has(key)) this.kept.delete(key);
        const missing = [...this.model.nodes.keys()].some(key => !this.positions.has(key));
        if(arrange) this.kept.clear();
        if(relayout || arrange || missing)
            this.positions = layoutGraph(this.model, sizes, this.positions, dagre,
                {keep: this.kept, anchor: arrange ? null : anchor});
        if(this.selection && !this.exists(this.selection)) this.selection = null;

        const sel = this.selection;
        const cells = [];
        for(const [key, node] of this.model.nodes){
            const selected = sel?.node === key;
            const desc = descs.get(key), pos = this.positions.get(key), size = sizes.get(key);
            cells.push(node.kind === 'entity'
                ? createEntityCell(node, desc, pos, size, {selected, selectedAttribute: selected ? sel.attribute ?? null : null,
                    folded: this.isFolded(key, desc.values), root: this.model.roots.has(key)})
                : node.kind === 'group' ? createGroupCell(node, desc, pos, size, {selected})
                : createExecutionCell(node, desc, pos, size, {selected}));
        }
        for(const edge of this.model.edges.values()){
            // a link row may be folded away (it never is: links always have rows) or not known any more
            const source = this.model.node(edge.source);
            if(edge.kind === 'link' && !(descs.get(edge.source)?.rows ?? []).some(r => r.name === edge.attribute)) continue;
            if(!source) continue;
            cells.push(createEdgeCell(edge, this.model, sel?.edge === edge.key));
        }
        this.graph.resetCells(cells);
        if(fit) this.zoom.fit();
    }

    /**
     * @param {Selection} sel
     * @returns {boolean} whether the selected node or edge is shown
     */
    exists(sel){
        return sel.node !== undefined ? this.model.nodes.has(sel.node) : this.model.edges.has(sel.edge);
    }

    /**
     * Select a node (and one of its rows) or an edge. Only the marks of the previous and the new selection change
     * (the cells are not rebuilt, so that a double click whose first click selects still arrives).
     *
     * @param {Selection} sel
     */
    select(sel){
        const old = this.selection;
        this.selection = sel && this.exists(sel) ? sel : null;
        const cellOf = s => s ? this.graph.getCell(s.node ?? s.edge) : null;
        const oldCell = cellOf(old);
        if(oldCell) markSelected(oldCell, false);
        const newCell = cellOf(this.selection);
        if(newCell) markSelected(newCell, true, this.selection.attribute ?? null);
        this.onSelect?.(this.selection);
    }

    /**
     * Attribute row under a pointer event on a box.
     *
     * @param {joint.dia.ElementView} view
     * @param {Event} evt
     * @returns {?string} attribute name, or null for the header, body or summary row
     */
    rowOfEvent(view, evt){
        const m = /^row(?:Bg|Text)(\d+)$/.exec(selectorOf(evt));
        return m ? view.model.get('dtRows')?.[Number(m[1])] ?? null : null;
    }

    /**
     * @param {joint.dia.ElementView} view - clicked node
     * @param {Event} evt
     */
    onElementClick(view, evt){
        const key = view.model.id;
        const selector = selectorOf(evt);
        if(selector === 'button' || selector === 'buttonLabel'){
            this.onActivate?.(key);
            return;
        }
        const summary = view.model.get('dtSummaryRow') ?? -1;
        if(selector === 'toggle' || (summary >= 0 && (selector === `rowBg${summary}` || selector === `rowText${summary}`))){
            this.toggleFolded(key);
            return;
        }
        this.select({node: key, attribute: this.rowOfEvent(view, evt)});
    }

    /**
     * Fold or unfold the values of a box.
     *
     * @param {string} key
     */
    toggleFolded(key){
        const values = describeNode(this.model.node(key), this.schemaOf(this.model.node(key).db)).values;
        this.folding.set(key, !this.isFolded(key, values));
        this.render();
    }

    /** @param {joint.dia.ElementView} view - node dropped after a drag (or clicked) */
    onElementDrop(view){
        const p = view.model.position(), old = this.positions.get(view.model.id);
        if(old && old.x === p.x && old.y === p.y) return;
        this.positions.set(view.model.id, {x: p.x, y: p.y});
        this.kept.add(view.model.id);
    }

    /**
     * Move the view so that a node is in the middle of the canvas.
     *
     * @param {string} key
     * @param {{zoom?: ?number}} [options] - *zoom*: also set the zoom factor (the links of the inspector zoom to 1.5, as
     *     the interactive browser)
     */
    center(key, {zoom = null} = {}){
        const cell = this.graph.getCell(key);
        if(!cell) return;
        if(zoom !== null){
            this.paper.scale(zoom, zoom);
            this.zoom.onChange?.(zoom);
        }
        const c = cell.getBBox().center();
        const rect = this.paper.el.getBoundingClientRect();
        const s = this.paper.scale().sx;
        this.paper.translate(rect.width / 2 - c.x * s, rect.height / 2 - c.y * s);
    }

    /**
     * Make nodes visible (e.g. the expanded node and what it brought): nothing changes if they are all in view;
     * otherwise the view is moved to centre them, and zoomed out if they do not fit (never zoomed in).
     *
     * @param {string[]} keys
     */
    reveal(keys){
        const cells = keys.map(k => this.graph.getCell(k)).filter(Boolean);
        if(!cells.length) return;
        const box = this.graph.getCellsBBox(cells);
        const rect = this.paper.el.getBoundingClientRect();
        const MARGIN = 30;
        const shown = this.paper.localToPaperRect(box);
        if(shown.x >= 0 && shown.y >= 0 && shown.x + shown.width <= rect.width && shown.y + shown.height <= rect.height) return;
        const s = Math.max(ZOOM_MIN, Math.min(this.paper.scale().sx,
            (rect.width - 2 * MARGIN) / box.width, (rect.height - 2 * MARGIN) / box.height));
        this.paper.scale(s, s);
        const c = box.center();
        this.paper.translate(rect.width / 2 - c.x * s, rect.height / 2 - c.y * s);
        this.zoom.onChange?.(s);
    }

    /**
     * Switch the colors of the canvas (see ``ThemeManager``) and redraw it, keeping the view.
     *
     * @param {string} name - 'light' or 'dark'
     */
    applyTheme(name){
        setCanvasTheme(name);
        this.paper.drawBackground({color: COLORS.paper});
        this.paper.setGrid({name: 'dot', args: {color: COLORS.grid}});
        this.minimap.paper.drawBackground({color: COLORS.paper});
        this.render();
    }

    /** Lay out every node anew (View › Arrange) and show them all. */
    arrange(){
        this.render({arrange: true, fit: true});
    }

    /** Forget positions and folding (a new start). */
    reset(){
        this.positions.clear();
        this.kept.clear();
        this.folding.clear();
        this.selection = null;
    }
}
