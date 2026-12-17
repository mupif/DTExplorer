/**
 * Tests of what nodes show (src/view/describe.js) and of the layout (src/graph/Layout.js).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readJSON, loadUmd} from './helpers.js';
import {Schema} from '../src/model/Schema.js';
import {GraphModel, entityKey, executionKey} from '../src/graph/GraphModel.js';
import {describeNode, measureNode, estimateTextWidth, BOX, HEX} from '../src/view/describe.js';
import {layoutGraph} from '../src/graph/Layout.js';

const schema = Schema.fromJSON(readJSON('tests/data/dms-schema.json'));
const dagre = loadUmd('lib/dagre/dagre.min.js');
const DB = 'dms0';
const K = id => entityKey(DB, id);

/** A graph: beam b1 → cs1 → rve1 (two materials), b2 derived from b1 by execution ex1 (loaded). */
function graph(){
    const g = new GraphModel();
    g.mergeEntity(DB, schema, {
        meta: {id: 'b1', type: 'Beam'}, length: {value: 2.000000123, unit: 'm'}, extra: 'x',
        cs: {meta: {id: 'cs1', type: 'CrossSection'}, rve: {meta: {id: 'rve1', type: 'ConcreteRVE'},
            materials: ['m1', 'm2'], ct: null}},
    }, {depth: -1, root: true});
    g.mergeEntity(DB, schema, {meta: {id: 'b2', type: 'Beam', upstream: 'b1', execution: 'ex1'}}, {root: true});
    g.mergeExecution('ex1', {WorkflowID: 'wf', WorkflowVersion: 3, Status: 'Finished', EDMMapping: []});
    return g;
}

const sizesOf = g => new Map([...g.nodes].map(([k, n]) => [k, measureNode(n, describeNode(n, schema), estimateTextWidth)]));

test('rows of a loaded entity: schema order, values rounded and cut, links with their counts', () => {
    const g = graph();
    const d = describeNode(g.node(K('b1')), schema);
    assert.equal(d.title, 'Beam');
    assert.equal(d.subtitle, 'b1');
    assert.deepEqual(d.rows.map(r => r.text), ['cs → CrossSection', 'length: 2 m', 'extra: "x"']);
    assert.equal(d.rows[0].link, 'CrossSection');
    assert.equal(d.rows[0].full, 'cs1');
    assert.equal(d.values, 2);
    const rve = describeNode(g.node(K('rve1')), schema);
    assert.deepEqual(rve.rows.map(r => r.text), ['ct: —', 'materials[2] → MaterialRecord']);
    assert.equal(rve.rows[1].full, 'm1, m2');
});

test('long values are cut on the canvas, whole in the tooltip', () => {
    const g = new GraphModel();
    const text = 'a'.repeat(100);
    g.mergeEntity(DB, schema, {meta: {id: 'c1', type: 'CTScan'}, id: {value: text}}, {root: true});
    const row = describeNode(g.node(K('c1')), schema).rows[0];
    assert.equal(row.text.length, 'id: '.length + BOX.VALUE_CHARS);
    assert.equal(row.full, text);
});

test('folded: links and one summary row', () => {
    const d = describeNode(graph().node(K('b1')), schema, {folded: true});
    assert.deepEqual(d.rows.map(r => r.text), ['cs → CrossSection', '… 2 values']);
    assert.deepEqual(d.rows[1].hidden, ['length', 'extra']);
});

