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
 *   and the output root ``out`` (the clone, ``createFrom``), an input with ``EDMPath`` ``beam.length``;
 * - 7 more executions using the beam as input (8 in all) and 1 using the BeamState;
 * - ``MATERIAL_ID``: a MaterialRecord whose stored ``meta.parent`` is the BeamState.
 *
 * The page is served by the test, with its ``config.js`` replaced by one pointing to ``API_URL`` (the API URL is not
 * a page parameter). With ``PAGE_URL`` (e.g. ``http://127.0.0.1:8005/dt_explorer/index.html``, DT Explorer as MuPIF
 * DB serves it) that page is tested instead, with its own ``config.js``. The test only reads. ``SCREENSHOT_DIR=dir`` saves screenshots (light and dark). Exits with a non-zero status when a
 * check fails. Run: ``npm run test:browser`` (from the repository root).
 */
import assert from 'node:assert/strict';
import {serve, launch, errorCheck, cell, part, clickButton, apiRequests} from './cdp.mjs';

const {API_URL, API_USER, API_PASSWORD, EDM_DB, BEAMSTATE_ID, CLONE_ID, EXECUTION_ID, MATERIAL_ID, PAGE_URL} = process.env;
if(!API_URL || !API_USER || !API_PASSWORD || !EDM_DB || !BEAMSTATE_ID || !CLONE_ID || !EXECUTION_ID || !MATERIAL_ID){
    console.error('Set API_URL, API_USER, API_PASSWORD, EDM_DB, BEAMSTATE_ID, CLONE_ID, EXECUTION_ID and MATERIAL_ID (see the header of this file).');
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

/** Right click on an element and wait for the context menu; returns the labels of its items. */
async function contextMenu(page, selector){
    const {x, y} = await page.center(selector);
    await page.send('Input.dispatchMouseEvent', {type: 'mousePressed', x, y, button: 'right', clickCount: 1});
    await page.send('Input.dispatchMouseEvent', {type: 'mouseReleased', x, y, button: 'right', clickCount: 1});
    await page.until(`!!document.querySelector('.context-menu')`);
    return page.eval(`[...document.querySelectorAll('.context-menu button')].map(b => b.textContent)`);
}

/** Rows of the list of a group of executions in the inspector. */
const listRows = `document.querySelectorAll('#metadata-pane .io-table.consumers tbody tr').length`;
const pagerText = `document.querySelector('#metadata-pane .pager span')?.textContent`;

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
        // small limits, so that the executions of the beam are grouped and listed on several pages
        const body = `export const API_URL = ${JSON.stringify(API_URL)};\nexport const DEFAULT_DEPTH = 2;\n` +
            'export const DEFAULT_ENTITY = null;\nexport const CONSUMERS_SHOWN_DIRECTLY = 2;\nexport const CONSUMERS_PAGE_SIZE = 3;\n';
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

    // − of the beam: it is unloaded (a stub again, as in the interactive browser); cs keeps its link to rve, the
    // BeamState its link to the beam; + reads it again
    await page.click(part(E(beamId), 'button'));
    await page.until(`dtModel.node(${JSON.stringify(E(beamId))}).state === 'stub'`);
    assert.equal(await page.eval(`!!dtModel.edge(${JSON.stringify(`l|${E(beamId)}|cs|`)})`), false);
    assert.ok(await page.eval(`!!dtModel.node(${JSON.stringify(E(csId))}) && !!dtModel.node(${JSON.stringify(E(rveId))})`));
    assert.ok(await page.eval(`!!dtModel.edge(${JSON.stringify(`l|${E(BEAMSTATE_ID)}|beam|`)})`));
    await page.click(part(E(beamId), 'button'));
    await page.until(`dtModel.node(${JSON.stringify(E(beamId))}).state === 'loaded' && !!dtModel.edge(${JSON.stringify(`l|${E(beamId)}|cs|`)})`);
    console.log('ok - − unloads an entity, + reads it again');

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
    assert.equal(await page.eval('dtView.paper.scale().sx'), 1.5);   // centred and zoomed, as the interactive browser
    checkErrors();
    console.log('ok - the inspector shows metadata and data; an ID in the data selects its node');

    // Used by of the BeamState: ➡ Find executions draws its one execution (with workflow and status)
    await clickButton(page, '#toolbar', 'Fit');
    await page.click(part(E(BEAMSTATE_ID), 'title'));
    await clickButton(page, '.sidebar-tabs', 'Metadata');
    await page.until(`document.querySelector('#inspector-head h3')?.textContent === 'BeamState'`);
    await clickButton(page, '#metadata-pane', '➡ Find executions');
    await page.until(`dtModel.node(${JSON.stringify(E(BEAMSTATE_ID))}).consumers?.total === 1`);
    const stateUser = await page.eval(`dtModel.consumersShown(${JSON.stringify(E(BEAMSTATE_ID))})[0]`);
    assert.equal(stateUser.state, 'stub');
    assert.equal(stateUser.preview.WorkflowID, 'state-check');
    assert.equal(await page.eval(`dtView.graph.getCell(${JSON.stringify(X(stateUser.id))}).attr('title/text')`), '⚙ state-check v1');
    await page.until(`document.getElementById('metadata-pane').textContent.includes('1 execution')`);
    console.log('ok - Find executions: few executions are drawn as nodes');

    // the beam is used by 8 executions: more than CONSUMERS_SHOWN_DIRECTLY are grouped and listed page by page
    const limits = await page.eval(`({shown: dtConfig.CONSUMERS_SHOWN_DIRECTLY, page: dtConfig.CONSUMERS_PAGE_SIZE})`);
    const items = await contextMenu(page, part(E(beamId), 'title'));
    assert.ok(items.includes('Find executions using this entity'), JSON.stringify(items));
    await clickButton(page, '.context-menu', 'Find executions using this entity');
    await page.until(`dtModel.node(${JSON.stringify(E(beamId))}).consumers?.total === 8`);
    const G = `g|${EDM_DB}|${beamId}`;
    if(8 > limits.shown){
        assert.ok(await page.eval(`!!dtModel.node(${JSON.stringify(G)}) && !!dtModel.edge(${JSON.stringify(`u|${E(beamId)}|${G}`)})`));
        assert.equal(await page.eval(`dtModel.consumersShown(${JSON.stringify(E(beamId))}).length`), 0);
        assert.equal(await page.eval(`dtView.graph.getCell(${JSON.stringify(G)}).attr('title/text')`), '⚙ 8 executions');
        // Used by of the beam: Show list selects the group
        await page.until(`[...document.querySelectorAll('#metadata-pane a')].some(a => a.textContent === 'Show list')`);
        await page.eval(`[...document.querySelectorAll('#metadata-pane a')].find(a => a.textContent === 'Show list').click()`);
        await page.until(`dtView.selection?.node === ${JSON.stringify(G)} && ${listRows} === ${Math.min(8, limits.page)}`);
        const pages = Math.ceil(8 / limits.page);
        assert.equal(await page.eval(pagerText), `Page 1 / ${pages}`);
        await page.shot('group-list');
        await clickButton(page, '#metadata-pane', 'Next ›');
        await page.until(`${pagerText} === 'Page 2 / ${pages}'`);
        await page.eval(`document.querySelector('#metadata-pane .io-table.consumers tbody tr button').setAttribute('data-test-add', '')`);
        await page.click('[data-test-add]');
        await page.until(`dtModel.consumersShown(${JSON.stringify(E(beamId))}).length === 1 && ${pagerText} === 'Page 2 / ${pages}' && document.querySelectorAll('#metadata-pane .io-table.consumers td .muted').length >= 1`);
        assert.equal(await page.eval(`dtView.graph.getCell(${JSON.stringify(G)}).attr('subtitle/text')`), 'use this entity (1 in graph)');
        await clickButton(page, '#metadata-pane', '+ Add this page');
        await page.until(`dtModel.consumersShown(${JSON.stringify(E(beamId))}).length === ${Math.min(limits.page, 8 - limits.page)}`);
        console.log('ok - many executions: a group node, its list page by page, Add and Add this page');
    }else{
        assert.equal(await page.eval(`dtModel.consumersShown(${JSON.stringify(E(beamId))}).length`), 8);
        console.log('ok - Find executions: the 8 executions using the beam are drawn as nodes (deployed limits)');
    }
    checkErrors();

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

    // Open entity by a typed ID: a material whose stored parent is the BeamState ("belongs to")
    await clickButton(page, '#toolbar', 'Open…');
    await page.until(`!!document.querySelector('.dialog select[name="type"] option')`);
    await page.eval(`(s => { s.value = 'MaterialRecord'; s.dispatchEvent(new Event('change')); })(document.querySelector('.dialog select[name="type"]'))`);
    await type(page, '.dialog input[name="entityId"]', MATERIAL_ID);
    await clickButton(page, '.dialog footer', 'Open');
    await page.until(`dtModel.node(${JSON.stringify(E(MATERIAL_ID))})?.state === 'loaded'`);
    const parentEdge = await page.eval(`dtModel.edge(${JSON.stringify(`p|${E(MATERIAL_ID)}|${E(BEAMSTATE_ID)}`)})?.label`);
    assert.equal(parentEdge, 'belongs to');
    await page.until(`document.getElementById('metadata-pane').textContent.includes('Parent${BEAMSTATE_ID}')`);
    checkErrors();
    console.log('ok - an entity with a stored parent: "belongs to"; Open entity by a typed ID');

    // the execution: details loaded by its +, inspector with status, roots and inputs (centred first, as a user
    // would bring it into view)
    await page.eval(`dtView.center(${JSON.stringify(X(EXECUTION_ID))})`);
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

    // context menu of a loaded execution: no Collapse (as in the interactive browser), no +
    const execItems = await contextMenu(page, part(X(EXECUTION_ID), 'body'));
    assert.ok(execItems.includes('Inspect') && !execItems.some(t => t.includes('Collapse')), JSON.stringify(execItems));
    await page.key('Escape', 'Escape', 27);
    assert.equal(await page.eval(`!!document.querySelector('[model-id="${X(EXECUTION_ID)}"] [joint-selector="button"]')`), false);
    console.log('ok - executions are not collapsed');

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
