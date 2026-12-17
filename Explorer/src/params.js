/**
 * The page parameters of the explorer and the entity it opens first (no DOM; tested in Node).
 *
 * As in the interactive browser: ``db``, ``type``, ``id`` name the entity opened after signing in, ``depth`` the
 * depth of the links read (``max_level``; ``-1`` all). Without any of ``db``/``type``/``id`` the configured default
 * entity is opened (``DEFAULT_ENTITY`` of ``config.js``); with an incomplete choice (e.g. ``db`` alone), or without
 * a default, the *Open entity* dialog starts, preselecting what was given.
 *
 * The MuPIF DB server is not a page parameter: it is ``API_URL`` of ``config.js`` (see there why).
 */

/**
 * @param {URLSearchParams} params
 * @param {number} defaultDepth
 * @returns {{db: ?string, type: ?string, id: ?string, depth: number}} the page parameters
 */
export function pageParameters(params, defaultDepth){
    const depth = Number.parseInt(params.get('depth') ?? '', 10);
    return {db: params.get('db'), type: params.get('type'), id: params.get('id'),
        depth: Number.isFinite(depth) ? (depth < 0 ? -1 : depth) : defaultDepth};
}

/**
 * @param {{db: ?string, type: ?string, id: ?string}} p - page parameters
 * @param {?{db: string, type: string, id: string}} defaults - ``DEFAULT_ENTITY``
 * @returns {?{db: string, type: string, id: string}} the entity to open; null: start with the Open entity dialog
 */
export function startEntity(p, defaults){
    if(p.type && p.id && (p.db || defaults?.db)) return {db: p.db || defaults.db, type: p.type, id: p.id};
    if(!p.db && !p.type && !p.id && defaults) return {...defaults};
    return null;
}
