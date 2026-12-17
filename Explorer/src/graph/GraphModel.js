/**
 * The explored graph of a Digital Twin: the entities and executions shown, and the relations between them.
 *
 * DTExplorer starts from one entity (or a few) and grows the graph as the user expands nodes. This module holds
 * that graph without any drawing (no DOM, no JointJS), so that it can be tested in Node; ``GraphView`` draws it.
 * It replaces ``parseToCytoscape``, ``mergeIntoGraph`` and ``parseExecution`` of the former DynamicVisualizer.
 *
 * Nodes
 * -----
 * - **entity** (key ``e|db|id``): an entity of an EDM database. A *stub* is known only by its ID and type (it is
 *   linked from a shown entity, is the upstream of one, or is a root of an execution); a *loaded* entity has its
 *   attributes (``data``) and ``meta``. A loaded entity is *expanded* when its links are in the graph: the API
 *   leaves the link attributes out of the entities at the depth limit of a request (``max_level``), so those are
 *   loaded but not expanded.
 * - **execution** (key ``x|id``): a workflow execution. A stub is known from the ``meta.execution`` of an entity
 *   it produced, or as an execution using an entity; a loaded one has its record (``GET /api/executions/{id}``)
 *   and, expanded, the edges to all the roots of its ``EDMMapping``. A stub may have a ``preview`` (its record,
 *   read for a list) to show its workflow and status.
 * - **group** (key ``g|db|id``): the executions using an entity as input when there are more than the explorer
 *   draws (as in the interactive browser); the inspector lists them page by page, and those the user adds become
 *   execution nodes.
 *
 * Edges
 * -----
 * - ``link``: a link attribute, from the entity holding it to the linked entity; one edge for every item of a
 *   list link (labelled ``name[i]``);
 * - ``derived``: ``meta.upstream`` without ``meta.execution``: the entity was derived (cloned) from the upstream;
 * - ``parent``: ``meta.parent`` (labelled ``belongs to``), from the entity to its parent, only when the two are not
 *   linked otherwise (the API gives nested entities the entity they were reached from as parent);
 * - ``input``/``output``: entity → execution → entity. From ``meta`` (upstream → execution → entity), from the
 *   ``EDMMapping`` of a loaded execution (labelled with the root name), and from the executions found using an
 *   entity (``mergeConsumers``; not when the execution produced the entity, i.e. updated it in place).
 * - ``uses``: entity → group of the executions using it. A root is an output when the execution
 *   creates it (``createFrom`` or ``createNew``, see ``EDMMapping_Model.isOutput`` of MuPIF DB) or writes to it
 *   (an ``OutputsData`` item whose ``EDMPath`` starts with its name); otherwise, or when an ``InputsData`` item
 *   reads from it, it is an input. An entity both read and written (updated in place) gets only the output edge.
 *
 * Every edge remembers the nodes whose data gave it (``origins``): collapsing a node removes what it gave, and an
 * edge given by two nodes (e.g. an execution output known from both the execution and the entity) stays until both
 * are collapsed.
 *
 * Collapsing and removing nodes
 * -----------------------------
 * As in the interactive browser, collapsing an entity makes it a stub again: its data, its links and the other
 * edges its data gave (upstream, execution, parent, the executions using it) are removed, and the neighbours left
 * without any edge disappear. Edges other nodes give stay (e.g. the link of the entity's container, which still
 * holds it). The same rule removes a node whose last edge goes when data are read again (e.g. a link changed).
 * The entities the user opened (*roots*) are never removed this way.
 *
 * Every node has a revision number ``rev``, increased whenever it changes, so that the view redraws only what
 * changed.
 */

/** Type of a stub whose type is not known (e.g. a root of an execution without ``EDMEntity``). @type {string} */
export const UNKNOWN_TYPE = 'Unknown';

/**
 * @param {string} db
 * @param {string} id
 * @returns {string} key of the node of an entity
 */
export function entityKey(db, id){
    return `e|${db}|${id}`;
}

/**
 * @param {string} id - execution ID
 * @returns {string} key of the node of an execution
 */
export function executionKey(id){
    return `x|${id}`;
}

