# DT Explorer — Digital Twin Explorer

Browser-based tools for exploring the **Digital Twins** stored in MuPIF DB: the entities of its **Entity Data Model (EDM)**. They show how entities are composed, which entities they were derived from, which workflow executions produced them, and which executions used them as input.

The repository was called *EDMVisualizer* before (`github.com/mupif/EDMVisualizer` redirects here). It contains three independent tools:

| Tool | File | Purpose |
|---|---|---|
| **Explorer** | [`Explorer/index.html`](Explorer/index.html) | The interactive browser rebuilt in the look and feel of the [EDM Editor](https://github.com/mupif/EDMEditor), with the same functions, a light and a dark theme, a minimap and a collapsible sidebar; no CDN. See [Explorer](#explorer). |
| **Interactive browser** | [`DynamicVisualizer/index.html`](DynamicVisualizer/index.html) | Explore an entity graph step by step: expand and collapse nodes, follow executions, and inspect metadata and full data in a side panel. |
| **Static visualizer** | [`StaticVisualizer/index.html`](StaticVisualizer/index.html) | Show the context of a selected entity as a compact Graphviz graph: entity types, labels and IDs, and their links to other entities and executions. It is meant for linking from or embedding in other pages. |

All tools talk directly to the MuPIF DB REST API and use the same authentication as the Python client [`mupifDB/api/client_mupif.py`](https://github.com/mupif/mupifDB/blob/master/mupifDB/api/client_mupif.py).

## Explorer

![Explorer: entities, executions using them, and the inspector of an execution](Explorer/doc/explorer-light.png)

The Explorer does what the [interactive browser](#interactive-browser) does, in the look of the EDM Editor:

- **Entities** are boxes: the header shows the type and a short ID, and the rows show the stored values and the links. A list of links reads `name[n] → Type`; each item gets its own edge, labelled `[i]`. Link edges start from their row and have a diamond at the container. A box with many values starts folded: click ▾/▸ to fold or unfold it.
- **Stubs** are dashed headers without rows. They stand for entities known only by their ID: linked entities, the upstream, the parent, or the roots of an execution.
- **Executions** are orange hexagons showing `⚙ workflow vN` and the status. They are dashed until their details are loaded.
- **Groups** are double-outlined hexagons, `⚙ N executions / use this entity`. When more executions use an entity than are drawn, they are listed page by page in the inspector.
- **Edges**:
  - links: gray;
  - **belongs to** (`meta.parent`, only when the two entities are not linked otherwise): purple, dashed;
  - **derived from** (upstream without an execution): orange, dashed;
  - the inputs and outputs of executions: orange, labelled with the `EDMMapping` root.
- The entities you opened have a blue mark on their left edge.

### Running

**Served by MuPIF DB.** MuPIF DB serves the Explorer under `/dt_explorer/` (e.g. `https://test.mupif.org/dt_explorer/`) when the environment variable `DT_EXPLORER_PATH` of its API names the `Explorer/` directory of this repository. The page then signs in to the API next to it, and nothing needs configuring.

**Served elsewhere.** Serve the repository with any static web server and open `Explorer/index.html`. Set the server in [`Explorer/src/config.js`](Explorer/src/config.js):

| Constant | Default | Meaning |
|---|---|---|
| `API_URL` | `../api/` | The MuPIF DB REST API, relative to the page or absolute. The default is the API next to the page's directory: `/api/` for `/dt_explorer/`, and it also works behind a proxy that serves MuPIF DB under a prefix. For a page served elsewhere, give the full URL (the API must then allow requests from the page's origin, CORS). |
| `DEFAULT_DEPTH` | `2` | Levels of links read when an entity is opened or expanded (`max_level`) |
| `DEFAULT_ENTITY` | `dms_sysbet01` / `Calibration` / `6ab514418294832e099ab9d8` | Entity opened when the page parameters name none. `null` starts with the Open entity dialog. |
| `CONSUMERS_SHOWN_DIRECTLY` | `10` | Up to this many executions using an entity are drawn as nodes; more are grouped into one node |
| `CONSUMERS_PAGE_SIZE` | `20` | Executions per page in the list of a group |

The server is deliberately **not** a page parameter. A crafted link could otherwise make the sign-in dialog send your password to another server.

### Use

- **Sign in** with your MuPIF DB e-mail and password when the page asks. The password stays in the page's memory only, to renew the session. If the session cannot be renewed, the page asks again, keeps the graph and repeats the request.
- **Open an entity** with the page parameters, or with File › Open entity… (**Open…**). In the dialog, choose the database and the entity type, then pick an entity from the list (in storage order, with the end date of the execution that created it) or type its ID. Each entity you open is added to the graph.

  ![Open entity dialog](Explorer/doc/open-entity.png)
- **Expand** a node with its **+** button or a double click:
  - a stub, or an entity whose links are not shown, is read to the chosen depth (toolbar **Depth**);
  - an execution's details are loaded, and all its `EDMMapping` roots are linked to it.

  The node is selected and the view follows what was added. On an expanded entity, **−** collapses it, as the interactive browser does: the entity becomes a stub again, the edges its data gave are removed, and nodes left without edges disappear. Executions are not collapsed.
- **Find executions using this entity** (context menu, or **➡ Find executions** under *Used by* in the inspector):
  - up to `CONSUMERS_SHOWN_DIRECTLY` executions are drawn as stubs labelled with their workflow and status;
  - more are drawn as one group. Select the group to list them `CONSUMERS_PAGE_SIZE` at a time (only the records of the page shown are read). **+ Add** adds one execution to the graph, **+ Add this page** all of the page.

  ![The executions using a beam, listed page by page](Explorer/doc/group-list.png)
- **Inspect**: click a node, a row or an edge. The sidebar shows the full ID with **Copy**, and two tabs:
  - **Metadata**:
    - for an entity: type, database, state, parent, upstream, the execution that produced it (its status once loaded, else **Load execution details**), *Used by*, and the other keys of `meta`;
    - for an execution: workflow, status, requester, dates, duration, attempts, its EDM roots, and the inputs and outputs (each `EDMPath` links to its entity);
    - for a group: its list;
    - for an edge: the relation and both ends.
  - **Data**: the stored JSON as a tree, with a search box (Enter moves to the next match). IDs of nodes in the graph are links: clicking one selects the node, centres it and zooms in.
- **Right click** a node for the same actions, plus Inspect, Show data and Center.
- **View** menu: Fit, Arrange (lays everything out anew; nodes you moved otherwise keep their place), Sidebar, Minimap, and the light, dark or system theme.

![Explorer in the dark theme](Explorer/doc/explorer-dark.png)

The page parameters are those of the interactive browser (`db`, `type`, `id`, `depth`; see [Page parameters](#page-parameters-linking-and-embedding)), so links can point to either page. The execution roots are classified as MuPIF DB does: a root is an output when the execution creates it (`createFrom` or `createNew`, `EDMMapping_Model.isOutput()`) or writes to it.

### Tests

Unit tests (graph model, box contents, layout, page parameters, JSON search, API requests; Node 22, no dependencies):

```bash
npm test
```

The browser test, [`Explorer/tests/browser/explorer.mjs`](Explorer/tests/browser/explorer.mjs), drives headless Chromium against a running MuPIF DB API. Its header lists the data it expects. By default it serves its own copy of the page and replaces `config.js` with one pointing to `API_URL`. With `PAGE_URL` it tests a deployed page instead. It only reads.

```bash
CHROME=/path/to/chrome-headless-shell API_URL=http://127.0.0.1:8005/api/ API_USER=… API_PASSWORD=… \
EDM_DB=… BEAMSTATE_ID=… CLONE_ID=… EXECUTION_ID=… MATERIAL_ID=… npm run test:browser
```

The rest of this document describes the interactive browser and the static visualizer. They load their libraries from CDNs, and their API URL is a constant in the page (default `https://test.mupif.org/api/`).

## Prerequisites

- **A modern web browser**: a current version of Chrome, Edge, Firefox or Safari.
- **A MuPIF DB account** on the target server. The username is your e-mail address.
- **Network access** to the MuPIF DB API and to the CDNs the pages load their libraries from:
  - Interactive browser: Cytoscape.js, dagre, cytoscape-dagre and JSONEditor (cdnjs.cloudflare.com, cdn.jsdelivr.net).
  - Static visualizer: Viz.js, the Graphviz build for the browser (cdn.jsdelivr.net).
- **Optional:** Python 3 or any other static file server, to serve the pages over `http://localhost` (recommended, see below).

There is nothing to build and no server-side component.

## Installation

```bash
git clone https://github.com/mupif/DTExplorer.git
cd DTExplorer
```

Serve the directory with any static web server, for example:

```bash
python3 -m http.server 8000
```

Then open:

- Interactive browser: <http://localhost:8000/DynamicVisualizer/index.html>
- Static visualizer: <http://localhost:8000/StaticVisualizer/index.html>

Opening the files directly from disk (`file://…`) may also work, but serving them from `localhost` is more reliable. Some browser features, such as the clipboard used by the **Copy** button, are only available on `http://localhost` or HTTPS.

## Configuration

Settings are constants at the top of the `<script>` block of each page.

**Interactive browser** (`DynamicVisualizer/index.html`):

| Constant | Default | Meaning |
|---|---|---|
| `API_ROOT_URL` | `https://test.mupif.org/api/` | Base URL of the MuPIF DB API |
| `EDM_DB_NAME` | `dms_sysbet01` | Default EDM database |
| `INITIAL_NODE_TYPE` | `Calibration` | Type of the entity shown after sign-in |
| `INITIAL_NODE_ID` | `6ab514418294832e099ab9d8` | ID of the entity shown after sign-in |
| `API_QUERY_PARAMS` | `?max_level=2&tracking=false&meta=true` | Query used when fetching an entity; `max_level` controls how many nested levels are loaded at once |
| `CONSUMERS_SHOWN_DIRECTLY` | `10` | Up to this many executions using an entity are drawn as nodes; more are grouped into one node |
| `CONSUMERS_PAGE_SIZE` | `20` | Executions per page in the list of a grouped node |

The database, initial entity and depth can also be set per link with [page parameters](#page-parameters-linking-and-embedding). These constants are the fallbacks.

**Static visualizer** (`StaticVisualizer/index.html`):

| Constant | Default | Meaning |
|---|---|---|
| `API_ROOT_URL` | `https://test.mupif.org/api/` | Base URL of the MuPIF DB API |
| `DEFAULT_ENTITY` | `dms_sysbet01` / `Calibration` / `6ab514418294832e099ab9d8` / depth `2` | Entity and depth used when the page parameters don't specify them |

## Usage

### Signing in

Both pages open with a **Sign in to MuPIF DB** dialog. After a successful sign-in:

- The page keeps your credentials **in memory only**; nothing is written to browser storage. Closing or reloading the page signs you out.
- The access token is refreshed automatically shortly before it expires. If refreshing fails, or the server rejects the token, the page signs in again with the stored credentials.
- If signing in again fails (for example, because the password changed), the sign-in dialog reappears. In the interactive browser, the graph you have built is kept.

### Interactive browser

After sign-in, the configured initial entity is loaded and laid out left to right.

**Mouse actions**

- **Left-click** a node or edge to show it in the **Inspector** on the right.
- **Right-click** a node or edge for actions:
  - **➕ Fetch & Expand**: loads an unloaded entity, or the details of an execution, and adds the related entities to the graph.
  - **➖ Collapse Data**: turns a loaded node back into a stub and removes its edges.
  - **➡ Find executions using this entity**: adds the executions that took the entity as input (see [Forward: executions using an entity](#forward-executions-using-an-entity)). Not offered for entities of unknown type.
  - **👁️ Inspect in Sidebar**: same as left-click.
- Scroll to zoom and drag to pan.

**Graph legend**

| Element | Meaning |
|---|---|
| Filled blue node `[-] Type` | Loaded entity |
| White node with blue outline `[+] …` | Entity that is referenced but not loaded yet |
| Light-blue edge with diamond | Composition: the entity contains the linked entity (`contains: <attribute>`) |
| Purple dashed edge `belongs to` | Link to the parent entity |
| Orange edge `derived from` | Upstream entity with no recorded execution |
| White hexagon, orange dashed outline `⚙ Execution` | Execution that produced the entity; details not loaded yet |
| Orange hexagon `⚙ Workflow vN / Status` | Execution with loaded details; orange edges link its inputs and outputs |
| White hexagon, orange double outline `⚙ N executions use this entity` | Group of executions using the entity as input; select it to list them |

**Inspector**

The header shows the selected element's type and full ID, with a **📋 Copy** button. Below it are two tabs:

- **Metadata**:
  - *Entity:* type, database, parent, upstream and execution IDs, and whether the data is loaded. IDs that are in the graph are links that select and centre the element. If the execution's details are not loaded yet, a **⬇ Load execution details** button is shown; once they are loaded, the workflow and a status badge appear next to the execution. **Used by** has a **➡ Find executions** button; after the lookup it shows the number of executions using the entity and links to them.
  - *Execution:* workflow and version, status, requester, created/submitted/started/ended times, duration and attempts, plus **Inputs** and **Outputs** tables (Name, EDMPath, Units, Value). Each EDMPath links to the entity it maps to.
  - *Executions using an entity* (grouped node): the executions page by page, with workflow, status and creation date. **＋ Add** adds one execution to the graph, **＋ Add this page** all on the page; executions already in the graph link to their node.
  - *Other links:* relation type and its From/To entities.
- **Data**: the complete JSON of the selected element in a searchable tree. String values that match IDs of nodes in the graph are highlighted; clicking one jumps to that node.

The selected tab stays active as you click through the graph.

### Static visualizer

The static visualizer gives a compact picture of an entity's **context**, not its data. It is meant to be linked to or embedded in other pages. It has no controls of its own: the entity and the traversal depth come from the [page parameters](#page-parameters-linking-and-embedding).

After you sign in, the page fetches the entity up to the configured depth, the executions that produced the fetched entities, and the first few executions that use the selected entity as input (`consumers` parameter). It then renders a Graphviz graph:

- **Entities** show only their type, their `label` attribute (if they have one) and a shortened ID (e.g. `6ab514…`). The selected entity is filled dark blue. Hover over an entity to see its full ID.
- **Entities beyond the traversal depth** (referenced but not fetched) are grey dashed boxes showing their type, if it is known, and their shortened ID.
- **Edges:**
  - composition, labelled with the attribute name and drawn with a diamond on the container;
  - `belongs to`, for a parent outside the fetched tree;
  - `derived from`, for an upstream entity without an execution;
  - executions, as hexagon nodes labelled `⚙ <workflow>`, version, status and the shortened execution ID, linked from their inputs and to their outputs. Hover over an execution node to see its full ID.
  - executions using the selected entity beyond the `consumers` limit, counted in one dashed `+N more executions` hexagon.

If the page was given a `link`, clicking the graph opens it.

### Page parameters (linking and embedding)

Other web pages can open either tool, or embed it in an `<iframe>`, and choose what it shows with URL query parameters. Parameter values must be URL-encoded. The user still signs in on the opened page.

| Parameter | Interactive browser | Static visualizer | Meaning |
|---|---|---|---|
| `db` | ✓ | ✓ | EDM database (default `dms_sysbet01`) |
| `type` | ✓ | ✓ | Entity type of the initial entity |
| `id` | ✓ | ✓ | Entity ID of the initial entity |
| `depth` | ✓ (default `2`) | ✓ (default `2`) | Traversal depth: `max_level` of the EDM query; `-1` = full depth. In the interactive browser it applies to every Fetch & Expand. |
| `link` |  | ✓ | Optional URL opened when the user clicks the graph. `{db}`, `{type}`, `{id}` and `{depth}` are replaced by the rendered entity's values. Relative URLs are resolved against the static visualizer page. Only `http(s)` URLs are accepted. |
| `target` |  | ✓ | Where `link` opens: `_blank` (default, new tab or window), `_self`, `_top` (whole page when embedded), or a window name to reuse the same tab |
| `consumers` |  | ✓ | How many executions using the selected entity as input to draw (default `5`; `0` = none). The others are counted in a `+N more executions` node. |

The API URL is intentionally **not** a parameter. Otherwise, a crafted link could make the sign-in dialog send the user's password to a different server.

Examples:

```text
DynamicVisualizer/index.html?db=dms_sysbet01&type=BeamState&id=647718cbe054fab36036d16a&depth=-1

StaticVisualizer/index.html?type=Calibration&id=6ab514418294832e099ab9d8&depth=1&link=..%2FDynamicVisualizer%2Findex.html%3Ftype%3D%7Btype%7D%26id%3D%7Bid%7D
```

The second example shows the context of the Calibration entity one level deep. Clicking it opens the interactive browser for the same entity in a new tab.

Build such URLs with `URLSearchParams`, which takes care of the encoding:

```html
<iframe id="edm-graph" width="100%" height="500"></iframe>
<script>
  const params = new URLSearchParams({
    type: 'Calibration',
    id: '6ab514418294832e099ab9d8',
    depth: '1',
    link: '../DynamicVisualizer/index.html?type={type}&id={id}',  // open the interactive browser on click
    target: '_blank'
  });
  document.getElementById('edm-graph').src = `StaticVisualizer/index.html?${params}`;
</script>
```

## How executions are drawn

An entity whose `meta` contains `execution` was produced by a MuPIF workflow execution. Both tools fetch the execution from `GET /api/executions/{id}` and draw it as a single hexagonal **execution node** (shared by all entities with the same execution), so N inputs and M outputs need N+M edges instead of N×M:

- **Upstream entity → execution → entity** when the entity has `meta.upstream`. Without upstream, the execution node points to the entity.
- **Inputs → execution → outputs** for the entities listed in the execution's `EDMMapping` (edge labels are the mapping names):
  - A mapping is an **output** when an `OutputsData` item writes to it (the first segment of its `EDMPath`, e.g. `C` in `C.q1`, equals the mapping `Name`), or when `createNew` contains an ID.
  - All other mappings are **inputs**.
  - An entity that is both input and output (updated in place) is drawn only as an output: **execution → entity**.

Mapped entities that are not yet in the graph are added as unloaded nodes. In the static visualizer, an execution that cannot be fetched is drawn as a dashed `⚙ execution` node, and the rest of the graph is still rendered.

### Forward: executions using an entity

The steps above trace an entity **backwards**, to the execution that produced it and that execution's inputs. To trace **forwards**, the tools ask `GET /api/EDM/{db}/{type}/{id}/executions_using_entity` for the executions that took the entity as input, and draw **entity → execution**. Once an execution's details are loaded, its outputs follow as described above.

An entity can be the input of hundreds of executions. The endpoint returns only IDs, page by page, so the tools never fetch or draw all of them:

- **Interactive browser:** **➡ Find executions using this entity** draws up to `CONSUMERS_SHOWN_DIRECTLY` (10) executions as stub hexagons labelled with their workflow and status. When there are more, it draws one grouped node instead. Its inspector lists the executions `CONSUMERS_PAGE_SIZE` (20) at a time and fetches only the details of the page shown; you add the ones you want to follow.
- **Static visualizer:** only for the selected entity, the first `consumers` (5) executions are drawn with their inputs and outputs; the rest are counted in a `+N more executions` node. If the lookup fails, the graph is drawn without them.

The endpoint returns the executions in no particular order and cannot filter them, so the tools cannot pick, for example, only finished executions of one workflow without fetching all of them.

## API endpoints used

| Method & path | Used for |
|---|---|
| `POST /api/login` | Sign-in (form-encoded `grant_type=password`, `username`, `password`) |
| `POST /api/refresh_token` | Token refresh (Bearer token) |
| `GET /api/EDM/{db}/schema` | Entity type schema of a database |
| `GET /api/EDM/{db}/{type}/{id}?max_level=…&tracking=false&meta=true` | Entity data with metadata |
| `GET /api/executions/{id}` | Execution details |
| `GET /api/EDM/{db}/{type}/{id}/executions_using_entity?page=…&pageSize=…` | IDs of the executions using the entity as input, with the total count |

All requests except login send `Authorization: Bearer <token>`.

## Troubleshooting

| Symptom | What to check |
|---|---|
| `Login failed: Incorrect username or password` | Use your MuPIF DB e-mail address as the username. |
| `Network Error!` or `Failed to fetch` | API reachable from your network? CDN scripts blocked by an extension or proxy? Check the browser console. |
| `HTTP error! status: 404` on Fetch & Expand | The entity type or ID does not exist in that database, e.g. a stale reference. |
| Execution node stays `⚙ Execution` | The execution could not be loaded (deleted, or not accessible to your account). The browser console has details. |
| **Copy** button reports "Clipboard access denied" | Serve the page from `http://localhost` or HTTPS instead of `file://`. |

## Repository layout

```
Explorer/                      Explorer (the interactive browser in the look of the EDM Editor)
  index.html                   the page
  src/config.js                the MuPIF DB server (API_URL), defaults and limits
  src/graph/                   the explored graph (GraphModel) and its layout (no DOM)
  src/view/                    canvas, shapes, inspector, JSON tree, dialogs, menus, theme, minimap, sidebar
  src/api/, src/data/, src/model/   MuPIF DB client, value formatting, schema (copied from the EDM Editor)
  lib/                         vendored JointJS and dagre
  css/explorer.css
  tests/                       unit tests (npm test) and the browser test
  doc/                         screenshots
DynamicVisualizer/index.html   Interactive browser (Cytoscape.js + JSONEditor)
StaticVisualizer/index.html    Static entity-context graph (Graphviz via Viz.js)
package.json                   the test commands (no dependencies)
README.md
```
