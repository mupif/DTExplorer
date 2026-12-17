/**
 * Copied from EDMEditor (src/view/Dialogs.js, commit 45fbae8).
 *
 * Modal dialogs: a generic one, and those of MuPIF DB (connect and choose a database, review before saving).
 */

/**
 * @typedef {Object} DialogButton
 * @property {string} label
 * @property {*} value - resolved when chosen
 * @property {boolean} [primary] - default action (Enter in a field)
 * @property {boolean} [danger]
 */

/**
 * @param {string} tag
 * @param {Object} [props]
 * @param {...(Node|string)} children
 * @returns {HTMLElement}
 */
export function h(tag, props = {}, ...children){
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children);
    return el;
}

/**
 * Open a modal dialog.
 *
 * @param {Object} options
 * @param {string} options.title
 * @param {HTMLElement} options.body
 * @param {DialogButton[]} options.buttons
 * @param {function(*): (boolean|Promise<boolean>)} [options.onChoose] - called with a chosen value before closing;
 *     return false to keep the dialog open (e.g. after showing an error in it)
 * @returns {Promise<*>} the value of the chosen button; null if closed (Escape, Cancel)
 */
export function openDialog({title, body, buttons, onChoose = null}){
    return new Promise(resolve => {
        const overlay = h('div', {className: 'dialog-overlay'});
        const footer = h('footer');
        const dialog = h('div', {className: 'dialog', role: 'dialog'}, h('h2', {textContent: title}), body, footer);
        dialog.setAttribute('aria-modal', 'true');
        const close = value => { overlay.remove(); resolve(value); };
        const choose = async value => {
            if(value !== null && onChoose){
                for(const b of footer.querySelectorAll('button')) b.disabled = true;
                let ok = false;
                try{ ok = await onChoose(value); }finally{ for(const b of footer.querySelectorAll('button')) b.disabled = false; }
                if(ok === false) return;
            }
            close(value);
        };
        for(const b of buttons){
            const button = h('button', {textContent: b.label, className: b.primary ? 'primary' : (b.danger ? 'danger' : '')});
            button.dataset.value = String(b.value);
            button.addEventListener('click', () => choose(b.value));
            footer.append(button);
        }
        overlay.addEventListener('keydown', evt => {
            if(evt.key === 'Escape'){ evt.stopPropagation(); close(null); }
            if(evt.key === 'Enter' && evt.target.matches('input')){
                const primary = buttons.find(b => b.primary);
                if(primary){ evt.preventDefault(); choose(primary.value); }
            }
        });
        overlay.append(dialog);
        document.body.append(overlay);
        (dialog.querySelector('input, select') ?? footer.querySelector('.primary'))?.focus();
    });
}

/**
 * A labelled input for dialogs.
 *
 * @param {string} label
 * @param {Object} props - properties of the input (type, value, name, ...)
 * @returns {{row: HTMLElement, input: HTMLInputElement}}
 */
export function field(label, props){
    const input = h('input', {type: 'text', ...props});
    return {row: h('label', {className: 'dialog-field'}, h('span', {textContent: label}), input), input};
}
