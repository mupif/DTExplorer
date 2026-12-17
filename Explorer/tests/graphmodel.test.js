/**
 * Tests of the explored graph (src/graph/GraphModel.js): merging entities read at various depths, stubs, list
 * links, upstream and execution edges, EDMMapping inputs and outputs, collapsing and pruning.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readJSON} from './helpers.js';
import {Schema} from '../src/model/Schema.js';
import {GraphModel, entityKey, executionKey, executionRoots, groupKey} from '../src/graph/GraphModel.js';

const schema = Schema.fromJSON(readJSON('tests/data/dms-schema.json'));
const DB = 'dms0';
const K = id => entityKey(DB, id);

/** A material record as the API returns it. */
const material = (id, name) => ({meta: {id, type: 'MaterialRecord'}, name, props: {E: 30}});

/** An RVE with two materials and a CT scan. */
const rve = () => ({
    meta: {id: 'rve1', type: 'ConcreteRVE'},
    origin: {value: [0, 0, 0], unit: 'm'},
    ct: {meta: {id: 'ct1', type: 'CTScan'}, id: 'scan'},
    materials: [material('m1', 'cement'), material('m2', 'aggregate')],
});

/**
 * The beam read with ``max_level`` *depth* (the API leaves out the link attributes at the depth limit).
 *
 * @param {number} depth
 */
function beam(depth){
    const rv = rve();
    if(depth >= 0 && depth <= 2){
        delete rv.ct;
        delete rv.materials;
    }
    const cs = {meta: {id: 'cs1', type: 'CrossSection'}, rvePositions: {value: [[0, 0, 0]], unit: 'm'}, rve: rv};
    if(depth >= 0 && depth <= 1) delete cs.rve;
    const b = {meta: {id: 'b1', type: 'Beam'}, length: {value: 2, unit: 'm'}, cs};
    if(depth === 0) delete b.cs;
    return b;
}

const kinds = g => [...g.edges.values()].map(e => `${e.kind}:${e.source}>${e.target}`).sort();

test('merge at depth 1: the linked entity is loaded but not expanded', () => {
    const g = new GraphModel();
    const key = g.mergeEntity(DB, schema, beam(1), {depth: 1, root: true});
    assert.equal(key, K('b1'));
    assert.deepEqual([...g.nodes.keys()].sort(), [K('b1'), K('cs1')].sort());
    const b = g.node(K('b1')), cs = g.node(K('cs1'));
    assert.equal(b.state, 'loaded');
    assert.equal(b.expanded, true);
    assert.deepEqual(b.data, {length: {value: 2, unit: 'm'}, cs: 'cs1'});
    assert.equal(cs.state, 'loaded');
    assert.equal(cs.expanded, false);
    assert.deepEqual(kinds(g), [`link:${K('b1')}>${K('cs1')}`]);
    assert.equal(g.edge(`l|${K('b1')}|cs|`).label, 'cs');
});

test('expanding an entity at the depth limit loads its links; stubs are upgraded, nothing is duplicated', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, beam(1), {depth: 1, root: true});
    const rev = g.node(K('cs1')).rev;
    // Expanding cs1 reads it again with depth 2: rve1 comes loaded (without its links).
    g.mergeEntity(DB, schema, beam(3).cs, {depth: 2});
    assert.equal(g.node(K('cs1')).expanded, true);
    assert.ok(g.node(K('cs1')).rev > rev);
    assert.equal(g.node(K('rve1')).state, 'loaded');
    assert.equal(g.nodes.size, 6); // b1 cs1 rve1 ct1 m1 m2
    g.mergeEntity(DB, schema, beam(-1), {depth: -1, root: true});
    g.mergeEntity(DB, schema, beam(-1), {depth: -1, root: true});
    assert.equal(g.nodes.size, 6);
    assert.equal(g.edges.size, 5);
});

test('list links give one edge per item, labelled with the index', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, rve(), {depth: -1, root: true});
    const m = g.edgesOf(K('rve1')).outgoing.filter(e => e.attribute === 'materials');
    assert.deepEqual(m.map(e => [e.label, e.index, e.target]),
        [['materials[0]', 0, K('m1')], ['materials[1]', 1, K('m2')]]);
    assert.deepEqual(g.node(K('rve1')).data.materials, ['m1', 'm2']);
    assert.equal(g.node(K('m1')).data.name, 'cement');
});

