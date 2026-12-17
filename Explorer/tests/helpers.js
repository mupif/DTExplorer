/**
 * Copied from EDMEditor (tests/helpers.js, commit 45fbae8).
 *
 * Helpers of the unit tests: files of the repository and the vendored browser libraries.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

/** Root directory of the repository. @type {string} */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @param {string} relativePath - path relative to the repository root
 * @returns {*} the parsed JSON file
 */
export function readJSON(relativePath){
    return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), 'utf8'));
}

/**
 * Load a vendored UMD library (a classic browser script) and return what it exports.
 *
 * @param {string} relativePath - e.g. ``lib/dagre/dagre.min.js``
 * @returns {*} the library object (``module.exports`` of the UMD wrapper)
 */
export function loadUmd(relativePath){
    const module = {exports: {}};
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, relativePath), 'utf8'), {module, exports: module.exports, console});
    return module.exports;
}
