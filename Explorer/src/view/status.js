/**
 * Copied from EDMEditor (src/view/status.js, commit 45fbae8).
 *
 * Short messages at the bottom of the window (confirmations and errors).
 */

let timer = null;

/**
 * Show a message for a few seconds.
 *
 * @param {string} text
 * @param {Object} [options]
 * @param {boolean} [options.error=false] - show as an error (and longer)
 */
export function showStatus(text, {error = false} = {}){
    const el = document.getElementById('status');
    el.textContent = text;
    el.classList.toggle('error', error);
    el.classList.add('visible');
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove('visible'), error ? 8000 : 3000);
}
