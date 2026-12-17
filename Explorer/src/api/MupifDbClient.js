/**
 * Copied from EDMEditor (src/api/MupifDbClient.js, commit 45fbae8); changed: errors obtaining a token are marked ``auth``.
 *
 * Client of the MuPIF DB REST API for the EDM editor.
 *
 * Authentication follows the EDM Visualizer (``DynamicVisualizer/index.html``) and ``getAuthToken()`` of the
 * Python client (``mupifDB/api/client_mupif.py``): ``POST login`` with the e-mail and password (form data) gives a
 * bearer token; it is refreshed (``POST refresh_token``) within 15 minutes of its expiry and renewed by a new login
 * when it expired; a request refused with 401 is repeated once after logging in again. The credentials are kept
 * in memory only (never stored).
 *
 * Errors are ``ApiError`` with the HTTP status and the reason given by the API (``detail``; ``message`` for the
 * 422 of an invalid request body).
 *
 * The module has no DOM dependency; ``fetch`` is passed in (the browser's, or a fake in the tests).
 */

/** An error answer of the API (or a failed request). */
export class ApiError extends Error {
    /**
     * @param {number} status - HTTP status (0: no answer)
     * @param {string} message - reason
     */
    constructor(status, message){
        super(message);
        this.name = 'ApiError';
        this.status = status;
    }
}

/**
 * Expiry time of a token: ``expires_at`` of the login answer, or the ``exp`` claim of the JWT.
 *
 * @param {{access_token: string, expires_at?: string}} token
 * @returns {number} milliseconds since the epoch; 0 if unknown
 */
export function tokenExpiration(token){
    if(token.expires_at){
        // ISO time with microseconds; Date.parse takes milliseconds only
        const t = Date.parse(token.expires_at.replace(/(\.\d{3})\d+/, '$1'));
        if(Number.isFinite(t)) return t;
    }
    try{
        const payload = token.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const exp = JSON.parse(atob(payload)).exp;
        if(Number.isFinite(exp)) return exp * 1000;
    }catch{ /* not a decodable JWT */ }
    return 0;
}

/**
 * @param {Response} response - an error response
 * @returns {Promise<string>} the reason given by the API
 */
async function reasonOf(response){
    const text = await response.text().catch(() => '');
    try{
        const body = JSON.parse(text);
        const reason = body.detail ?? body.message;
        if(typeof reason === 'string') return reason;
        if(reason !== undefined) return JSON.stringify(reason);
    }catch{ /* not JSON */ }
    return text || `HTTP ${response.status} ${response.statusText ?? ''}`.trim();
}

export class MupifDbClient{
    /**
     * @param {string} apiUrl - URL of the API, e.g. ``https://test.mupif.org/api/`` (a missing final ``/`` is added)
     * @param {Object} [options]
     * @param {typeof fetch} [options.fetch] - default: the global fetch
     * @param {function(): number} [options.now] - current time in ms (tests)
     */
    constructor(apiUrl, {fetch = globalThis.fetch.bind(globalThis), now = () => Date.now()} = {}){
        this.apiUrl = apiUrl.endsWith('/') ? apiUrl : apiUrl + '/';
        this.fetch = fetch;
        this.now = now;
        this.credentials = null;
        this.token = null;
        this.expiresAt = 0;
        /** Pending token request shared by concurrent callers. @type {?Promise} */
        this.tokenPromise = null;
    }

    // --- authentication --------------------------------------------------------------------------------------

    /**
     * Log in (and keep the credentials in memory for renewing the token).
     *
     * @param {string} username - e-mail of the account
     * @param {string} password
     * @throws {ApiError} if the API refuses the credentials
     */
    async login(username, password){
        this.credentials = {username, password};
        this.token = null;
        await this.getToken();
    }

    /** Forget the credentials and the token. */
    logout(){
        this.credentials = null;
        this.token = null;
        this.expiresAt = 0;
    }

    /** @returns {boolean} whether credentials are set */
    isLoggedIn(){
        return this.credentials !== null;
    }

    /**
     * @param {string} endpoint - ``login`` or ``refresh_token``
     * @param {RequestInit} init
     */
    async tokenRequest(endpoint, init){
        const response = await this.fetch(this.apiUrl + endpoint, {method: 'POST', ...init});
        if(!response.ok) throw new ApiError(response.status, await reasonOf(response));
        const body = await response.json();
        if(!body.access_token) throw new ApiError(response.status, `${endpoint}: the answer has no access token`);
        this.token = body;
        this.expiresAt = tokenExpiration(body);
    }

