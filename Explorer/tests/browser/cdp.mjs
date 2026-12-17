/**
 * Copied from EDMEditor (tests/browser/cdp.mjs, commit 45fbae8); changed: ``Page.onEvent``, the selectors of DTExplorer.
 *
 * Helpers of the browser tests: a static server of the repository, a headless Chromium and a minimal Chrome
 * DevTools Protocol client of its page (no dependencies: Node's ``http`` and global ``WebSocket``, Node 22+).
 *
 * ``CHROME`` (environment) is the path of a Chromium-based browser; ``SCREENSHOT_DIR`` saves screenshots.
 */
import {spawn} from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = process.env.SCREENSHOT_DIR ?? null;

/** MIME types of the served files. */
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png'};

/** @returns {Promise<http.Server>} a static server of the repository on a free port */
export function serve(){
    const server = http.createServer((req, res) => {
        const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if(!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()){ res.writeHead(404); res.end(); return; }
        res.writeHead(200, {'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream'});
        fs.createReadStream(file).pipe(res);
    });
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** A minimal DevTools protocol client of one page. */
export class Page{
    /** @param {string} wsUrl */
    constructor(wsUrl){
        this.ws = new WebSocket(wsUrl);
        this.id = 0;
        this.pending = new Map();
        this.events = [];
        /** Handler of native dialogs (alert, confirm, prompt); they block the page until answered. */
        this.onDialog = null;
        /** Handler of the other events (method, params); returns true when it consumed the event (not kept in
         * ``events``), e.g. ``Fetch.requestPaused`` answered by the test. */
        this.onEvent = null;
        this.ws.onmessage = msg => {
            const data = JSON.parse(msg.data);
            if(data.id && this.pending.has(data.id)){
                const {resolve, reject} = this.pending.get(data.id);
                this.pending.delete(data.id);
                if(data.error) reject(new Error(`${data.error.message} ${data.error.data ?? ''}`));
                else resolve(data.result);
            }else if(data.method === 'Page.javascriptDialogOpening' && this.onDialog) this.onDialog(data.params);
            else if(data.method && !this.onEvent?.(data.method, data.params)) this.events.push(data);
        };
    }
    open(){
        return new Promise((resolve, reject) => { this.ws.onopen = resolve; this.ws.onerror = reject; });
    }
    /** @param {string} method @param {Object} [params] @returns {Promise<Object>} */
    send(method, params = {}){
        const id = ++this.id;
        this.ws.send(JSON.stringify({id, method, params}));
        return new Promise((resolve, reject) => this.pending.set(id, {resolve, reject}));
    }
    /** @param {string} expression - JS evaluated in the page (awaited) @returns {Promise<*>} its value */
    async eval(expression){
        const r = await this.send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
        if(r.exceptionDetails) throw new Error(`${expression}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
        return r.result.value;
    }
    /**
     * Wait until an expression is truthy, then let the page settle (the inspector is rebuilt at the next turn of
     * the event loop after a change: an element clicked before that would be replaced).
     */
    async until(expression, timeout = 5000){
        const end = Date.now() + timeout;
        while(Date.now() < end){
            if(await this.eval(expression)){
                await this.eval('new Promise(r => setTimeout(r, 50))');
                return;
            }
            await new Promise(r => setTimeout(r, 50));
        }
        throw new Error(`Timed out waiting for ${expression}`);
    }
    /** @param {string} selector @returns {Promise<{x: number, y: number}>} center of an element */
    async center(selector){
        const c = await this.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)});
            if(!e) return null; const r = e.getBoundingClientRect(); return {x: r.x + r.width / 2, y: r.y + r.height / 2}; })()`);
        assert.ok(c, `no element ${selector}`);
        return c;
    }
    mouse(type, x, y, extra = {}){
        return this.send('Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount: 1, ...extra});
    }
    async click(selector, extra = {}){
        const {x, y} = await this.center(selector);
        await this.mouse('mousePressed', x, y, extra);
        await this.mouse('mouseReleased', x, y, extra);
    }
    /** Drag with intermediate moves (JointJS needs them to start a link). */
    async drag(from, to){
        const a = await this.center(from), b = await this.center(to);
        await this.mouse('mousePressed', a.x, a.y);
        for(let i = 1; i <= 10; i++) await this.mouse('mouseMoved', a.x + (b.x - a.x) * i / 10, a.y + (b.y - a.y) * i / 10);
        await this.mouse('mouseReleased', b.x, b.y);
    }
    async key(key, code, keyCode, modifiers = 0){
        await this.send('Input.dispatchKeyEvent', {type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, modifiers});
        await this.send('Input.dispatchKeyEvent', {type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, modifiers});
    }
    async shot(name){
        if(!SHOTS) return;
        // without a passing status message (they would date the screenshots of the documentation)
        await this.eval(`document.getElementById('status')?.classList.remove('visible')`);
        await this.eval('new Promise(r => setTimeout(r, 250))');
        const {data} = await this.send('Page.captureScreenshot', {format: 'png'});
        fs.mkdirSync(SHOTS, {recursive: true});
        fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
    }
}

/**
 * Start the browser and connect to its page.
 *
 * @returns {Promise<{page: Page, close: function(): void}>}
 */
export async function launch(){
    const CHROME = process.env.CHROME;
    if(!CHROME){
        console.error('Set CHROME to the path of a Chromium-based browser (e.g. chrome-headless-shell).');
        process.exit(2);
    }
    const chrome = spawn(CHROME, ['--headless', '--no-sandbox', '--remote-debugging-port=0', '--window-size=1400,820',
        '--hide-scrollbars', 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
    const wsBrowser = await new Promise((resolve, reject) => {
        let err = '';
        chrome.stderr.on('data', d => {
            err += d;
            const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
            if(m) resolve(m[1]);
        });
        chrome.on('exit', code => reject(new Error(`browser exited (${code}): ${err}`)));
    });
    const list = await (await fetch(new URL('/json/list', wsBrowser.replace('ws:', 'http:')))).json();
    const page = new Page(list.find(t => t.type === 'page').webSocketDebuggerUrl);
    await page.open();
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', {width: 1400, height: 820, deviceScaleFactor: 1, mobile: false});
    return {page, close: () => chrome.kill()};
}

/**
 * Collect uncaught exceptions of the page and fail if there are any.
 *
 * @param {Page} page
 * @returns {function(): void} the check
 */
export function errorCheck(page){
    const errors = [];
    return () => {
        // only the exception events are consumed; others (e.g. network) stay for the test
        for(const e of page.events.filter(e => e.method === 'Runtime.exceptionThrown'))
            errors.push(e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text);
        page.events = page.events.filter(e => e.method !== 'Runtime.exceptionThrown');
        assert.deepEqual(errors, [], 'errors in the page');
    };
}

/** Selectors of the canvas: the cell of a node (by its key), a part of it, an edge. */
export const cell = key => `[model-id="${key}"]`;
export const part = (key, selector) => `${cell(key)} [joint-selector="${selector}"]`;

/**
 * Click a button by its text.
 *
 * @param {Page} page
 * @param {string} scope - selector of the element containing the button
 * @param {string} text - exact text of the button
 */
export async function clickButton(page, scope, text){
    const found = await page.eval(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope + ' button')})]
        .find(b => b.textContent === ${JSON.stringify(text)} && !b.disabled); if(b) b.setAttribute('data-test-click', ''); return !!b; })()`);
    assert.ok(found, `no enabled button "${text}" in ${scope}`);
    await page.click('[data-test-click]');
    await page.eval(`document.querySelector('[data-test-click]')?.removeAttribute('data-test-click')`);
}

/**
 * Paths of the API requests sent by the page since the last call (``Network.enable`` must be on).
 *
 * @param {Page} page
 * @param {string} apiUrl
 * @returns {string[]} e.g. ``GET EDM/db/schema``
 */
export function apiRequests(page, apiUrl){
    const out = [];
    page.events = page.events.filter(e => {
        if(e.method !== 'Network.requestWillBeSent') return true;
        const {url, method} = e.params.request;
        if(url.startsWith(apiUrl) && method !== 'OPTIONS') out.push(`${method} ${decodeURIComponent(url.slice(apiUrl.length).split('?')[0])}`);
        return false;
    });
    return out;
}