test('linked IDs (shallow) become stubs of the type the schema gives', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, {meta: {id: 'rve1', type: 'ConcreteRVE'}, ct: 'ct9', materials: ['m7']}, {root: true});
    assert.equal(g.node(K('ct9')).state, 'stub');
    assert.equal(g.node(K('ct9')).type, 'CTScan');
    assert.equal(g.node(K('m7')).type, 'MaterialRecord');
    assert.equal(g.edgesOf(K('rve1')).outgoing.length, 2);
});

test('an entity merged at the depth limit keeps links known before', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, beam(-1), {depth: -1, root: true});
    g.mergeEntity(DB, schema, beam(0), {depth: 0});
    const b = g.node(K('b1'));
    assert.equal(b.expanded, true);
    assert.equal(b.data.cs, 'cs1');
    assert.equal(g.nodes.size, 6);
});

test('upstream without execution gives a "derived from" edge to a stub', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, {meta: {id: 'b2', type: 'Beam', upstream: 'b1'}, length: {value: 1, unit: 'm'}}, {root: true});
    assert.equal(g.node(K('b1')).state, 'stub');
    assert.equal(g.node(K('b1')).type, 'Beam');
    assert.deepEqual(kinds(g), [`derived:${K('b1')}>${K('b2')}`]);
    assert.equal(g.edge(`d|${K('b1')}|${K('b2')}`).label, 'derived from');
});

test('meta.execution gives upstream → execution → entity', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, {meta: {id: 'b2', type: 'Beam', upstream: 'b1', execution: 'ex1'}}, {root: true});
    const x = g.node(executionKey('ex1'));
    assert.equal(x.kind, 'execution');
    assert.equal(x.state, 'stub');
    assert.equal(x.db, DB);
    assert.deepEqual(kinds(g), [`input:${K('b1')}>${executionKey('ex1')}`, `output:${executionKey('ex1')}>${K('b2')}`]);
});

/** An execution record: reads beam b1 (input root), creates b2 (clone) and a state s1 (createNew, other DB). */
const record = () => ({
    WorkflowID: 'wf', WorkflowVersion: 1, Status: 'Finished',
    EDMMapping: [
        {Name: 'beam', EDMEntity: 'Beam', DBName: DB, id: 'b1'},
        {Name: 'out', EDMEntity: 'Beam', DBName: DB, id: 'b2', createFrom: 'beam'},
        {Name: 'state', EDMEntity: 'BeamState', DBName: 'dms1', id: 's1', createNew: {}},
        {Name: 'mats', EDMEntity: 'MaterialRecord', DBName: '', ids: ['m1', 'm2'], EDMList: true},
    ],
    InputsData: [{EDMPath: 'beam.length'}],
    OutputsData: [{EDMPath: 'state.npointz'}, {EDMPath: 'mats.name'}],
});

test('executionRoots: created or written roots are outputs, others inputs', () => {
    assert.deepEqual(executionRoots(record()).map(r => [r.name, r.inputs, r.outputs]), [
        ['beam', ['b1'], []],
        ['out', [], ['b2']],
        ['state', [], ['s1']],
        ['mats', [], ['m1', 'm2']],
    ]);
    // Former records kept the IDs of created entities in createNew.
    const legacy = executionRoots({EDMMapping: [{Name: 'n', createNew: {id: 'c1', ids: []}}]});
    assert.deepEqual(legacy[0].outputs, ['c1']);
    assert.equal(legacy[0].type, 'Unknown');
});

test('merging an execution links all its roots; edges known from meta are not duplicated', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, {meta: {id: 'b2', type: 'Beam', upstream: 'b1', execution: 'ex1'}}, {root: true});
    const key = g.mergeExecution('ex1', record());
    const x = g.node(key);
    assert.equal(x.state, 'loaded');
    assert.equal(x.expanded, true);
    assert.equal(x.record.Status, 'Finished');
    assert.equal(g.node(entityKey('dms1', 's1')).type, 'BeamState');
    assert.equal(g.node(K('m2')).db, DB); // no DBName: the database of the execution
    assert.equal(g.edges.size, 5);        // b1→x, x→b2, x→s1, x→m1, x→m2
    assert.equal(g.edge(`i|${K('b1')}|${key}`).label, 'beam');
    assert.equal(g.edge(`o|${key}|${K('b2')}`).label, 'out');
    assert.deepEqual([...g.edge(`o|${key}|${K('b2')}`).origins].sort(), [K('b2'), key].sort());
});

