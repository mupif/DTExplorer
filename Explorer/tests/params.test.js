/**
 * Tests of the page parameters and the entity opened first (src/params.js).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {pageParameters, startEntity} from '../src/params.js';

const P = q => pageParameters(new URLSearchParams(q), 2);
const DEF = {db: 'dms_sysbet01', type: 'Calibration', id: '6ab5'};

test('page parameters: depth defaults, -1 for all', () => {
    assert.deepEqual(P('db=d&type=T&id=i&depth=3'), {db: 'd', type: 'T', id: 'i', depth: 3});
    assert.equal(P('').depth, 2);
    assert.equal(P('depth=-5').depth, -1);
    assert.equal(P('depth=x').depth, 2);
});

test('the entity opened first', () => {
    assert.deepEqual(startEntity(P('db=d&type=T&id=i'), DEF), {db: 'd', type: 'T', id: 'i'});
    // as the interactive browser: the default database when db is not given
    assert.deepEqual(startEntity(P('type=T&id=i'), DEF), {db: 'dms_sysbet01', type: 'T', id: 'i'});
    // nothing given: the configured default entity
    assert.deepEqual(startEntity(P(''), DEF), DEF);
    // incomplete: the Open entity dialog (with db preselected)
    assert.equal(startEntity(P('db=d'), DEF), null);
    assert.equal(startEntity(P('db=d&type=T'), DEF), null);
    // no default configured
    assert.equal(startEntity(P(''), null), null);
    assert.equal(startEntity(P('type=T&id=i'), null), null);
});