/**
 * @typedef {Object} EntityNode
 * @property {string} key
 * @property {'entity'} kind
 * @property {string} db
 * @property {string} id
 * @property {string} type - entity type (``Unknown`` for a stub whose type is not known)
 * @property {'stub'|'loaded'} state
 * @property {boolean} expanded - its links are in the graph
 * @property {Object|null} meta - ``meta`` of the entity (loaded only)
 * @property {Object|null} data - its attributes; links as IDs (an ID, or a list of IDs); loaded only
 * @property {?{total: number}} consumers - the executions using it were looked up (their total), else null
 * @property {number} rev
 */

/**
 * @typedef {Object} ExecutionNode
 * @property {string} key
 * @property {'execution'} kind
 * @property {string} id
 * @property {string} db - database of the entity it was found from (default of its ``EDMMapping`` roots)
 * @property {'stub'|'loaded'} state
 * @property {boolean} expanded - the roots of its ``EDMMapping`` are in the graph
 * @property {Object|null} record - the execution record (loaded only)
 * @property {Object|null} preview - its record when read for a list, while the node is a stub
 * @property {number} rev
 */

/**
 * @typedef {Object} GroupNode
 * @property {string} key
 * @property {'group'} kind
 * @property {string} db - database of the entity
 * @property {string} id - ID of the entity
 * @property {string} type - type of the entity
 * @property {string} entity - key of the entity
 * @property {number} total - number of executions using the entity
 * @property {'loaded'} state
 * @property {false} expanded
 * @property {number} rev
 */

/**
 * @typedef {Object} Edge
 * @property {string} key
 * @property {'link'|'derived'|'parent'|'input'|'output'|'uses'} kind
 * @property {string} source - node key
 * @property {string} target - node key
 * @property {string} label
 * @property {string|null} attribute - the link attribute (``link`` edges)
 * @property {number|null} index - position in a list link (``link`` edges of lists)
 * @property {Set<string>} origins - keys of the nodes whose data gave the edge
 */

/**
 * @param {string} db
 * @param {string} id - entity ID
 * @returns {string} key of the group of the executions using an entity
 */
export function groupKey(db, id){
    return `g|${db}|${id}`;
}

/**
 * @param {string} entityKey
 * @returns {string} the origin of the edges of the executions found using an entity (not the entity itself: they
 *     stay when the entity is read again)
 */
function consumersOrigin(entityKey){
    return `c|${entityKey}`;
}

/**
 * @param {*} value
 * @returns {boolean} whether *value* is an entity as the API returns it (an object with ``meta.id``)
 */
function isEntityJSON(value){
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        && value.meta !== null && typeof value.meta === 'object' && typeof value.meta.id === 'string';
}

/**
 * The link target type of an attribute.
 *
 * @param {import('../model/Schema.js').Schema|null} schema
 * @param {string} type
 * @param {string} name
 * @returns {string|null} the linked type, or null if the schema does not know the attribute as a link
 */
function linkTarget(schema, type, name){
    const attr = schema?.types?.get(type)?.get(name);
    return attr && attr.link != null ? attr.link : null;
}

/**
 * @param {*} ref - ``id``/``ids`` holder (an ``EDMMapping`` item, or the former ``createNew`` model)
 * @returns {string[]} the IDs it holds
 */
function refIds(ref){
    if(!ref || typeof ref !== 'object') return [];
    return [ref.id, ...(Array.isArray(ref.ids) ? ref.ids : [])].filter(id => typeof id === 'string' && id);
}

/**
 * @param {Object[]|null|undefined} items - ``InputsData``/``OutputsData`` of an execution record
 * @returns {Set<string>} the root names their ``EDMPath`` starts with
 */
function pathRoots(items){
    return new Set((items || []).filter(item => item && item.EDMPath).map(item => String(item.EDMPath).split('.')[0]));
}

/**
 * How an execution uses its ``EDMMapping`` roots.
 *
 * @param {Object} record - execution record
 * @returns {{name: string, type: string, db: string, inputs: string[], outputs: string[]}[]} for every root, the
 *     IDs of the entities it reads (inputs) and creates or writes (outputs); an ID is never in both
 */