test('collapsing an execution keeps the edges the entities give', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, {meta: {id: 'b2', type: 'Beam', upstream: 'b1', execution: 'ex1'}}, {root: true});
    const key = g.mergeExecution('ex1', record());
    const removed = g.collapse(key);
    assert.deepEqual(removed.sort(), [entityKey('dms1', 's1'), K('m1'), K('m2')].sort());
    assert.equal(g.node(key).expanded, false);
    assert.equal(g.node(key).state, 'loaded');
    assert.deepEqual(kinds(g), [`input:${K('b1')}>${key}`, `output:${key}>${K('b2')}`]);
    assert.equal(g.edge(`i|${K('b1')}|${key}`).label, 'beam');
});

test('collapsing an entity makes it a stub; neighbours left without edges disappear', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, beam(2), {depth: 2, root: true});   // b1 → cs1 → rve1 (rve1 at the depth limit)
    const removed = g.collapse(K('cs1'));
    assert.deepEqual(removed, [K('rve1')]);
    const cs = g.node(K('cs1'));
    assert.deepEqual([cs.state, cs.expanded, cs.data, cs.meta], ['stub', false, null, null]);
    // the container still holds the link: its edge stays
    assert.deepEqual(kinds(g), [`link:${K('b1')}>${K('cs1')}`]);
});

test('collapsing removes only the edges the node gave; neighbours with other edges stay', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, beam(-1), {depth: -1, root: true});
    // rve1 keeps its links to ct1, m1, m2 (as in the interactive browser)
    assert.deepEqual(g.collapse(K('cs1')), []);
    assert.ok(!g.edge(`l|${K('cs1')}|rve|`));
    assert.equal(g.edgesOf(K('rve1')).outgoing.length, 3);
    // the edges given by upstream/execution/parent go too
    const h = new GraphModel();
    h.mergeEntity(DB, schema, {meta: {id: 'b2', type: 'Beam', upstream: 'b1', parent: 'p1'}}, {root: true});
    assert.deepEqual(h.collapse(K('b2')).sort(), [K('b1'), K('p1')].sort());
    assert.deepEqual([...h.nodes.keys()], [K('b2')]);
});

test('a node shown by another path survives a collapse', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, beam(2), {depth: 2, root: true});
    g.mergeEntity(DB, schema, {meta: {id: 'rs1', type: 'ConcreteRVEState'}, rve: 'rve1'}, {root: true});
    assert.deepEqual(g.collapse(K('cs1')), []);
    assert.ok(g.node(K('rve1')));
});

test('collapsing a root keeps the root; expanding brings the links back', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, beam(1), {depth: 1, root: true});
    assert.deepEqual(g.collapse(K('b1')), [K('cs1')]);
    assert.deepEqual([...g.nodes.keys()], [K('b1')]);
    assert.equal(g.node(K('b1')).state, 'stub');
    g.mergeEntity(DB, schema, beam(1), {depth: 1});
    assert.equal(g.nodes.size, 2);
    assert.equal(g.node(K('b1')).expanded, true);
});

test('a root opened before loading is a stub; findById finds entities and executions', () => {
    const g = new GraphModel();
    const key = g.addRoot(DB, 'Beam', 'b1');
    assert.equal(g.node(key).state, 'stub');
    g.mergeEntity(DB, schema, {meta: {id: 'b1', type: 'Beam', execution: 'ex1'}});
    assert.equal(g.node(key).state, 'loaded');
    assert.equal(g.findById('b1').key, key);
    assert.equal(g.findById('b1', DB).key, key);
    assert.equal(g.findById('ex1').kind, 'execution');
    assert.equal(g.findById('nothing'), undefined);
});

test('re-reading an entity whose link changed replaces the edge', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, {meta: {id: 'b1', type: 'Beam'}, cs: 'csA'}, {root: true});
    g.mergeEntity(DB, schema, {meta: {id: 'b1', type: 'Beam'}, cs: 'csB'});
    assert.deepEqual([...g.nodes.keys()].sort(), [K('b1'), K('csB')].sort());
    assert.equal(g.edges.size, 1);
});

test('entities without a schema: nested entities are still recognised as links', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, null, {meta: {id: 'a', type: 'A'}, x: {value: 1}, child: {meta: {id: 'c', type: 'C'}}}, {root: true});
    assert.equal(g.node(K('c')).state, 'loaded');
    assert.deepEqual(g.node(K('a')).data, {x: {value: 1}, child: 'c'});
});

test('not an entity', () => {
    assert.throws(() => new GraphModel().mergeEntity(DB, schema, {value: 1}), /meta\.id/);
});

