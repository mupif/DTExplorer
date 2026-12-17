/**
 * Copied from EDMEditor (src/view/Panels.js, commit 45fbae8); changed: storage key and tabs.
 *
 * Collapsible and resizable sidebar (from the MuPIF workflow editor webWE, ``src/view/Panels.js``, made an ES module
 * for the one side panel of this editor).
 *
 * ``PanelLayout`` adds to the sidebar a collapse button (in its tab bar), a *rail* shown while it is collapsed (a
 * narrow strip with buttons opening it again on one of its tabs) and a resize handle on the edge towards
 * the canvas. The open/collapsed state and the widths are remembered by the browser, a width for each tab. The View menu offers the same command
 * (``toggle``).
 *
 * Pure view state: the canvas fills the remaining space by itself (flex layout); the minimap follows the size of
 * the canvas.
 */

/** Limits of the sidebar width (px). */
const PANEL_MIN_WIDTH = 240;
const PANEL_MAX_WIDTH = 900;

/** Default widths of the sidebar with each tab (px). */
const PANEL_DEFAULT_WIDTHS = {metadata: 380, data: 440};

/** Local storage key of the state. */
const STORAGE_KEY = 'dt-explorer:panels';

export class PanelLayout{
    /**
     * @param {HTMLElement} sidebar - the side panel (#sidebar), containing the tab bar ``.sidebar-tabs``
     * @param {Object} options
     * @param {[string, string][]} options.tabs - (tab name, label) of the tabs, for the rail
     * @param {function(): string} options.currentTab - name of the shown tab
     * @param {function(string): void} options.showTab - show a tab
     * @param {function(): void} [options.onResize] - called after the width changed (e.g. the minimap)
     */
    constructor(sidebar, {tabs, currentTab, showTab, onResize = null}){
        this.sidebar = sidebar;
        this.currentTab = currentTab;
        this.showTab = showTab;
        this.onResize = onResize;
        const stored = this.load();
        /** Whether the sidebar is open. */
        this.open = stored.open ?? true;
        /** Width of the sidebar with each tab. @type {Object<string, number>} */
        this.widths = {...PANEL_DEFAULT_WIDTHS, ...(stored.widths ?? {})};

        const collapse = this.button('Collapse the sidebar', '»', () => this.setOpen(false), 'panel-collapse');
        sidebar.querySelector('.sidebar-tabs').append(collapse);
        const rail = Object.assign(document.createElement('div'), {className: 'panel-rail'});
        for(const [tab, label] of tabs)
            rail.append(this.button(`Show the ${label} tab`, label, () => { this.setOpen(true); this.showTab(tab); }, 'panel-rail-button'));
        sidebar.append(rail);
        this.addResizer();
        this.apply();
    }

    /** @returns {Object} the stored state ({open, widths}) or an empty object */
    load(){
        try{
            return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}') || {};
        }catch{
            return {};
        }
    }

    /** Remember the open state and the widths in the browser. */
    save(){
        try{
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify({open: this.open, widths: this.widths}));
        }catch{
            // storage not available; the state holds for this session only
        }
    }

    /**
     * @param {string} title - tooltip
     * @param {string} text - content
     * @param {function(): void} action
     * @param {string} className
     * @returns {HTMLButtonElement}
     */
    button(title, text, action, className){
        const b = Object.assign(document.createElement('button'), {className, title, textContent: text});
        b.addEventListener('click', action);
        return b;
    }

    /** Add the resize handle to the edge of the sidebar towards the canvas. */
    addResizer(){
        const handle = Object.assign(document.createElement('div'), {className: 'panel-resizer', title: 'Drag to resize'});
        this.sidebar.append(handle);
        handle.addEventListener('pointerdown', evt => {
            evt.preventDefault();
            handle.setPointerCapture(evt.pointerId);
            const startX = evt.clientX;
            const key = this.widthKey();
            const startW = this.widths[key];
            const move = e => {
                this.widths[key] = Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, startW + startX - e.clientX));
                this.apply();
            };
            const up = () => {
                handle.removeEventListener('pointermove', move);
                handle.removeEventListener('pointerup', up);
                document.body.classList.remove('panel-resizing');
                this.save();
            };
            document.body.classList.add('panel-resizing');
            handle.addEventListener('pointermove', move);
            handle.addEventListener('pointerup', up);
        });
    }

    /** @returns {string} key of the current width in ``widths`` (the shown tab) */
    widthKey(){
        const tab = this.currentTab();
        return tab in this.widths ? tab : Object.keys(PANEL_DEFAULT_WIDTHS)[0];
    }

    /** Show the sidebar according to its state (collapsed: only the rail) and its width for the shown tab. */
    apply(){
        this.sidebar.classList.toggle('collapsed', !this.open);
        const width = this.open ? `${this.widths[this.widthKey()]}px` : '';
        this.sidebar.style.width = width;
        this.sidebar.style.flexBasis = width;
        this.onResize?.();
    }

    /** @returns {boolean} whether the sidebar is open */
    isOpen(){
        return this.open;
    }

    /**
     * Open or collapse the sidebar.
     *
     * @param {boolean} open
     */
    setOpen(open){
        this.open = open;
        this.save();
        this.apply();
    }

    /** Open or collapse the sidebar (View menu). */
    toggle(){
        this.setOpen(!this.open);
    }
}
