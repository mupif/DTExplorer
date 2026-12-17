/**
 * Tests of the parts of the inspector without DOM: the JSON search (src/view/JsonTree.js), the dates and
 * durations of executions (src/view/Inspector.js) and the requests of src/api/ExplorerApi.js.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {searchJson, scalarText} from '../src/view/JsonTree.js';
import {parseServerDate, formatDate, formatDuration} from '../src/view/Inspector.js';
import {MupifDbClient} from '../src/api/MupifDbClient.js';
import {ExplorerApi} from '../src/api/ExplorerApi.js';

test('searchJson: keys and scalar values, case ignored, in document order', () => {
    const doc = {meta: {id: 'B1', type: 'Beam'}, length: {value: 2, unit: 'm'}, list: ['beam', 3]};
    assert.deepEqual(searchJson(doc, 'beam'), [
        {path: ['meta', 'type'], on: 'value'},
        {path: ['list', 0], on: 'value'},
    ]);
    assert.deepEqual(searchJson(doc, 'UNIT'), [{path: ['length', 'unit'], on: 'key'}]);
    assert.deepEqual(searchJson(doc, 'Meta').map(m => m.path), [['meta']]);
    assert.deepEqual(searchJson(doc, '2').map(m => m.path), [['length', 'value']]);
    assert.deepEqual(searchJson(doc, '  '), []);
    assert.deepEqual(searchJson(null, 'null'), [{path: [], on: 'value'}]);
});

test('scalarText', () => {
    assert.equal(scalarText('a'), '"a"');
    assert.equal(scalarText(1.5), '1.5');
    assert.equal(scalarText(null), 'null');
    assert.equal(scalarText(false), 'false');
});

test('dates and durations of executions', () => {
    const a = parseServerDate('2026-09-24T14:22:12.594780');
    const b = parseServerDate('2026-09-24T15:24:17.100000');
    assert.equal(formatDuration(b - a), '1 h 2 min 5 s');
    assert.equal(formatDuration(180000), '3 min 0 s');
    assert.equal(formatDuration(12400), '12 s');
    assert.equal(parseServerDate(''), null);
    assert.equal(parseServerDate('not a date'), null);
    assert.equal(formatDate('2026-09-24T14:22:12.594780'), '2026-09-24 14:22:12');
    assert.equal(formatDate('2026-09-24T14:22:12.5+00:00'), '2026-09-24 14:22:12');
    assert.equal(formatDate(null), '');
});

/** A fake API answering the requests of ExplorerApi (logged in from the start). */
function fakeApi(){
    const calls = [];
    const json = body => new Response(JSON.stringify(body), {status: 200, headers: {'Content-Type': 'application/json'}});
    const fetch = async (url, init = {}) => {
        const u = new URL(url);
        const path = decodeURIComponent(u.pathname.replace(/^\/api\//, ''));
        calls.push(`${init.method ?? 'GET'} ${path}${u.search}`);
        if(path === 'login') return json({access_token: 't', expires_at: '2999-01-01T00:00:00+00:00'});
        if(path === 'EDM/') return json(['dms0']);
        if(path === 'EDM/dms0/schema') return json({Beam: {length: {unit: 'm'}, cs: {link: 'CrossSection'}}, CrossSection: {}});
        if(path === 'EDM/dms0/Beam') return json({collection: [{id: 'b1'}], pagination: {page: 1, pageSize: 20, totalCount: 1}});
        if(path === 'EDM/dms0/Beam/b 1') return json({meta: {id: 'b 1', type: 'Beam'}});
        if(path === 'executions/x1') return json({entity: {WorkflowID: 'wf'}});
        if(path === 'executions/x2') return json({entity: {WorkflowID: 'wf2'}});
        if(path === 'EDM/dms0/Beam/b1/executions_using_entity')
            return json({collection: ['x2', 'x1'], pagination: {page: Number(u.searchParams.get('page')), pageSize: 2, totalCount: 5}});
        return new Response('{"detail": "Not Found"}', {status: 404});
    };
    return {fetch, calls};
}

test('ExplorerApi: schema read once, entity with depth, execution record', async () => {
    const api = fakeApi();
    const client = new MupifDbClient('http://h/api/', {fetch: api.fetch});
    await client.login('a@b', 'pw');
    const x = new ExplorerApi(client);
    assert.equal(x.schemaIfLoaded('dms0'), null);
    const [s1, s2] = await Promise.all([x.schema('dms0'), x.schema('dms0')]);
    assert.equal(s1, s2);
    assert.equal(x.schemaIfLoaded('dms0'), s1);
    assert.equal(s1.types.get('Beam').get('cs').link, 'CrossSection');
    assert.deepEqual(await x.listDatabases(), ['dms0']);
    assert.equal((await x.listEntities('dms0', 'Beam', 2, 10)).collection[0].id, 'b1');
    assert.equal((await x.getEntity('dms0', 'Beam', 'b 1', 2)).meta.id, 'b 1');
    assert.deepEqual(await x.getExecution('x1'), {WorkflowID: 'wf'});
    assert.deepEqual(api.calls.filter(c => !c.startsWith('POST login')), [
        'GET EDM/dms0/schema',
        'GET EDM/',
        'GET EDM/dms0/Beam?page=2&pageSize=10',
        'GET EDM/dms0/Beam/b 1?max_level=2&tracking=false&meta=true',
        'GET executions/x1',
    ]);
    await assert.rejects(x.schema('nope'), {status: 404});
    assert.equal(x.schemas.has('nope'), false);   // tried again next time
});

test('ExplorerApi: execution records kept; executions using an entity', async () => {
    const api = fakeApi();
    const client = new MupifDbClient('http://h/api/', {fetch: api.fetch});
    await client.login('a@b', 'pw');
    const x = new ExplorerApi(client);
    assert.equal(x.cachedExecution('x1'), null);
    await x.getExecution('x1');
    await x.getExecution('x1');
    assert.deepEqual(x.cachedExecution('x1'), {WorkflowID: 'wf'});
    const page = await x.executionsUsingEntity('dms0', 'Beam', 'b1', 2, 2);
    assert.deepEqual(page, {collection: ['x2', 'x1'], pagination: {page: 2, pageSize: 2, totalCount: 5}});
    // records of a page: read once, those failing left out
    const records = await x.getExecutions([...page.collection, 'gone']);
    assert.deepEqual([...records.keys()], ['x2', 'x1']);
    assert.deepEqual(api.calls.filter(c => c.startsWith('GET executions')), ['GET executions/x1', 'GET executions/x2', 'GET executions/gone']);
    assert.ok(api.calls.includes('GET EDM/dms0/Beam/b1/executions_using_entity?page=2&pageSize=2'));
});
