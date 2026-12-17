/**
 * Browser test of DTExplorer against a running MuPIF DB REST API: real mouse and keyboard input in headless
 * Chromium, driven through the Chrome DevTools Protocol (see cdp.mjs).
 *
 * Needs (environment): ``CHROME`` (see cdp.mjs); ``API_URL`` (e.g. ``http://127.0.0.1:8005/api/``), ``API_USER``,
 * ``API_PASSWORD``; ``EDM_DB``, an EDM database with the schema ``tests/data/dms-schema.json`` holding:
 *
 * - ``BEAMSTATE_ID``: a BeamState with a beam (length, height, cs → rve) and one csState;
 * - ``CLONE_ID``: a clone of that beam (``meta.upstream``) produced by the execution ``EXECUTION_ID``
 *   (``meta.execution``);
 * - the execution record ``EXECUTION_ID``: status Finished, ``EDMMapping`` with the input root ``beam`` (the beam)
 *   and the output root ``out`` (the clone, ``createFrom``), an input with ``EDMPath`` ``beam.length``.
 *
 * The page is served by the test, with its ``config.js`` replaced by one pointing to ``API_URL`` (the API URL is not
 * a page parameter). With ``PAGE_URL`` (e.g. ``http://127.0.0.1:8005/dt_explorer/index.html``, DT Explorer as MuPIF
 * DB serves it) that page is tested instead, with its own ``config.js``. The test only reads. ``SCREENSHOT_DIR=dir`` saves screenshots (light and dark). Exits with a non-zero status when a
 * check fails. Run: ``npm run test:browser`` (from the repository root).
 */
import assert from 'node:assert/strict';
import {serve, launch, errorCheck, cell, part, clickButton, apiRequests} from './cdp.mjs';

const {API_URL, API_USER, API_PASSWORD, EDM_DB, BEAMSTATE_ID, CLONE_ID, EXECUTION_ID, PAGE_URL} = process.env;
if(!API_URL || !API_USER || !API_PASSWORD || !EDM_DB || !BEAMSTATE_ID || !CLONE_ID || !EXECUTION_ID){
    console.error('Set API_URL, API_USER, API_PASSWORD, EDM_DB, BEAMSTATE_ID, CLONE_ID and EXECUTION_ID (see the header of this file).');
    process.exit(2);
}
const E = id => `e|${EDM_DB}|${id}`;
const X = id => `x|${id}`;

/** Type a text into a field (replacing its value). */
async function type(page, selector, text){
    await page.click(selector);
    await page.eval(`document.querySelector(${JSON.stringify(selector)}).select()`);
    await page.send('Input.insertText', {text});
}

/** @returns {string} expression: the node of a key as {state, expanded} (null if not shown) */
const nodeState = key => `(n => n && {state: n.state, expanded: n.expanded})(dtModel.node(${JSON.stringify(key)}))`;