export function executionRoots(record){
    const reads = pathRoots(record.InputsData);
    const writes = pathRoots(record.OutputsData);
    return (record.EDMMapping || []).map(mapping => {
        const created = mapping.createFrom != null || mapping.createNew != null;
        const isOutput = created || writes.has(mapping.Name);
        const isInput = reads.has(mapping.Name) || !isOutput;
        const ids = refIds(mapping);
        // Records of the former model kept the IDs of created entities in createNew.
        const outputs = isOutput ? [...new Set([...ids, ...refIds(mapping.createNew)])] : [];
        const inputs = isInput ? ids.filter(id => !outputs.includes(id)) : [];
        return {name: mapping.Name || '', type: mapping.EDMEntity || UNKNOWN_TYPE, db: mapping.DBName || '', inputs, outputs};
    });
}

/** The explored graph. */
export class GraphModel{
    constructor(){
        /** @type {Map<string, EntityNode|ExecutionNode>} */
        this.nodes = new Map();
        /** @type {Map<string, Edge>} */
        this.edges = new Map();
        /** Keys of the entities the user opened. @type {Set<string>} */
        this.roots = new Set();
        /** Ends of the edges deleted during the current change (checked by ``#dropIsolated``). @type {Set<string>} */
        this.touched = new Set();
    }

    /**
     * @param {string} key
     * @returns {EntityNode|ExecutionNode|undefined}
     */
    node(key){
        return this.nodes.get(key);
    }

    /**
     * @param {string} key
     * @returns {Edge|undefined}
     */
    edge(key){
        return this.edges.get(key);
    }

    /**
     * @param {string} key - node key
     * @returns {{incoming: Edge[], outgoing: Edge[]}} the edges of a node
     */
    edgesOf(key){
        const incoming = [], outgoing = [];
        for(const edge of this.edges.values()){
            if(edge.target === key) incoming.push(edge);
            if(edge.source === key) outgoing.push(edge);
        }
        return {incoming, outgoing};
    }

    /**
     * The shown entities with an ID (in any database; normally one).
     *
     * @param {string} id
     * @returns {EntityNode[]}
     */
    findEntities(id){
        return [...this.nodes.values()].filter(n => n.kind === 'entity' && n.id === id);
    }

    /**
     * The node an ID stands for: an entity (preferably of *db*) or an execution.
     *
     * @param {string} id
     * @param {string} [db]
     * @returns {EntityNode|ExecutionNode|undefined}
     */
    findById(id, db){
        if(db && this.nodes.has(entityKey(db, id))) return this.nodes.get(entityKey(db, id));
        return this.findEntities(id)[0] || this.nodes.get(executionKey(id));
    }

    /**
     * Show an entity the user opened (a stub until it is loaded), kept whatever is collapsed.
     *
     * @param {string} db
     * @param {string} type
     * @param {string} id
     * @returns {string} its key
     */
    addRoot(db, type, id){
        const node = this.#entity(db, id, type);
        this.roots.add(node.key);
        return node.key;
    }

    /**
     * Merge an entity read from ``GET /api/EDM/{db}/{type}/{id}?max_level=depth`` (with ``meta``, without
     * ``tracking``): the entity and the linked entities it contains become loaded nodes (stubs are upgraded,
     * nothing is duplicated), linked IDs (``shallow``) become stubs, ``meta.upstream``/``meta.execution`` give
     * their edges and stubs.
     *
     * @param {string} db
     * @param {import('../model/Schema.js').Schema|null} schema - schema of *db* (gives link attributes and the
     *     types of linked stubs)
     * @param {Object} json - the entity
     * @param {{depth?: number, root?: boolean}} [options] - *depth*: the ``max_level`` of the request (negative:
     *     no limit; entities at this depth come without their links); *root*: the entity is one the user opened
     * @returns {string} key of the entity
     */
    mergeEntity(db, schema, json, {depth = -1, root = false} = {}){
        if(!isEntityJSON(json)) throw new Error('Not an entity (no meta.id).');
        const visited = new Map();
        const key = this.#mergeEntity(db, schema, json, 0, depth, visited);
        if(root) this.roots.add(key);
        this.#dropRedundantParents();
        this.#dropIsolated();
        return key;
    }

