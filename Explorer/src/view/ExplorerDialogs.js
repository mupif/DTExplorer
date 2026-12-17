/**
 * Dialogs of DTExplorer: signing in to MuPIF DB and choosing the entity to open.
 *
 * - ``signInDialog``: e-mail and password for the configured API (``config.js``); the server is shown, not
 *   editable (see ``config.js`` for why). The password stays in the page's memory only, for renewing the session.
 * - ``openEntityDialog``: database (list of ``GET EDM/``), entity type (from its schema) and entity — chosen from
 *   the pages of stored entities (in storage order, as the API lists them; with the end date of the execution
 *   which created them) or typed as an ID.
 */
import {openDialog, field, h} from './Dialogs.js';
import {MupifDbClient} from '../api/MupifDbClient.js';
import {shortId} from '../data/format.js';
import {formatDate} from './Inspector.js';

/** Entities per page of the entity list. */
export const PAGE_SIZE = 12;

/**
 * Ask for the account and sign in.
 *
 * @param {string} apiUrl - the configured API
 * @param {string} [reason] - why signing in is needed (shown above the fields)
 * @returns {Promise<?MupifDbClient>} a signed-in client; null if cancelled
 */
export async function signInDialog(apiUrl, reason = ''){
    const user = field('E-mail', {name: 'username', autocomplete: 'username'});
    const pass = field('Password', {name: 'password', type: 'password', autocomplete: 'current-password'});
    const error = h('p', {className: 'dialog-error'});
    const body = h('div', {className: 'dialog-body'},
        ...(reason ? [h('p', {textContent: reason})] : []),
        h('p', {className: 'dialog-note', textContent: `Server: ${apiUrl}`}),
        user.row, pass.row,
        h('p', {className: 'dialog-note', textContent: 'The password is kept in this page only, for renewing the session.'}), error);
    let client = null;
    const ok = await openDialog({title: 'Sign in to MuPIF DB', body,
        buttons: [{label: 'Cancel', value: null}, {label: 'Sign in', value: 'ok', primary: true}],
        onChoose: async () => {
            error.textContent = '';
            try{
                client = new MupifDbClient(apiUrl);
                await client.login(user.input.value.trim(), pass.input.value);
                return true;
            }catch(err){
                error.textContent = err.message;
                return false;
            }
        }});
    return ok ? client : null;
}

/**
 * Choose an entity.
 *
 * @param {import('../api/ExplorerApi.js').ExplorerApi} api
 * @param {{db?: ?string, type?: ?string}} [current] - preselected database and type
 * @returns {Promise<?{db: string, type: string, id: string}>} null if cancelled
 */
export async function openEntityDialog(api, {db = null, type = null} = {}){
    const dbSelect = h('select', {name: 'database'});
    const typeSelect = h('select', {name: 'type'});
    const list = h('div', {className: 'entity-list', role: 'listbox'});
    const pager = h('div', {className: 'entity-pager'});
    const typed = field('Or the ID', {name: 'entityId', placeholder: 'ID of the entity', spellcheck: false});
    const error = h('p', {className: 'dialog-error'});
    let chosenId = null;
    let page = 1;

    const showError = err => { error.textContent = err.message; };
    const choose = (id, el) => {
        chosenId = id;
        for(const e of list.children) e.classList.toggle('chosen', e === el);
        typed.input.value = '';
    };
    const loadPage = async () => {
        list.replaceChildren(h('p', {className: 'dialog-note', textContent: 'Loading…'}));
        pager.replaceChildren();
        chosenId = null;
        error.textContent = '';
        if(!typeSelect.value){ list.replaceChildren(); return; }
        try{
            const res = await api.listEntities(dbSelect.value, typeSelect.value, page, PAGE_SIZE);
            const items = res.collection ?? [];
            list.replaceChildren(...items.map(item => {
                const el = h('button', {type: 'button', className: 'entity-item', title: item.id},
                    h('code', {textContent: item.id}),
                    h('span', {className: 'muted', textContent: [formatDate(item.createdDate),
                        item.executionId ? `execution ${shortId(item.executionId)}` : ''].filter(Boolean).join(' · ')}));
                el.addEventListener('click', () => choose(item.id, el));
                el.addEventListener('dblclick', () => { choose(item.id, el); el.closest('.dialog')?.querySelector('footer button.primary')?.click(); });
                return el;
            }));
            if(!items.length) list.replaceChildren(h('p', {className: 'dialog-note', textContent: 'No stored entity of this type.'}));
            const total = res.pagination?.totalCount ?? items.length;
            const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
            const prev = h('button', {type: 'button', textContent: '‹ Previous', disabled: page <= 1});
            const next = h('button', {type: 'button', textContent: 'Next ›', disabled: page >= pages});
            prev.addEventListener('click', () => { page--; loadPage(); });
            next.addEventListener('click', () => { page++; loadPage(); });
            pager.replaceChildren(prev, h('span', {className: 'muted', textContent: `${total} entities · page ${page} of ${pages}`}), next);
        }catch(err){
            list.replaceChildren();
            showError(err);
        }
    };
    const loadTypes = async () => {
        typeSelect.replaceChildren();
        try{
            const schema = await api.schema(dbSelect.value);
            for(const t of schema.typeNames()) typeSelect.append(h('option', {value: t, textContent: t, selected: t === type}));
        }catch(err){
            showError(err);
        }
        page = 1;
        await loadPage();
    };
    dbSelect.addEventListener('change', () => loadTypes());
    typeSelect.addEventListener('change', () => { page = 1; loadPage(); });
    // typing an ID replaces the entity chosen in the list (the typed text stays)
    typed.input.addEventListener('input', () => {
        if(!typed.input.value.trim()) return;
        chosenId = null;
        for(const e of list.children) e.classList.remove('chosen');
    });

    const body = h('div', {className: 'dialog-body open-entity'},
        h('label', {className: 'dialog-field'}, h('span', {textContent: 'Database'}), dbSelect),
        h('label', {className: 'dialog-field'}, h('span', {textContent: 'Entity type'}), typeSelect),
        h('div', {className: 'dialog-field'}, h('span', {textContent: 'Entity'}), list, pager),
        typed.row, error);
    try{
        const dbs = await api.listDatabases();
        for(const d of dbs) dbSelect.append(h('option', {value: d, textContent: d, selected: d === db}));
        if(db && !dbs.includes(db)) dbSelect.append(h('option', {value: db, textContent: db, selected: true}));
    }catch(err){
        showError(err);
    }
    const loading = dbSelect.value ? loadTypes() : Promise.resolve();
    let result = null;
    const ok = await openDialog({title: 'Open entity', body,
        buttons: [{label: 'Cancel', value: null}, {label: 'Open', value: 'ok', primary: true}],
        onChoose: () => {
            const id = typed.input.value.trim() || chosenId;
            if(!dbSelect.value || !typeSelect.value){ error.textContent = 'Choose a database and an entity type.'; return false; }
            if(!id){ error.textContent = 'Choose an entity, or type its ID.'; return false; }
            result = {db: dbSelect.value, type: typeSelect.value, id};
            return true;
        }});
    await loading;
    return ok ? result : null;
}