const server = await serve();
const page0 = PAGE_URL ?? `http://127.0.0.1:${server.address().port}/index.html`;
let failed = false;
let browser = null;
try{
    browser = await launch();
    const {page} = browser;
    const checkErrors = errorCheck(page);
    // the deployment's config.js, pointing to the API under test (not for a page served by MuPIF DB: its own)
    if(!PAGE_URL) page.onEvent = (method, params) => {
        if(method !== 'Fetch.requestPaused') return false;
        const body = `export const API_URL = ${JSON.stringify(API_URL)};\nexport const DEFAULT_DEPTH = 2;\n`;
        page.send('Fetch.fulfillRequest', {requestId: params.requestId, responseCode: 200,
            responseHeaders: [{name: 'Content-Type', value: 'text/javascript'}], body: Buffer.from(body).toString('base64')});
        return true;
    };
    if(!PAGE_URL) await page.send('Fetch.enable', {patterns: [{urlPattern: '*/src/config.js'}]});
    await page.send('Network.enable');

    // page parameters: the BeamState at depth 1, after signing in
    await page.send('Page.navigate', {url: `${page0}?db=${EDM_DB}&type=BeamState&id=${BEAMSTATE_ID}&depth=1`});
    await page.until(`!!document.querySelector('.dialog input[name="username"]')`);
    assert.match(await page.eval(`document.querySelector('.dialog').textContent`), new RegExp(`Server: ${API_URL.replace(/[.]/g, '\\.')}`));
    await type(page, '.dialog input[name="username"]', API_USER);
    await type(page, '.dialog input[name="password"]', API_PASSWORD);
    await clickButton(page, '.dialog footer', 'Sign in');
    await page.until(`dtModel.node(${JSON.stringify(E(BEAMSTATE_ID))})?.state === 'loaded' && !!document.querySelector('[model-id="${E(BEAMSTATE_ID)}"]')`);
    const beamId = await page.eval(`dtModel.node(${JSON.stringify(E(BEAMSTATE_ID))}).data.beam`);
    assert.deepEqual(await page.eval(nodeState(E(BEAMSTATE_ID))), {state: 'loaded', expanded: true});
    assert.deepEqual(await page.eval(nodeState(E(beamId))), {state: 'loaded', expanded: false});
    assert.equal(await page.eval('dtModel.nodes.size'), 3);   // BeamState, beam, csState[0]
    assert.equal(await page.eval(`document.getElementById('depth').value`), '1');
    checkErrors();
    console.log('ok - signing in opens the entity of the page parameters to their depth');

    // + of the beam: its links (cs) are read; double click of cs: its rve
    await page.click(part(E(beamId), 'button'));
    await page.until(`dtModel.node(${JSON.stringify(E(beamId))}).expanded`);
    const csId = await page.eval(`dtModel.node(${JSON.stringify(E(beamId))}).data.cs`);
    await page.until(`!!document.querySelector('[model-id="${E(csId)}"]')`);
    const {x, y} = await page.center(part(E(csId), 'title'));
    await page.mouse('mousePressed', x, y);
    await page.mouse('mouseReleased', x, y);
    await page.mouse('mousePressed', x, y, {clickCount: 2});
    await page.mouse('mouseReleased', x, y, {clickCount: 2});
    await page.until(`dtModel.node(${JSON.stringify(E(csId))}).expanded`);
    const rveId = await page.eval(`dtModel.node(${JSON.stringify(E(csId))}).data.rve`);
    assert.ok(await page.eval(`!!dtModel.node(${JSON.stringify(E(rveId))})`));
    // the beam stays where it was (the layout is anchored at the expanded node)
    checkErrors();
    console.log('ok - + and double click expand entities');

    // − of the beam: cs and rve are hidden again
    await page.click(part(E(beamId), 'button'));
    await page.until(`!dtModel.node(${JSON.stringify(E(csId))})`);
    assert.equal(await page.eval(`!!dtModel.node(${JSON.stringify(E(rveId))})`), false);
    assert.deepEqual(await page.eval(nodeState(E(beamId))), {state: 'loaded', expanded: false});
    console.log('ok - − collapses an entity');

    // inspector: the BeamState, its Data tab, an ID link selecting the beam
    await clickButton(page, '#toolbar', 'Fit');
    await page.click(part(E(BEAMSTATE_ID), 'title'));
    await page.until(`document.querySelector('#inspector-head h3')?.textContent === 'BeamState'`);
    assert.equal(await page.eval(`document.querySelector('#inspector-head code').textContent`), BEAMSTATE_ID);
    assert.match(await page.eval(`document.getElementById('metadata-pane').textContent`), new RegExp(`Database${EDM_DB}`));
    await clickButton(page, '.sidebar-tabs', 'Data');
    await page.until(`!document.getElementById('data-pane').hidden && !!document.querySelector('.json-tree .json-link')`);
    await type(page, '.json-search', 'npoint');
    await page.until(`document.querySelector('.json-count').textContent === '1 of 1'`);
    await page.eval(`[...document.querySelectorAll('.json-tree .json-link')].find(a => a.textContent === ${JSON.stringify(JSON.stringify(beamId))}).setAttribute('data-test-link', '')`);
    await page.click('[data-test-link]');
    await page.until(`dtView.selection?.node === ${JSON.stringify(E(beamId))}`);
    assert.equal(await page.eval(`document.querySelector('#inspector-head h3').textContent`), 'Beam');
    checkErrors();
    console.log('ok - the inspector shows metadata and data; an ID in the data selects its node');

    // Open entity: the clone of the beam, chosen from the list of Beams
    await clickButton(page, '#toolbar', 'Open…');
    await page.until(`!!document.querySelector('.dialog select[name="type"] option')`);
    assert.equal(await page.eval(`document.querySelector('.dialog select[name="database"]').value`), EDM_DB);
    await page.eval(`(s => { s.value = 'Beam'; s.dispatchEvent(new Event('change')); })(document.querySelector('.dialog select[name="type"]'))`);
    await page.until(`!!document.querySelector('.entity-item[title="${CLONE_ID}"]')`);
    await page.shot('open-entity');
    await page.click(`.entity-item[title="${CLONE_ID}"]`);
    await clickButton(page, '.dialog footer', 'Open');
    await page.until(`dtModel.roots.has(${JSON.stringify(E(CLONE_ID))}) && dtModel.node(${JSON.stringify(E(CLONE_ID))}).state === 'loaded'`);
    // its upstream (the beam, already shown) → execution → the clone
    assert.ok(await page.eval(`!!dtModel.edge(${JSON.stringify(`i|${E(beamId)}|${X(EXECUTION_ID)}`)})`));
    assert.ok(await page.eval(`!!dtModel.edge(${JSON.stringify(`o|${X(EXECUTION_ID)}|${E(CLONE_ID)}`)})`));
    assert.equal(await page.eval(`dtModel.node(${JSON.stringify(X(EXECUTION_ID))}).state`), 'stub');
    checkErrors();
    console.log('ok - Open entity: the clone with its upstream and execution');

    // the execution: details loaded by its +, inspector with status, roots and inputs
    await page.click(part(X(EXECUTION_ID), 'button'));
    await page.until(`dtModel.node(${JSON.stringify(X(EXECUTION_ID))}).state === 'loaded'`);
    assert.equal(await page.eval(`dtModel.edge(${JSON.stringify(`i|${E(beamId)}|${X(EXECUTION_ID)}`)}).label`), 'beam');
    assert.equal(await page.eval(`dtModel.edge(${JSON.stringify(`o|${X(EXECUTION_ID)}|${E(CLONE_ID)}`)}).label`), 'out');
    await page.click(part(X(EXECUTION_ID), 'title').replace('[joint-selector="title"]', '[joint-selector="body"]'));
    await page.until(`document.querySelector('#inspector-head h3')?.textContent === 'Execution'`);
    await clickButton(page, '.sidebar-tabs', 'Metadata');
    assert.equal(await page.eval(`document.querySelector('#metadata-pane .status-badge').textContent`), 'Finished');
    const pathLink = await page.eval(`[...document.querySelectorAll('#metadata-pane .io-table a')].map(a => a.textContent)`);
    assert.ok(pathLink.includes('beam.length'), JSON.stringify(pathLink));
    await page.shot('execution');
    checkErrors();
    console.log('ok - loading an execution links its EDMMapping roots; the inspector shows it');

    // context menu: Collapse the execution (its edges known from the entities stay)
    const c = await page.center(part(X(EXECUTION_ID), 'body'));
    await page.send('Input.dispatchMouseEvent', {type: 'mousePressed', x: c.x, y: c.y, button: 'right', clickCount: 1});
    await page.send('Input.dispatchMouseEvent', {type: 'mouseReleased', x: c.x, y: c.y, button: 'right', clickCount: 1});
    await page.until(`!!document.querySelector('.context-menu')`);
    await clickButton(page, '.context-menu', 'Collapse');
    await page.until(`!dtModel.node(${JSON.stringify(X(EXECUTION_ID))}).expanded`);
    assert.ok(await page.eval(`!!dtModel.edge(${JSON.stringify(`o|${X(EXECUTION_ID)}|${E(CLONE_ID)}`)})`));
    console.log('ok - the context menu collapses an execution');

    // view: dark theme, minimap, sidebar
    await page.eval(`dtView.select(null)`);
    await page.eval(`dtApp.run('fit')`);
    await page.shot('explorer-light');
    await clickButton(page, '#menus', 'View');
    await clickButton(page, '.menu-panel', 'Dark theme');
    await page.until(`document.documentElement.dataset.theme === 'dark'`);
    await page.shot('explorer-dark');
    await page.eval(`dtApp.run('minimap')`);
    assert.equal(await page.eval(`dtView.minimap.visible`), false);
    await page.eval(`dtApp.run('minimap')`);
    await clickButton(page, '.sidebar-tabs', '»');
    await page.until(`document.getElementById('sidebar').classList.contains('collapsed')`);
    await clickButton(page, '.panel-rail', 'Metadata');
    await page.until(`!document.getElementById('sidebar').classList.contains('collapsed')`);
    await page.eval(`dtApp.run('theme:light')`);
    checkErrors();
    console.log('ok - theme, minimap and sidebar');

    // only reads were sent
    const requests = apiRequests(page, API_URL);
    const writes = requests.filter(r => !r.startsWith('GET ') && r !== 'POST login');
    assert.deepEqual(writes, [], 'requests other than reads');
    assert.ok(requests.includes(`GET executions/${EXECUTION_ID}`));
    console.log(`ok - ${requests.length} requests, all reads`);
}catch(err){
    failed = true;
    console.error('not ok -', err.stack ?? err);
    // what the page said (errors are shown in the status line), and how it looked
    const status = await browser?.page.eval(`document.getElementById('status')?.textContent`).catch(() => null);
    if(status) console.error('  status line:', status);
    await browser?.page.shot('failure').catch(() => {});
}finally{
    browser?.close();
    server.close();
}
process.exit(failed ? 1 : 0);