    /**
     * Merge an execution record (``GET /api/executions/{id}``): the node becomes loaded and expanded, with an edge
     * to or from every root of its ``EDMMapping`` (stubs for roots not shown).
     *
     * @param {string} id - execution ID
     * @param {Object} record - the execution record
     * @param {string} [db] - database of roots without ``DBName`` (default: that of the execution node)
     * @returns {string} key of the execution
     */
    mergeExecution(id, record, db = undefined){
        const exec = this.#execution(id, db);
        exec.state = 'loaded';
        exec.record = record;
        exec.expanded = true;
        exec.rev++;
        this.#removeOrigin(exec.key);
        for(const root of executionRoots(record)){
            const rootDb = root.db || exec.db;
            for(const entityId of root.inputs){
                const ent = this.#entity(rootDb, entityId, root.type);
                this.#edge('input', ent.key, exec.key, exec.key, {label: root.name});
            }
            for(const entityId of root.outputs){
                const ent = this.#entity(rootDb, entityId, root.type);
                this.#edge('output', exec.key, ent.key, exec.key, {label: root.name});
            }
        }
        this.#dropIsolated();
        return exec.key;
    }

    /**
     * Collapse a node (see *Collapsing and removing nodes*): an entity becomes a stub again; an execution hides its
     * ``EDMMapping`` roots and keeps its record. The edges the node gave are removed, and so are the neighbours
     * left without any edge.
     *
     * @param {string} key
     * @returns {string[]} keys of the removed nodes
     */
    collapse(key){
        const node = this.nodes.get(key);
        if(!node) return [];
        this.#removeOrigin(key);
        this.#removeOrigin(consumersOrigin(key));
        if(node.kind === 'entity') Object.assign(node, {state: 'stub', data: null, meta: null, consumers: null});
        node.expanded = false;
        node.rev++;
        return this.#dropIsolated(new Set([key]));
    }

    /**
     * Show the executions using an entity as input (``executions_using_entity``): each as an execution node linked
     * from the entity, or, *grouped*, one group node (the interactive browser groups more than 10).
     *
     * @param {string} key - the entity
     * @param {string[]} ids - executions to show as nodes (not grouped)
     * @param {number} total - number of executions using the entity
     * @param {{grouped?: boolean, records?: Map<string, Object>}} [options] - *records*: execution records read
     *     (stubs show their workflow and status)
     */
    mergeConsumers(key, ids, total, {grouped = false, records = new Map()} = {}){
        const ent = this.nodes.get(key);
        if(ent?.kind !== 'entity') throw new Error(`No entity ${key}.`);
        ent.consumers = {total};
        ent.rev++;
        if(grouped){
            const gkey = groupKey(ent.db, ent.id);
            let group = this.nodes.get(gkey);
            if(!group){
                group = {key: gkey, kind: 'group', db: ent.db, id: ent.id, type: ent.type, entity: key, total, state: 'loaded',
                    expanded: false, rev: 0};
                this.nodes.set(gkey, group);
            }
            group.total = total;
            group.rev++;
            this.#edge('uses', key, gkey, consumersOrigin(key));
        }else{
            this.addConsumers(key, ids, records);
        }
        this.#dropIsolated();
    }

    /**
     * Add executions using an entity as nodes (all of them, or those chosen from the list of its group).
     *
     * @param {string} key - the entity
     * @param {string[]} ids
     * @param {Map<string, Object>} [records] - execution records read
     */
    addConsumers(key, ids, records = new Map()){
        const ent = this.nodes.get(key);
        for(const id of ids){
            const exec = this.#execution(id, ent.db);
            if(exec.state !== 'loaded' && records.has(id) && exec.preview !== records.get(id)){
                exec.preview = records.get(id);
                exec.rev++;
            }
            // not when the execution produced the entity (updated in place)
            if(!this.edges.has(`o|${exec.key}|${key}`)) this.#edge('input', key, exec.key, consumersOrigin(key));
        }
        const group = this.nodes.get(groupKey(ent.db, ent.id));
        if(group) group.rev++;
    }

