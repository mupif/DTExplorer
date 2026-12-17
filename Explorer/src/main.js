/**
 * Entry point of DTExplorer in the browser: creates the application and opens the entity the page parameters
 * name.
 *
 * Page parameters (a page linking to or embedding the explorer chooses what it shows):
 *
 * - ``db``, ``type``, ``id``: the entity opened at the start (after signing in); with ``db`` (and ``type``) alone,
 *   the *Open entity* dialog starts with them;
 * - ``depth``: depth of the links read (``max_level``; default ``DEFAULT_DEPTH`` of ``config.js``, ``-1`` all).
 *
 * The MuPIF DB server is not a page parameter: it is ``API_URL`` of ``config.js`` (see there why).
 */
import {App} from './App.js';
import {API_URL, DEFAULT_DEPTH} from './config.js';

/**
 * @param {URLSearchParams} params
 * @returns {{db: ?string, type: ?string, id: ?string, depth: number}} the page parameters
 */
export function pageParameters(params){
    const depth = Number.parseInt(params.get('depth') ?? '', 10);
    return {db: params.get('db'), type: params.get('type'), id: params.get('id'),
        depth: Number.isFinite(depth) ? (depth < 0 ? -1 : depth) : DEFAULT_DEPTH};
}

async function main(){
    const p = pageParameters(new URLSearchParams(location.search));
    const app = new App({apiUrl: new URL(API_URL, location.href).toString(), depth: p.depth});
    // for debugging in the browser console and for the browser test (tests/browser/explorer.mjs)
    globalThis.dtApp = app;
    globalThis.dtModel = app.model;
    globalThis.dtView = app.view;
    app.last = {db: p.db, type: p.type};
    app.view.render({fit: true});
    if(p.db && p.type && p.id) await app.openEntity(p.db, p.type, p.id);
    else await app.openDialog();
    globalThis.dtReady = true;
}

main();