test('meta.parent gives a "belongs to" edge to a stub, unless the two are linked', () => {
    const g = new GraphModel();
    // stored meta.parent of a root: belongs to the parent (type unknown)
    g.mergeEntity(DB, schema, {meta: {id: 'cs9', type: 'CrossSection', parent: 'b9'}}, {root: true});
    assert.deepEqual(kinds(g), [`parent:${K('cs9')}>${K('b9')}`]);
    assert.equal(g.edge(`p|${K('cs9')}|${K('b9')}`).label, 'belongs to');
    assert.equal(g.node(K('b9')).type, 'Unknown');
    // nested entities have the entity they were reached from as parent: the link edge is enough
    const g2 = new GraphModel();
    const b = beam(-1);
    b.cs.meta.parent = 'b1';
    b.cs.rve.meta.parent = 'cs1';
    g2.mergeEntity(DB, schema, b, {root: true});
    assert.equal([...g2.edges.values()].filter(e => e.kind === 'parent').length, 0);
    // a link found later makes an existing "belongs to" redundant
    g.mergeEntity(DB, schema, {meta: {id: 'b9', type: 'Beam'}, cs: 'cs9'});
    assert.deepEqual(kinds(g), [`link:${K('b9')}>${K('cs9')}`]);
    assert.equal(g.node(K('b9')).type, 'Beam');
});

test('executions using an entity: stubs linked from it, with the records read; reading the entity keeps them', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, {meta: {id: 'b1', type: 'Beam'}}, {root: true});
    const records = new Map([['xa', {WorkflowID: 'wf', WorkflowVersion: 2, Status: 'Finished'}]]);
    g.mergeConsumers(K('b1'), ['xa', 'xb'], 2, {records});
    assert.deepEqual(g.node(K('b1')).consumers, {total: 2});
    assert.deepEqual(kinds(g), [`input:${K('b1')}>${executionKey('xa')}`, `input:${K('b1')}>${executionKey('xb')}`]);
    assert.equal(g.node(executionKey('xa')).state, 'stub');
    assert.equal(g.node(executionKey('xa')).preview.WorkflowID, 'wf');
    assert.equal(g.node(executionKey('xb')).preview, null);
    assert.deepEqual(g.consumersShown(K('b1')).map(n => n.id), ['xa', 'xb']);
    // expanding the entity again does not drop them
    g.mergeEntity(DB, schema, {meta: {id: 'b1', type: 'Beam'}, length: {value: 1, unit: 'm'}});
    assert.equal(g.consumersShown(K('b1')).length, 2);
    // loading such an execution: its mapping edge is the same edge, labelled with the root
    g.mergeExecution('xa', {EDMMapping: [{Name: 'beam', EDMEntity: 'Beam', DBName: DB, id: 'b1'}]});
    assert.equal(g.edge(`i|${K('b1')}|${executionKey('xa')}`).label, 'beam');
    assert.equal(g.edges.size, 2);
});

test('an execution which produced the entity is not drawn as using it', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, {meta: {id: 'b1', type: 'Beam', execution: 'xp'}}, {root: true});
    g.mergeConsumers(K('b1'), ['xp'], 1);
    assert.deepEqual(kinds(g), [`output:${executionKey('xp')}>${K('b1')}`]);
});

test('many executions: one group node; added ones become nodes; collapsing the entity removes them', () => {
    const g = new GraphModel();
    g.mergeEntity(DB, schema, {meta: {id: 'b1', type: 'Beam'}}, {root: true});
    g.mergeConsumers(K('b1'), [], 25, {grouped: true});
    const gk = groupKey(DB, 'b1');
    const group = g.node(gk);
    assert.deepEqual([group.kind, group.total, group.entity, group.type], ['group', 25, K('b1'), 'Beam']);
    assert.deepEqual(kinds(g), [`uses:${K('b1')}>${gk}`]);
    const rev = group.rev;
    g.addConsumers(K('b1'), ['x1', 'x2']);
    assert.ok(group.rev > rev);
    assert.equal(g.consumersShown(K('b1')).length, 2);
    // looked up again: the same group, its count updated
    g.mergeConsumers(K('b1'), [], 26, {grouped: true});
    assert.equal(g.node(gk).total, 26);
    assert.equal([...g.nodes.values()].filter(n => n.kind === 'group').length, 1);
    // collapsing the entity: the group and the executions go, the count is forgotten
    assert.deepEqual(g.collapse(K('b1')).sort(), [gk, executionKey('x1'), executionKey('x2')].sort());
    assert.equal(g.node(K('b1')).consumers, null);
    assert.throws(() => g.mergeConsumers('e|x|y', [], 0), /No entity/);
});