    /**
     * @param {string} key - an entity
     * @returns {ExecutionNode[]} the executions in the graph using it as input
     */
    consumersShown(key){
        return [...this.edges.values()].filter(e => e.source === key && e.kind === 'input').map(e => this.nodes.get(e.target));
    }

    /** Remove everything (a new start). */
    clear(){
        this.nodes.clear();
        this.edges.clear();
        this.roots.clear();
        this.touched.clear();
    }

    // --- internals ---

    /**
     * @param {string} db
     * @param {import('../model/Schema.js').Schema|null} schema
     * @param {Object} json
     * @param {number} level - depth of *json* in the request
     * @param {number} depth - the request's ``max_level``
     * @param {Map<string, number>} visited - key → the lowest level the entity was merged at in this request
     * @returns {string} key of the entity
     */
    #mergeEntity(db, schema, json, level, depth, visited){
        const meta = json.meta;
        const type = meta.type || UNKNOWN_TYPE;
        const node = this.#entity(db, meta.id, type);
        if(visited.has(node.key) && visited.get(node.key) <= level) return node.key;
        visited.set(node.key, level);
        const linksIncluded = depth < 0 || level < depth;

        const data = {};
        const links = [];
        for(const [name, value] of Object.entries(json)){
            if(name === 'meta') continue;
            const target = linkTarget(schema, type, name);
            const items = Array.isArray(value) ? value : [value];
            const looksLinked = items.length > 0 && items.every(v => isEntityJSON(v) || v === null);
            if(target === null && !(looksLinked && items.some(isEntityJSON))){
                data[name] = value;
                continue;
            }
            const ids = items.map((item, i) => {
                const index = Array.isArray(value) ? i : null;
                if(isEntityJSON(item)){
                    links.push({name, index, item});
                    return item.meta.id;
                }
                if(typeof item === 'string' && item){
                    links.push({name, index, item: {meta: {id: item, type: target || UNKNOWN_TYPE}}, stub: true});
                    return item;
                }
                return null;
            });
            data[name] = Array.isArray(value) ? ids : ids[0];
        }

        // Entities at the depth limit come without their link attributes: keep those known before.
        if(!linksIncluded && node.data)
            for(const [name, value] of Object.entries(node.data))
                if(!(name in data) && linkTarget(schema, type, name) !== null) data[name] = value;

        node.state = 'loaded';
        node.type = type;
        node.meta = {...meta};
        node.data = data;
        if(linksIncluded) node.expanded = true;
        node.rev++;

        this.#removeOrigin(node.key, ['derived', 'parent', 'input', 'output']);
        this.#metaEdges(node);

