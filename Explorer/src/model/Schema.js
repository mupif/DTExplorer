/**
 * Copied from EDMEditor (src/model/Schema.js, commit 45fbae8).
 *
 * The edited EDM schema: entity types, their attributes, import from and export to JSON.
 *
 * An EDM schema of MuPIF DB maps each entity type to its attributes; an attribute is either a value
 * (``dtype``, ``unit``, ``shape``, ``implicit``) or a link to another entity type (``link``, with ``shape: []``
 * for one entity or ``[-1]`` for a list). See the chapter *Entity Data Model* of the MuPIF DB documentation and
 * ``ItemSchema``/``SchemaSchema`` in ``mupifDB/api/main.py``.
 *
 * Responsibility
 * --------------
 * - ``Attribute`` and ``Schema`` hold the schema being edited (ordered: types and attributes keep the order in
 *   which they were read or added);
 * - ``Schema.fromJSON`` reads a schema as written in a file (only non-default keys) or as returned by
 *   ``GET /api/EDM/{db}/schema`` (every key, with defaults, and the automatic ``meta`` attribute);
 * - ``Schema.toJSON`` writes the minimal form (keys with default values and the automatic ``meta`` left out), with
 *   the keys of every attribute in the order they were read; ``formatSchemaJSON`` lays it out with one attribute
 *   per line, as hand-written schemas are.
 * - the editing operations (add, rename, delete and move types and attributes) keep the order; renaming a type
 *   renames the links to it, deleting a type other types link to needs their links to be deleted as well.
 *
 * Keys of an attribute unknown to MuPIF DB (e.g. ``externalize`` in older schemas) are kept in ``extra`` and
 * written back; MuPIF DB ignores them. The semantic checks (names, dtypes, links, ...) are in ``validate.js``;
 * the module has no DOM dependency.
 */

/** Value types of attributes (``ItemSchema.dtype``). @type {string[]} */
export const DTYPES = ['f', 'i', '?', 'str', 'bytes', 'object'];

/** Readable names of the value types, for the user interface. @type {Object<string,string>} */
export const DTYPE_LABELS = {f: 'float', i: 'integer', '?': 'boolean', str: 'string', bytes: 'bytes', object: 'JSON object'};

/** Keys of an attribute known to MuPIF DB, in their canonical order. @type {string[]} */
export const ITEM_KEYS = ['dtype', 'unit', 'shape', 'link', 'implicit'];

/** Name of the attribute MuPIF DB adds to every entity type. @type {string} */
export const META = 'meta';

/** Error in the structure of a schema document (not an object of objects, wrong value types of keys). */
export class SchemaFormatError extends Error {
    /**
     * @param {string} where - location in the document, e.g. ``Beam.length.shape``
     * @param {string} message - what is wrong
     */
    constructor(where, message){
        super(`${where}: ${message}`);
        this.name = 'SchemaFormatError';
        this.where = where;
    }
}

/** An editing operation which cannot be done (empty or duplicate name, deleting a type other types link to). */
export class SchemaEditError extends Error {
    /** @param {string} message - what prevents the operation */
    constructor(message){
        super(message);
        this.name = 'SchemaEditError';
    }
}

/**
 * @param {string} name - proposed name
 * @param {Map} existing - names in use
 * @param {string} what - 'entity type' or 'attribute'
 * @throws {SchemaEditError} if the name is empty or in use
 */
function checkNewName(name, existing, what){
    if(typeof name !== 'string' || name === '') throw new SchemaEditError(`The ${what} needs a name.`);
    if(existing.has(name)) throw new SchemaEditError(`There is already an ${what} ${name}.`);
}

/** @param {*} x @returns {boolean} whether x is a plain object (not null, not an array) */
function isPlainObject(x){
    return x !== null && typeof x === 'object' && !Array.isArray(x);
}

