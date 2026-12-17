/**
 * Copied from EDMEditor (src/api/DataReader.js, commit 45fbae8).
 *
 * Read-only access to the entities stored in an EDM database, for the data inspection of the editor.
 *
 * The data inspection never changes stored data: this module wraps a logged-in ``MupifDbClient`` and exposes only
 * reading requests (GET, and the ``find`` query, which MuPIF DB serves as PUT). Nothing is requested when a reader
 * is created; every request is made by an explicit call (the user's action).
 */
import {MupifDbClient} from './MupifDbClient.js';

/**
 * @typedef {Object} EntityPage
 * @property {{id: string, createdDate: ?string, executionId: ?string, meta: Object}[]} collection
 * @property {{page: number, pageSize: number, totalCount: number}} pagination
 */

export class DataReader{
    /**
     * @param {MupifDbClient} client - logged in
     * @param {string} db - EDM database
     */
    constructor(client, db){
        this.client = client;
        this.db = db;
    }

    /** @param {string} type @returns {string} API path of a type */
    path(type){
        return `${MupifDbClient.edm(this.db)}/${encodeURIComponent(type)}`;
    }

    /**
     * One page of the entities of a type (``GET EDM/{db}/{type}``): ID, metadata, the execution which created
     * the entity and its end date.
     *
     * @param {string} type
     * @param {number} [page=1] - from 1
     * @param {number} [pageSize=20]
     * @returns {Promise<EntityPage>}
     */
    listEntities(type, page = 1, pageSize = 20){
        return this.client.request('GET', this.path(type), {query: {page, pageSize}});
    }

    /**
     * An entity with its values, and its links resolved one level (the linked entities' values and metadata).
     *
     * @param {string} type
     * @param {string} id
     * @returns {Promise<Object>}
     */
    getEntity(type, id){
        return this.client.request('GET', `${this.path(type)}/${encodeURIComponent(id)}`, {query: {max_level: 1, meta: true}});
    }

    /**
     * Data addressed by a dot-notation path from an entity (wildcards and filters allowed).
     *
     * @param {string} type
     * @param {string} id
     * @param {string} path - e.g. ``csState[:].bendingMoment``
     * @returns {Promise<*>} a value, an entity, or a list of them
     */
    getPath(type, id, path){
        return this.client.request('GET', `${this.path(type)}/${encodeURIComponent(id)}`, {query: {path, meta: true}});
    }

    /**
     * IDs of the entities of a type matching a MongoDB query on the stored documents.
     *
     * @param {string} type
     * @param {Object} filter - e.g. ``{"meta.execution": "..."}``
     * @returns {Promise<string[]>}
     */
    find(type, filter){
        return this.client.request('PUT', `${this.path(type)}/find`, {json: {filter}});
    }

    /** @returns {Promise<{types: Object, collectionsWithoutType: Object}>} how the stored data use the schema */
    usage(){
        return this.client.getUsage(this.db);
    }
}
