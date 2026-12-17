/**
 * What DTExplorer reads from MuPIF DB, on top of a logged-in ``MupifDbClient`` (read-only: only GET requests).
 *
 * - ``listDatabases``, ``schema`` (read once per database and kept, as a ``Schema``), ``listEntities`` (a page of
 *   the entities of a type, for the *Open entity* dialog);
 * - ``getEntity``: an entity with its links resolved to a depth (``GET EDM/{db}/{type}/{id}?max_level=…&meta=true``;
 *   the former DynamicVisualizer read the same);
 * - ``getExecution``: an execution record (``GET executions/{id}``) with its ``EDMMapping`` and inputs/outputs; records
 *   are kept (``cachedExecution``), shared by the execution nodes and the lists of executions using an entity, as in
 *   the interactive browser;
 * - ``executionsUsingEntity``: a page of the IDs of the executions using an entity as an input root
 *   (``GET EDM/{db}/{type}/{id}/executions_using_entity``; newest first) with their total count.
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
        /** Execution records read, by ID. @type {Map<string, Object>} */
        this.executions = new Map();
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
     * @returns {Promise<Object>} the execution record (read once; a failed read is tried again next time)
     */
    async getExecution(id){
        if(!this.executions.has(id))
            this.executions.set(id, (await this.client.request('GET', `executions/${encodeURIComponent(id)}`)).entity);
        return this.executions.get(id);
    }

    /**
     * @param {string} id
     * @returns {?Object} the execution record if it was read already
     */
    cachedExecution(id){
        return this.executions.get(id) ?? null;
    }

    /**
     * Read the records of executions (not read yet), ignoring those which cannot be read (they are shown without
     * details, as in the interactive browser).
     *
     * @param {string[]} ids
     * @returns {Promise<Map<string, Object>>} the records read, by ID
     */
    async getExecutions(ids){
        await Promise.all(ids.map(id => this.getExecution(id).catch(err => console.warn(`Execution ${id}:`, err))));
        return new Map(ids.filter(id => this.executions.has(id)).map(id => [id, this.executions.get(id)]));
    }

    /**
     * A page of the executions using an entity as an input root.
     *
     * @param {string} db
     * @param {string} type
     * @param {string} id
     * @param {number} page - from 1
     * @param {number} pageSize
     * @returns {Promise<{collection: string[], pagination: {page: number, pageSize: number, totalCount: number}}>}
     */
    executionsUsingEntity(db, type, id, page, pageSize){
        return this.client.request('GET', `${MupifDbClient.edm(db)}/${encodeURIComponent(type)}/${encodeURIComponent(id)}/executions_using_entity`,
            {query: {page, pageSize}});
    }
}