/** One attribute of an entity type: a value or a link. */
export class Attribute{
    /**
     * @param {Object} [props]
     * @param {string} [props.dtype='f'] - value type (one of DTYPES; not used by links)
     * @param {?string} [props.unit=null] - physical unit of a numeric value (astropy unit string)
     * @param {number[]} [props.shape=[]] - dimensions; ``[]`` is a scalar, ``-1`` any size
     * @param {?string} [props.link=null] - linked entity type; null for a value
     * @param {Object<string,(string|number)>} [props.implicit={}] - constant keys added to the value on reading
     * @param {Object<string,*>} [props.extra={}] - keys unknown to MuPIF DB, kept as they are
     * @param {string[]} [props.keyOrder=[]] - order of the keys as read (used when writing)
     */
    constructor({dtype = 'f', unit = null, shape = [], link = null, implicit = {}, extra = {}, keyOrder = []} = {}){
        this.dtype = dtype;
        this.unit = unit;
        this.shape = [...shape];
        this.link = link;
        this.implicit = {...implicit};
        this.extra = {...extra};
        this.keyOrder = [...keyOrder];
    }

    /** @returns {boolean} whether the attribute links to an entity type */
    isLink(){
        return this.link !== null;
    }

    /** @returns {boolean} whether the attribute is a list of links (or values of variable shape) */
    isList(){
        return this.shape.length > 0;
    }

    /** @returns {Attribute} an independent copy */
    clone(){
        return new Attribute(JSON.parse(JSON.stringify(this)));
    }

    /**
     * Read an attribute as written in a schema document.
     *
     * @param {Object} item - e.g. ``{"unit": "m", "shape": [3]}``
     * @param {string} where - location, for error messages
     * @returns {Attribute}
     * @throws {SchemaFormatError} if a known key has a value of a wrong type
     */
    static fromJSON(item, where){
        if(!isPlainObject(item))
            throw new SchemaFormatError(where, 'an attribute must be an object, e.g. {"unit": "m"}');
        const props = {extra: {}, keyOrder: Object.keys(item)};
        for(const [k, v] of Object.entries(item)){
            switch(k){
            case 'dtype':
                if(typeof v !== 'string') throw new SchemaFormatError(`${where}.dtype`, 'must be a string');
                props.dtype = v;
                break;
            case 'unit':
                if(v !== null && typeof v !== 'string') throw new SchemaFormatError(`${where}.unit`, 'must be a string or null');
                props.unit = v;
                break;
            case 'shape':
                if(!Array.isArray(v) || !v.every(Number.isInteger)) throw new SchemaFormatError(`${where}.shape`, 'must be a list of integers');
                props.shape = v;
                break;
            case 'link':
                if(v !== null && typeof v !== 'string') throw new SchemaFormatError(`${where}.link`, 'must be the name of an entity type or null');
                props.link = v;
                break;
            case 'implicit':
                if(!isPlainObject(v)) throw new SchemaFormatError(`${where}.implicit`, 'must be an object');
                props.implicit = v;
                break;
            default:
                props.extra[k] = v;
            }
        }
        return new Attribute(props);
    }

    /**
     * Write the attribute in its minimal form: keys with default values are left out; the keys come in the
     * order they were read, then the others in the canonical order.
     *
     * @returns {Object}
     */
    toJSON(){
        const values = {};
        if(this.dtype !== 'f') values.dtype = this.dtype;
        if(this.unit !== null) values.unit = this.unit;
        if(this.shape.length > 0) values.shape = [...this.shape];
        if(this.link !== null) values.link = this.link;
        if(Object.keys(this.implicit).length > 0) values.implicit = {...this.implicit};
        Object.assign(values, this.extra);
        const out = {};
        for(const k of [...this.keyOrder, ...ITEM_KEYS, ...Object.keys(this.extra)])
            if(k in values && !(k in out)) out[k] = values[k];
        return out;
    }

    /**
     * @returns {boolean} whether this is the attribute MuPIF DB adds as ``meta`` (``dtype: object``, nothing else)
     */
    isAutomaticMeta(){
        return this.dtype === 'object' && this.unit === null && this.shape.length === 0 && this.link === null &&
            Object.keys(this.implicit).length === 0 && Object.keys(this.extra).length === 0;
    }
}

/** An EDM schema: entity types (ordered) with their attributes (ordered). */
export class Schema{
    constructor(){
        /** Entity type name → (attribute name → Attribute). @type {Map<string, Map<string, Attribute>>} */
        this.types = new Map();
    }

    /** @returns {string[]} names of the entity types, in order */
    typeNames(){
        return [...this.types.keys()];
    }