test('stubs and executions', () => {
    const g = graph();
    const stub = describeNode(g.node(K('m1')), schema);
    assert.deepEqual([stub.title, stub.subtitle, stub.rows.length], ['MaterialRecord', 'm1', 0]);
    assert.equal(measureNode(g.node(K('m1')), stub, estimateTextWidth).h, BOX.HEADER_H);
    const x = describeNode(g.node(executionKey('ex1')), schema);
    assert.deepEqual([x.title, x.subtitle], ['⚙ wf v3', 'Finished']);
    assert.equal(measureNode(g.node(executionKey('ex1')), x, estimateTextWidth).h, HEX.H);
    const g2 = new GraphModel();
    g2.mergeEntity(DB, schema, {meta: {id: 'b', type: 'Beam', execution: '0123456789abcdef01234567'}}, {root: true});
    const stubX = describeNode(g2.node(executionKey('0123456789abcdef01234567')), schema);
    assert.deepEqual([stubX.title, stubX.subtitle], ['⚙ Execution', '…01234567']);
});

test('sizes: grid multiples, wide enough for the texts', () => {
    const g = graph();
    for(const [key, s] of sizesOf(g)){
        assert.equal(s.w % BOX.GRID, 0, key);
        const d = describeNode(g.node(key), schema);
        for(const r of d.rows) assert.ok(s.w >= estimateTextWidth(r.text, BOX.FONT, false) + 2 * BOX.PAD, `${key}: ${r.text}`);
    }
});

test('layout: left to right along the edges', () => {
    const g = graph();
    const pos = layoutGraph(g, sizesOf(g), new Map(), dagre);
    assert.equal(pos.size, g.nodes.size);
    for(const e of g.edges.values()) assert.ok(pos.get(e.source).x < pos.get(e.target).x, e.key);
    for(const p of pos.values()) assert.ok(p.x % BOX.GRID === 0 && p.y % BOX.GRID === 0);
});

test('layout: moved nodes keep their place, the anchor stays, the rest follows it', () => {
    const g = graph();
    const sizes = sizesOf(g);
    const first = layoutGraph(g, sizes, new Map(), dagre);
    const moved = new Map(first);
    moved.set(K('rve1'), {x: 5000, y: 5000});
    moved.set(K('b1'), {x: first.get(K('b1')).x + 300, y: first.get(K('b1')).y + 100});
    const next = layoutGraph(g, sizes, moved, dagre, {keep: new Set([K('rve1')]), anchor: K('b1')});
    assert.deepEqual(next.get(K('rve1')), {x: 5000, y: 5000});
    assert.deepEqual(next.get(K('b1')), moved.get(K('b1')));
    assert.deepEqual(next.get(K('cs1')), {x: first.get(K('cs1')).x + 300, y: first.get(K('cs1')).y + 100});
});

test('edge styles: links with a diamond at the container, belongs to purple dashed, derived dashed', async () => {
    const {edgeStyle, COLORS} = await import('../src/view/Shapes.js');
    assert.equal(edgeStyle('link').sourceMarker.type, 'path');
    assert.equal(edgeStyle('link').targetMarker, null);
    assert.equal(edgeStyle('parent').color, COLORS.parent);
    assert.ok(edgeStyle('parent').dash && edgeStyle('derived').dash && edgeStyle('uses').dash);
    assert.equal(edgeStyle('input').dash, null);
    assert.equal(edgeStyle('output').color, COLORS.process);
});

test('groups of executions and execution stubs with a preview', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, {meta: {id: 'b1', type: 'Beam'}}, {root: true});
    g.mergeConsumers(K('b1'), [], 25, {grouped: true});
    const group = [...g.nodes.values()].find(n => n.kind === 'group');
    assert.deepEqual([describeNode(group, schema).title, describeNode(group, schema).subtitle], ['⚙ 25 executions', 'use this entity']);
    assert.equal(describeNode(group, schema, {shown: 3}).subtitle, 'use this entity (3 in graph)');
    assert.equal(measureNode(group, describeNode(group, schema), estimateTextWidth).h, HEX.H);
    g.addConsumers(K('b1'), ['x1'], new Map([['x1', {WorkflowID: 'wf', WorkflowVersion: 1, Status: 'Running'}]]));
    const x = describeNode(g.node(executionKey('x1')), schema);
    assert.deepEqual([x.title, x.subtitle], ['⚙ wf v1', 'Running']);
});
