/**
 * What DTExplorer reads from MuPIF DB, on top of a logged-in ``MupifDbClient`` (read-only: only GET requests).
 *
 * - ``listDatabases``, ``schema`` (read once per database and kept, as a ``Schema``), ``listEntities`` (a page of
 *   the entities of a type, for the *Open entity* dialog);
 * - ``getEntity``: an entity with its links resolved to a depth (``GET EDM/{db}/{type}/{id}?max_level=…&meta=true``;
 *   the former DynamicVisualizer read the same);
 * - ``getExecution``: an execution record (``GET executions/{id}``) with its ``EDMMapping`` and inputs/outputs.
 *
 * The module has no DOM dependency (tested in Node with a fake ``fetch``).
 */
import {MupifDbClient} from './MupifDbClient.js';
import {Schema} from '../model/Schema.js';

export class ExplorerApi{
    /**
     * @param {MupifDbClient} client - logged in
     */
    constructor(client){
        this.client = client;
        /** Schemas read, per database. @type {Map<string, Promise<Schema>>} */
        this.schemas = new Map();
        /** Schemas read, per database, once they arrived (for synchronous lookups of the view). @type {Map<string, Schema>} */
        this.loadedSchemas = new Map();
    }

    /** @returns {Promise<string[]>} the EDM databases */
    listDatabases(){
        return this.client.listDatabases();
    }

    /**
     * The schema of a database (read once).
     *
     * @param {string} db
     * @returns {Promise<Schema>}
     */
    schema(db){
        if(!this.schemas.has(db)){
            const p = this.client.getSchema(db).then(doc => {
                const schema = Schema.fromJSON(doc);
                this.loadedSchemas.set(db, schema);
                return schema;
            });
            p.catch(() => this.schemas.delete(db));   // a failed read is tried again next time
            this.schemas.set(db, p);
        }
        return this.schemas.get(db);
    }

    /**
     * @param {string} db
     * @returns {?Schema} the schema of a database if it was read already
     */
    schemaIfLoaded(db){
        return this.loadedSchemas.get(db) ?? null;
    }

    /**
     * @param {string} db
     * @param {string} type
     * @param {number} [page=1]
     * @param {number} [pageSize=20]
     * @returns {Promise<import('./DataReader.js').EntityPage>}
     */
    listEntities(db, type, page = 1, pageSize = 20){
        return this.client.request('GET', `${MupifDbClient.edm(db)}/${encodeURIComponent(type)}`, {query: {page, pageSize}});
    }

    /**
     * An entity with its links resolved to *depth* levels.
     *
     * @param {string} db
     * @param {string} type
     * @param {string} id
     * @param {number} depth - ``max_level`` (negative: no limit)
     * @returns {Promise<Object>}
     */
    getEntity(db, type, id, depth){
        return this.client.request('GET', `${MupifDbClient.edm(db)}/${encodeURIComponent(type)}/${encodeURIComponent(id)}`,
            {query: {max_level: depth, tracking: false, meta: true}});
    }

    /**
     * @param {string} id
     * @returns {Promise<Object>} the execution record
     */
    async getExecution(id){
        return (await this.client.request('GET', `executions/${encodeURIComponent(id)}`)).entity;
    }
}
