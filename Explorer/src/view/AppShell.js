/**
 * Copied from EDMEditor (src/view/AppShell.js, commit 45fbae8).
 *
 * Menu bar of the application (after ``AppShell`` of the MuPIF workflow editor webWE).
 *
 * The menus are built from a definition (``label``, ``items``); an item is ``'-'`` (separator) or
 * ``{id, label, shortcut?, enabled?(), checked?()}`` (an option shows a check mark when on). Choosing an item calls
 * ``run(id)``. Menus open on click; while one is open, hovering another title switches to it; a click elsewhere or
 * Escape closes it. Item states are evaluated when a menu opens.
 */

/**
 * @typedef {Object} MenuItemDef
 * @property {string} id - command id passed to run()
 * @property {string} label
 * @property {string} [shortcut] - shown only (the keys are handled by the application)
 * @property {function(): boolean} [enabled]
 * @property {function(): boolean} [checked] - the item is an option; shown with a check mark when on
 */

/**
 * @typedef {Object} MenuDef
 * @property {string} label
 * @property {(MenuItemDef|'-')[]} items
 */

export class AppShell{
    /**
     * @param {HTMLElement} el - container of the menu titles
     * @param {MenuDef[]} menus
     * @param {function(string): void} run - runs a command
     */
    constructor(el, menus, run){
        this.el = el;
        this.menus = menus;
        this.run = run;
        /** Index of the open menu, -1 if none. */
        this.open = -1;
        this.titles = menus.map((menu, i) => {
            const b = Object.assign(document.createElement('button'), {className: 'menu-title', textContent: menu.label});
            b.setAttribute('aria-haspopup', 'true');
            b.addEventListener('click', () => this.open === i ? this.close() : this.show(i));
            b.addEventListener('mouseenter', () => { if(this.open >= 0 && this.open !== i) this.show(i); });
            el.append(b);
            return b;
        });
        this.panel = Object.assign(document.createElement('div'), {className: 'menu-panel'});
        this.panel.setAttribute('role', 'menu');
        this.panel.hidden = true;
        document.body.append(this.panel);
        document.addEventListener('pointerdown', evt => {
            if(this.open >= 0 && !this.panel.contains(evt.target) && !this.el.contains(evt.target)) this.close();
        }, true);
        document.addEventListener('keydown', evt => { if(evt.key === 'Escape' && this.open >= 0) this.close(); });
    }

    /** @param {number} i - open menu i */
    show(i){
        this.open = i;
        this.titles.forEach((t, j) => t.classList.toggle('open', j === i));
        this.panel.replaceChildren();
        for(const item of this.menus[i].items){
            if(item === '-'){ this.panel.append(document.createElement('hr')); continue; }
            const b = Object.assign(document.createElement('button'), {disabled: item.enabled ? !item.enabled() : false});
            b.dataset.command = item.id;
            const checked = item.checked?.() ?? null;
            b.setAttribute('role', checked === null ? 'menuitem' : 'menuitemcheckbox');
            if(checked !== null) b.setAttribute('aria-checked', String(checked));
            b.append(Object.assign(document.createElement('span'), {textContent: `${checked ? '✓ ' : ''}${item.label}`,
                className: checked === null ? '' : 'menu-option'}));
            if(item.shortcut) b.append(Object.assign(document.createElement('kbd'), {textContent: item.shortcut}));
            b.addEventListener('click', () => { this.close(); this.run(item.id); });
            this.panel.append(b);
        }
        const r = this.titles[i].getBoundingClientRect();
        Object.assign(this.panel.style, {left: `${r.left}px`, top: `${r.bottom + 2}px`});
        this.panel.hidden = false;
    }

    /** Close the open menu. */
    close(){
        this.open = -1;
        this.titles.forEach(t => t.classList.remove('open'));
        this.panel.hidden = true;
    }
}