    /**
     * A valid token: logs in without one (or when it is about to expire), refreshes it within 15 minutes of
     * its expiry; concurrent callers share one request.
     *
     * @param {Object} [options]
     * @param {boolean} [options.forceLogin=false]
     * @returns {Promise<{access_token: string}>}
     */
    getToken({forceLogin = false} = {}){
        if(!this.credentials) return Promise.reject(new ApiError(401, 'Not logged in.'));
        this.tokenPromise ??= (async () => {
            const now = this.now();
            if(forceLogin || !this.token || now > this.expiresAt - 10 * 1000){
                await this.getTokenByLogin();
            }else if(now > this.expiresAt - 15 * 60 * 1000){
                try{
                    await this.tokenRequest('refresh_token', {
                        headers: {'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${this.token.access_token}`},
                    });
                }catch{
                    await this.getTokenByLogin();
                }
            }
            return this.token;
        })().catch(err => {
            // the session cannot be renewed (e.g. the password changed): the application asks to sign in again
            err.auth = true;
            throw err;
        }).finally(() => { this.tokenPromise = null; });
        return this.tokenPromise;
    }

    /** Log in with the kept credentials (form data, as OAuth2PasswordRequestForm of the API expects). */
    async getTokenByLogin(){
        await this.tokenRequest('login', {
            headers: {'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json'},
            body: new URLSearchParams({grant_type: 'password', username: this.credentials.username, password: this.credentials.password}).toString(),
        });
    }

    /**
     * An authenticated request; a 401 is repeated once after a new login.
     *
     * @param {string} method - GET, POST, PUT
     * @param {string} path - relative to the API URL, e.g. ``EDM/dms1/schema``
     * @param {Object} [options]
     * @param {Object<string,*>} [options.query] - query parameters
     * @param {*} [options.json] - JSON body
     * @returns {Promise<*>} the JSON answer
     * @throws {ApiError}
     */
    async request(method, path, {query = null, json = undefined} = {}){
        const url = new URL(path, this.apiUrl);
        for(const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, String(v));
        const send = async () => {
            const token = await this.getToken();
            const headers = {Authorization: `Bearer ${token.access_token}`, Accept: 'application/json'};
            if(json !== undefined) headers['Content-Type'] = 'application/json';
            try{
                return await this.fetch(url.toString(), {method, headers, body: json === undefined ? undefined : JSON.stringify(json)});
            }catch(err){
                throw new ApiError(0, `${this.apiUrl} cannot be reached (${err.message}).`);
            }
        };
        let response = await send();
        if(response.status === 401){
            this.token = null;
            response = await send();
        }
        if(!response.ok) throw new ApiError(response.status, await reasonOf(response));
        return response.json();
    }

    // --- EDM schema ------------------------------------------------------------------------------------------

    /** @param {string} db @returns {string} path of an EDM database */
    static edm(db){
        return `EDM/${encodeURIComponent(db)}`;
    }

    /** @returns {Promise<string[]>} names of the EDM databases (``GET EDM/``) */
    listDatabases(){
        return this.request('GET', 'EDM/');
    }

    /**
     * @param {string} db
     * @returns {Promise<Object>} the schema document as stored (every key, with ``meta``)
     */
    getSchema(db){
        return this.request('GET', `${MupifDbClient.edm(db)}/schema`);
    }

    /**
     * Validate a schema as saving it would, without saving it (``dry_run``; no administrator rights needed).
     *
     * @param {string} db
     * @param {Object} doc - schema document
     * @returns {Promise<Object>} the schema as it would be stored
     * @throws {ApiError} with the reason if MuPIF DB refuses it (422: invalid body, e.g. a unit; 400: names)
     */
    validateSchema(db, doc){
        return this.request('POST', `${MupifDbClient.edm(db)}/schema`, {query: {dry_run: true}, json: doc});
    }

    /**
     * Save a schema, replacing the stored one (administrator rights needed).
     *
     * @param {string} db
     * @param {Object} doc - schema document
     */
    async saveSchema(db, doc){
        await this.request('POST', `${MupifDbClient.edm(db)}/schema`, {query: {force: true}, json: doc});
    }

    /**
     * @param {string} db
     * @returns {Promise<{types: Object, collectionsWithoutType: Object}>} how the stored data use the schema
     */
    getUsage(db){
        return this.request('GET', `${MupifDbClient.edm(db)}/schema/usage`);
    }
}
