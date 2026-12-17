/**
 * Copied from EDMEditor (src/view/Minimap.js, commit 45fbae8); changed: storage key.
 *
 * Minimap: an overview of the whole schema in the bottom-right corner of the canvas (from the MuPIF workflow
 * editor webWE, ``src/view/Minimap.js``, made an ES module).
 *
 * ``CanvasMinimap`` shows the canvas graph scaled down to fit a small box, with a rectangle marking the part of the
 * schema visible in the editor. Clicking or dragging in the minimap moves the visible part there. It can be hidden
 * (View menu; remembered by the browser).
 *
 * The minimap is a second, non-interactive JointJS paper rendering the same graph as the canvas, so it follows every
 * change of the cells. Its scale is adapted when the content changes (deferred to the next animation frame), and
 * the viewport rectangle follows the zooming and panning of the canvas paper ('scale' and 'translate' events).
 */

/** Size of the minimap box (px). */
const MINIMAP_WIDTH = 220;
const MINIMAP_HEIGHT = 150;

/** Local storage key of the visibility of the minimap. */
const VISIBLE_KEY = 'dt-explorer:minimap';

export class CanvasMinimap{
    /**
     * @param {import('./CanvasView.js').CanvasView} canvas - the canvas whose graph and paper are shown
     */
    constructor(canvas){
        this.canvas = canvas;
        this.el = document.createElement('div');
        this.el.className = 'canvas-minimap';
        this.el.title = 'Overview: click or drag to move the view';
        const paperEl = document.createElement('div');
        this.viewportEl = document.createElement('div');
        this.viewportEl.className = 'canvas-minimap-viewport';
        this.el.append(paperEl, this.viewportEl);
        canvas.paper.el.parentElement.append(this.el);

        this.paper = new joint.dia.Paper({
            el: paperEl,
            model: canvas.graph,
            cellViewNamespace: joint.shapes,
            width: MINIMAP_WIDTH,
            height: MINIMAP_HEIGHT,
            interactive: false,
            async: false,
        });
        /** Pending deferred fit (animation frame id), or null. */
        this.pending = null;
        /** Whether the user drags in the minimap. */
        this.dragging = false;

        canvas.graph.on('reset add remove change:position change:size', () => this.scheduleFit());
        canvas.paper.on('scale translate resize', () => this.updateViewport());
        this.el.addEventListener('pointerdown', evt => {
            this.dragging = true;
            this.el.setPointerCapture(evt.pointerId);
            this.centerAt(evt);
        });
        this.el.addEventListener('pointermove', evt => { if(this.dragging) this.centerAt(evt); });
        this.el.addEventListener('pointerup', () => { this.dragging = false; });
        // the canvas changes its size with the window
        new ResizeObserver(() => this.updateViewport()).observe(canvas.paper.el);
        let visible = true;
        try{ visible = window.localStorage.getItem(VISIBLE_KEY) !== 'false'; }catch{ /* storage not available */ }
        this.setVisible(visible, false);
    }

    /**
     * Show or hide the minimap.
     *
     * @param {boolean} visible
     * @param {boolean} [remember=true] - store the choice in the browser
     */
    setVisible(visible, remember = true){
        this.visible = visible;
        this.el.style.display = visible ? '' : 'none';
        if(remember){
            try{ window.localStorage.setItem(VISIBLE_KEY, String(visible)); }catch{ /* storage not available */ }
        }
        if(visible) this.fit();
    }

    /** Fit the content into the minimap in the next animation frame (several requests are merged). */
    scheduleFit(){
        if(this.pending === null && this.visible)
            this.pending = requestAnimationFrame(() => {
                this.pending = null;
                this.fit();
            });
    }

    /** Scale the minimap so that the whole schema fits into it and redraw the viewport rectangle. */
    fit(){
        if(this.canvas.graph.getCells().length)
            this.paper.transformToFitContent({padding: 8, minScale: 0.005, maxScale: 0.5, horizontalAlign: 'middle', verticalAlign: 'middle'});
        this.updateViewport();
    }

    /** Draw the rectangle of the part of the schema visible on the canvas. */
    updateViewport(){
        if(!this.visible) return;
        const main = this.canvas.paper;
        const rect = main.el.getBoundingClientRect();
        // visible area in canvas (local) coordinates -> minimap paper coordinates
        const p = this.paper.localToPaperPoint(main.clientToLocalPoint(rect.left, rect.top));
        const q = this.paper.localToPaperPoint(main.clientToLocalPoint(rect.right, rect.bottom));
        const x = Math.max(0, p.x), y = Math.max(0, p.y);
        const w = Math.min(MINIMAP_WIDTH, q.x) - x, h = Math.min(MINIMAP_HEIGHT, q.y) - y;
        Object.assign(this.viewportEl.style, {left: `${x}px`, top: `${y}px`, width: `${Math.max(4, w)}px`, height: `${Math.max(4, h)}px`});
    }

    /**
     * Move the canvas view so that the point of the minimap under the pointer is in the middle of the canvas.
     *
     * @param {PointerEvent} evt
     */
    centerAt(evt){
        const box = this.el.getBoundingClientRect();
        const local = this.paper.paperToLocalPoint(evt.clientX - box.left, evt.clientY - box.top);
        const main = this.canvas.paper;
        const rect = main.el.getBoundingClientRect();
        const s = main.scale().sx;
        main.translate(rect.width / 2 - local.x * s, rect.height / 2 - local.y * s);
    }
}
