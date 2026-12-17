/**
 * Copied from EDMEditor (src/view/ContextMenu.js, commit 45fbae8).
 *
 * A context menu: a floating list of actions at the pointer, closed by a choice, a click elsewhere or Escape.
 */

/**
 * @typedef {Object} MenuItem
 * @property {string} label
 * @property {function(): void} action
 * @property {boolean} [disabled]
 * @property {boolean} [danger] - shown as a destructive action
 * @property {boolean} [separator] - a line above the item
 */

/** The open menu, if any. @type {?HTMLElement} */
let openMenu = null;

/** Close the open menu. */
export function closeContextMenu(){
    openMenu?.remove();
    openMenu = null;
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
}

/** @param {PointerEvent} evt */
function onOutside(evt){
    if(openMenu && !openMenu.contains(evt.target)) closeContextMenu();
}

/** @param {KeyboardEvent} evt */
function onKey(evt){
    if(evt.key === 'Escape') closeContextMenu();
}

/**
 * Open a menu at a point of the window.
 *
 * @param {MenuItem[]} items
 * @param {number} clientX
 * @param {number} clientY
 * @param {function(Error): void} [onError] - called if an action throws
 */
export function openContextMenu(items, clientX, clientY, onError = null){
    closeContextMenu();
    const menu = document.createElement('div');
    menu.className = 'context-menu';
    menu.setAttribute('role', 'menu');
    for(const item of items){
        if(item.separator) menu.append(Object.assign(document.createElement('hr')));
        const b = Object.assign(document.createElement('button'), {textContent: item.label, disabled: !!item.disabled});
        b.setAttribute('role', 'menuitem');
        if(item.danger) b.classList.add('danger');
        b.addEventListener('click', () => {
            closeContextMenu();
            try{ item.action(); }catch(err){ onError?.(err); }
        });
        menu.append(b);
    }
    document.body.append(menu);
    // keep the menu inside the window
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(clientX, window.innerWidth - r.width - 4)}px`;
    menu.style.top = `${Math.min(clientY, window.innerHeight - r.height - 4)}px`;
    openMenu = menu;
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    menu.querySelector('button:not(:disabled)')?.focus();
}
