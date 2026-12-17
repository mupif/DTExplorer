/**
 * Entry point of the explorer in the browser: creates the application and opens the entity the page parameters
 * name (see ``params.js``), else the configured default one, else the *Open entity* dialog.
 */
import {App} from './App.js';
import * as config from './config.js';
import {pageParameters, startEntity} from './params.js';

const {API_URL, DEFAULT_DEPTH, DEFAULT_ENTITY} = config;

async function main(){
    const p = pageParameters(new URLSearchParams(location.search), DEFAULT_DEPTH);
    const app = new App({apiUrl: new URL(API_URL, location.href).toString(), depth: p.depth});
    // for debugging in the browser console and for the browser test (tests/browser/explorer.mjs)
    globalThis.dtApp = app;
    globalThis.dtModel = app.model;
    globalThis.dtView = app.view;
    globalThis.dtConfig = config;
    app.last = {db: p.db, type: p.type};
    app.view.render({fit: true});
    const start = startEntity(p, DEFAULT_ENTITY);
    if(start) await app.openEntity(start.db, start.type, start.id);
    else await app.openDialog();
    globalThis.dtReady = true;
}

main();