        if(linksIncluded){
            this.#removeOrigin(node.key, ['link']);
            for(const {name, index, item, stub} of links){
                const childKey = stub
                    ? this.#entity(db, item.meta.id, item.meta.type).key
                    : this.#mergeEntity(db, schema, item, level + 1, depth, visited);
                this.#edge('link', node.key, childKey, node.key, {
                    label: index === null ? name : `${name}[${index}]`, attribute: name, index});
            }
        }
        return node.key;
    }

    /**
     * Edges from ``meta.upstream``, ``meta.execution`` and ``meta.parent`` of a loaded entity.
     *
     * @param {EntityNode} node
     */
    #metaEdges(node){
        const {upstream, execution, parent} = node.meta;
        // the parent's type is not in meta (the interactive browser showed such stubs as Unknown too)
        if(parent && parent !== node.id)
            this.#edge('parent', node.key, this.#entity(node.db, parent, UNKNOWN_TYPE).key, node.key, {label: 'belongs to'});
        if(execution){
            const exec = this.#execution(execution, node.db);
            if(upstream) this.#edge('input', this.#entity(node.db, upstream, node.type).key, exec.key, node.key, {label: 'upstream'});
            this.#edge('output', exec.key, node.key, node.key);
        }else if(upstream){
            this.#edge('derived', this.#entity(node.db, upstream, node.type).key, node.key, node.key, {label: 'derived from'});
        }
    }

    /**
     * The node of an entity, created as a stub if not shown.
     *
     * @param {string} db
     * @param {string} id
     * @param {string} type - known type (an existing stub of unknown type takes it)
     * @returns {EntityNode}
     */
    #entity(db, id, type){
        const key = entityKey(db, id);
        let node = this.nodes.get(key);
        if(!node){
            node = {key, kind: 'entity', db, id, type: type || UNKNOWN_TYPE, state: 'stub', expanded: false,
                meta: null, data: null, consumers: null, rev: 0};
            this.nodes.set(key, node);
        }else if(node.type === UNKNOWN_TYPE && type && type !== UNKNOWN_TYPE){
            node.type = type;
            node.rev++;
        }
        return node;
    }

    /**
     * The node of an execution, created as a stub if not shown.
     *
     * @param {string} id
     * @param {string} [db]
     * @returns {ExecutionNode}
     */
    #execution(id, db){
        const key = executionKey(id);
        let node = this.nodes.get(key);
        if(!node){
            node = {key, kind: 'execution', id, db: db || '', state: 'stub', expanded: false, record: null, preview: null, rev: 0};
            this.nodes.set(key, node);
        }else if(!node.db && db){
            node.db = db;
        }
        return node;
    }

    /**
     * Add an edge, or add an origin to an existing one.
     *
     * @param {Edge['kind']} kind
     * @param {string} source
     * @param {string} target
     * @param {string} origin - key of the node whose data gives it
     * @param {{label?: string, attribute?: string|null, index?: number|null}} [props]
     * @returns {Edge}
     */
    #edge(kind, source, target, origin, {label = '', attribute = null, index = null} = {}){
        const key = kind === 'link' ? `l|${source}|${attribute}|${index ?? ''}` : `${kind[0]}|${source}|${target}`;
        let edge = this.edges.get(key);
        if(!edge){
            edge = {key, kind, source, target, label, attribute, index, origins: new Set()};
            this.edges.set(key, edge);
        }else if(label && !edge.label){
            edge.label = label;
        }else if(label && edge.label === 'upstream'){
            edge.label = label;
        }
        edge.origins.add(origin);
        return edge;
    }

    /**
     * Remove ``belongs to`` edges between entities linked otherwise (a nested entity is merged before the link
     * edge of its container exists, so this is checked after each change).
     */
    #dropRedundantParents(){
        const linked = new Set();
        for(const e of this.edges.values()) if(e.kind === 'link'){ linked.add(`${e.source}>${e.target}`); linked.add(`${e.target}>${e.source}`); }
        for(const [key, e] of this.edges) if(e.kind === 'parent' && linked.has(`${e.source}>${e.target}`)) this.#deleteEdge(key);
    }

    /**
     * Withdraw what a node gave: edges left without any origin are removed.
     *
     * @param {string} origin - node key
     * @param {Edge['kind'][]} [kinds] - only edges of these kinds (default: all)
     */
    #removeOrigin(origin, kinds = null){
        for(const [key, edge] of this.edges){
            if(kinds && !kinds.includes(edge.kind)) continue;
            if(edge.origins.delete(origin) && edge.origins.size === 0) this.#deleteEdge(key);
        }
    }

    /**
     * Delete an edge; its ends are checked for isolation at the end of the change (``#dropIsolated``).
     *
     * @param {string} key
     */
    #deleteEdge(key){
        const edge = this.edges.get(key);
        this.touched.add(edge.source);
        this.touched.add(edge.target);
        this.edges.delete(key);
    }

    /**
     * Remove the nodes which lost their last edge during the change (not the roots, nor *keep*).
     *
     * @param {Set<string>} [keep] - nodes kept although left without edges (the collapsed node)
     * @returns {string[]} keys of the removed nodes
     */
    #dropIsolated(keep = new Set()){
        const connected = new Set();
        for(const e of this.edges.values()){ connected.add(e.source); connected.add(e.target); }
        const removed = [];
        for(const key of this.touched)
            if(this.nodes.has(key) && !connected.has(key) && !this.roots.has(key) && !keep.has(key)){
                this.nodes.delete(key);
                removed.push(key);
            }
        this.touched.clear();
        return removed;
    }
}