    /**
     * @param {string} type - entity type name
     * @returns {Map<string, Attribute>} its attributes
     * @throws {Error} if there is no such type
     */
    attributes(type){
        const attrs = this.types.get(type);
        if(!attrs) throw new Error(`No entity type ${type}.`);
        return attrs;
    }

    /** @returns {Schema} an independent copy */
    clone(){
        return Schema.fromJSON(this.toJSON());
    }

    // --- editing operations ---------------------------------------------------------------------------------
    // They keep the order of types and attributes, refuse empty and duplicate names (SchemaEditError) and leave
    // everything else to the validation (e.g. names which are not identifiers are allowed, but reported).

    /**
     * Links pointing to an entity type.
     *
     * @param {string} type - entity type name
     * @returns {{type: string, attribute: string}[]} the link attributes (of any type, the type itself included)
     */
    incomingLinks(type){
        const links = [];
        for(const [t, attrs] of this.types)
            for(const [name, attr] of attrs)
                if(attr.link === type) links.push({type: t, attribute: name});
        return links;
    }

    /**
     * Add an entity type without attributes.
     *
     * @param {string} name
     * @param {number} [index] - position among the types (default: last)
     * @throws {SchemaEditError} for an empty or existing name
     */
    addType(name, index = this.types.size){
        checkNewName(name, this.types, 'entity type');
        const entries = [...this.types];
        entries.splice(index, 0, [name, new Map()]);
        this.types = new Map(entries);
    }

    /**
     * Rename an entity type (keeping its position); links pointing to it are renamed too.
     *
     * @param {string} oldName
     * @param {string} newName
     * @throws {SchemaEditError} for an empty or existing new name
     */
    renameType(oldName, newName){
        this.attributes(oldName);
        if(newName === oldName) return;
        checkNewName(newName, this.types, 'entity type');
        this.types = new Map([...this.types].map(([t, a]) => [t === oldName ? newName : t, a]));
        for(const attrs of this.types.values())
            for(const attr of attrs.values())
                if(attr.link === oldName) attr.link = newName;
    }

    /**
     * Delete an entity type.
     *
     * @param {string} name
     * @param {Object} [options]
     * @param {boolean} [options.removeIncomingLinks=false] - also delete the link attributes of other types
     *     pointing to it; without it, such links make the deletion fail
     * @returns {{type: string, attribute: string}[]} the link attributes deleted with it
     * @throws {SchemaEditError} if other types link to it and removeIncomingLinks is false
     */
    deleteType(name, {removeIncomingLinks = false} = {}){
        this.attributes(name);
        const incoming = this.incomingLinks(name).filter(l => l.type !== name);
        if(incoming.length > 0 && !removeIncomingLinks)
            throw new SchemaEditError(`${name} is linked from ${incoming.map(l => `${l.type}.${l.attribute}`).join(', ')}.`);
        for(const l of incoming) this.types.get(l.type).delete(l.attribute);
        this.types.delete(name);
        return incoming;
    }

    /**
     * Move an entity type to another position.
     *
     * @param {string} name
     * @param {number} index - new position
     */
    moveType(name, index){
        this.attributes(name);
        const entries = [...this.types].filter(([t]) => t !== name);
        entries.splice(index, 0, [name, this.types.get(name)]);
        this.types = new Map(entries);
    }

    /**
     * Add an attribute to an entity type.
     *
     * @param {string} type
     * @param {string} name
     * @param {Attribute} [attr] - default: a float value
     * @param {number} [index] - position among the attributes (default: last)
     * @throws {SchemaEditError} for an empty or existing name
     */
    addAttribute(type, name, attr = new Attribute(), index){
        const attrs = this.attributes(type);
        checkNewName(name, attrs, 'attribute');
        const entries = [...attrs];
        entries.splice(index ?? entries.length, 0, [name, attr]);
        this.types.set(type, new Map(entries));
    }

    /**
     * Rename an attribute (keeping its position).
     *
     * @param {string} type
     * @param {string} oldName
     * @param {string} newName
     * @throws {SchemaEditError} for an empty or existing new name
     */
    renameAttribute(type, oldName, newName){
        const attrs = this.attributes(type);
        this.attribute(type, oldName);
        if(newName === oldName) return;
        checkNewName(newName, attrs, 'attribute');
        this.types.set(type, new Map([...attrs].map(([n, a]) => [n === oldName ? newName : n, a])));
    }

