/**
 * Configuration of the deployment of DTExplorer.
 *
 * The MuPIF DB API the explorer signs in to is set here, by whoever deploys the page, and deliberately **not** by a
 * page parameter: a link choosing the server could make a user send their password to a server of the link's
 * author (the former DynamicVisualizer had the same rule).
 */

/**
 * URL of the MuPIF DB REST API, relative to the page or absolute.
 *
 * The default, ``../api/``, is the API next to the page's directory: MuPIF DB serves DT Explorer under
 * ``/dt_explorer/`` and its API under ``/api/`` (``DT_EXPLORER_PATH``), so the page at ``https://server/dt_explorer/``
 * signs in to ``https://server/api/``. Being relative, it also holds behind a proxy which serves MuPIF DB under a
 * prefix (e.g. the page at ``/api/dt_explorer/`` and the API at ``/api/api/``, as in demo_infrastructure).
 *
 * For a page served elsewhere give the full URL, e.g. ``https://test.mupif.org/api/`` (the API must then allow
 * requests from the page's origin, CORS).
 *
 * @type {string}
 */
export const API_URL = '../api/';

/** Depth of the entities read when one is opened or expanded, unless the page parameter ``depth`` says otherwise
 * (``max_level`` of the API; -1: everything linked). */
export const DEFAULT_DEPTH = 2;