    /**
     * @param {string} type
     * @param {string} name
     * @returns {Attribute}
     * @throws {Error} if there is no such attribute
     */
    attribute(type, name){
        const attr = this.attributes(type).get(name);
        if(!attr) throw new Error(`No attribute ${type}.${name}.`);
        return attr;
    }

    /**
     * Replace the definition of an attribute.
     *
     * @param {string} type
     * @param {string} name
     * @param {Attribute} attr
     */
    setAttribute(type, name, attr){
        this.attribute(type, name);
        this.attributes(type).set(name, attr);
    }

    /**
     * Delete an attribute.
     *
     * @param {string} type
     * @param {string} name
     */
    deleteAttribute(type, name){
        this.attribute(type, name);
        this.attributes(type).delete(name);
    }

    /**
     * Move an attribute to another position within its type.
     *
     * @param {string} type
     * @param {string} name
     * @param {number} index - new position
     */
    moveAttribute(type, name, index){
        const attr = this.attribute(type, name);
        const entries = [...this.attributes(type)].filter(([n]) => n !== name);
        entries.splice(index, 0, [name, attr]);
        this.types.set(type, new Map(entries));
    }

    /**
     * A name for a new type or attribute: *base*, or *base* with the first free number appended.
     *
     * @param {string} base - e.g. 'NewType'
     * @param {?string} [type] - entity type for an attribute name; null for a type name
     * @returns {string}
     */
    freeName(base, type = null){
        const taken = type === null ? this.types : this.attributes(type);
        if(!taken.has(base)) return base;
        for(let i = 2; ; i++) if(!taken.has(`${base}${i}`)) return `${base}${i}`;
    }

    /**
     * Read a schema document: a file (minimal form) or the response of ``GET /api/EDM/{db}/schema`` (every key
     * with its default, and ``meta`` in every type). The automatic ``meta`` attribute is dropped; a ``meta`` which
     * differs from it is kept (and reported by the validation).
     *
     * @param {Object} doc - entity type → attribute → attribute object
     * @returns {Schema}
     * @throws {SchemaFormatError} if the document does not have this structure
     */
    static fromJSON(doc){
        if(!isPlainObject(doc))
            throw new SchemaFormatError('schema', 'must be an object mapping entity types to their attributes');
        const schema = new Schema();
        for(const [type, attrs] of Object.entries(doc)){
            if(!isPlainObject(attrs))
                throw new SchemaFormatError(type, 'an entity type must be an object mapping attribute names to attributes');
            const map = new Map();
            for(const [name, item] of Object.entries(attrs)){
                const attr = Attribute.fromJSON(item, `${type}.${name}`);
                if(name === META && attr.isAutomaticMeta()) continue;
                map.set(name, attr);
            }
            schema.types.set(type, map);
        }
        return schema;
    }

    /**
     * Write the schema in its minimal form (see ``Attribute.toJSON``), types and attributes in order.
     *
     * @returns {Object} entity type → attribute → attribute object
     */
    toJSON(){
        const doc = {};
        for(const [type, attrs] of this.types){
            doc[type] = {};
            for(const [name, attr] of attrs) doc[type][name] = attr.toJSON();
        }
        return doc;
    }
}

/**
 * Lay out a schema document as hand-written schemas are: one entity type per block, one attribute per line.
 *
 * @param {Object} doc - schema document (e.g. ``Schema.toJSON()``)
 * @returns {string} JSON text, ending with a newline
 */
export function formatSchemaJSON(doc){
    const types = Object.entries(doc).map(([type, attrs]) => {
        const entries = Object.entries(attrs);
        if(entries.length === 0) return `  ${JSON.stringify(type)}: {}`;
        const width = Math.max(...entries.map(([name]) => JSON.stringify(name).length));
        const lines = entries.map(([name, item]) => {
            const key = (JSON.stringify(name) + ':').padEnd(width + 2);
            const body = Object.keys(item).length === 0 ? '{}' :
                '{ ' + Object.entries(item).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ') + ' }';
            return `    ${key}${body}`;
        });
        return `  ${JSON.stringify(type)}: {\n${lines.join(',\n')}\n  }`;
    });
    return types.length === 0 ? '{}\n' : `{\n${types.join(',\n')}\n}\n`;
}
