/**
 * JointJS cell types of the canvas: the box of an entity, the hexagon of an execution and the edges (after
 * EDMEditor, ``src/view/Shapes.js``: same colors, fonts and box style).
 *
 * ``dt.Entity`` is a box with a header (type name, short ID, the fold toggle ▾/▸ and the expand button +/−) and
 * one row per attribute (see ``describe.js``); its markup is built per instance, one ``rowBg<i>``/``rowText<i>``
 * pair per row, so that a click can tell the row from the ``joint-selector`` attribute of the clicked SVG element.
 * A stub is the header alone, dashed. Ports: ``head`` at the left of the header (where edges end), ``tail`` at
 * the right of the header (where edges other than links start) and one ``link:<attribute>`` port per link row.
 *
 * ``dt.Execution`` is an orange hexagon (dashed while not loaded) with a + button on its lower edge (load the details,
 * show the inputs and outputs). ``dt.Group`` is a double-outlined hexagon standing for many executions using an
 * entity (the inspector lists them).
 *
 * ``dt.Edge``: a link attribute (gray, from its row, with a diamond at the container), ``belongs to`` (purple, dashed),
 * ``derived from`` (orange, dashed) and the inputs and outputs of executions (orange; labelled with the
 * ``EDMMapping`` root); see ``edgeStyle``.
 *
 * The browser globals ``joint`` (JointJS) and ``document`` are used.
 */
import {BOX, HEX, rowCenter} from './describe.js';

/** Font of the canvas texts. */
export const FONT_FAMILY = 'Helvetica, Arial, sans-serif';

/** Colors of the canvas in the light and the dark theme (those of EDMEditor, and the colors of executions). */
export const CANVAS_THEMES = {
    light: {
        paper: '#f7f8fa', grid: '#c9ced6', body: '#ffffff', stroke: '#8c959f', header: '#8fd3f4', headerText: '#1f2328',
        text: '#1f2328', muted: '#57606a', link: '#555555', linkRow: '#0b5394', portStroke: '#ffffff',
        selected: '#e36209', selectedRow: '#fff1e5', stub: '#eef1f4', button: '#1a7f37', buttonText: '#ffffff',
        process: '#d4600f', execFill: '#ffe8d1', execStroke: '#d4600f', execText: '#1f2328', root: '#0969da', parent: '#a855c7',
        shadow: 0.15,
    },
    dark: {
        paper: '#0d1117', grid: '#2d333b', body: '#1c2128', stroke: '#545d68', header: '#1f4e6e', headerText: '#e6edf3',
        text: '#e6edf3', muted: '#9aa5b1', link: '#9aa5b1', linkRow: '#79c0ff', portStroke: '#1c2128',
        selected: '#f0883e', selectedRow: '#3d2a1a', stub: '#22272e', button: '#2ea043', buttonText: '#ffffff',
        process: '#f0883e', execFill: '#3d2a1a', execStroke: '#f0883e', execText: '#e6edf3', root: '#58a6ff', parent: '#d2a8ff',
        shadow: 0.5,
    },
};

/** Colors of the canvas in use (the current theme, see ``setCanvasTheme``). */
export const COLORS = {...CANVAS_THEMES.light};

/**
 * Select the colors of the canvas; it must be redrawn afterwards (the colors are given to every cell when it is
 * created).
 *
 * @param {string} name - 'light' or 'dark'
 */
export function setCanvasTheme(name){
    Object.assign(COLORS, CANVAS_THEMES[name] ?? CANVAS_THEMES.light);
}

/** Arrow at the target of an edge. */
const ARROW = {type: 'path', d: 'M 9 -5 0 0 9 5 z'};

/** Diamond at the container of a link (composition, as the interactive browser and UML draw it). */
const DIAMOND = {type: 'path', d: 'M 0 0 6 -4 12 0 6 4 z'};

/** Slant of the hexagon sides. */
const HEX_SLANT = 14;

let defined = false;

/** Define the cell types (once). */
export function defineShapes(){
    if(defined) return;
    defined = true;
    const passivePort = {
        position: {name: 'absolute'},
        markup: [{tagName: 'circle', selector: 'portBody'}],
        attrs: {portBody: {r: 0, magnet: 'passive', fill: 'none'}},
    };
    joint.dia.Element.define('dt.Entity', {
        ports: {
            groups: {
                head: {...passivePort, attrs: {portBody: {r: 4, magnet: 'passive', strokeWidth: 1}}},
                tail: passivePort,
                out: {
                    position: {name: 'absolute'},
                    markup: [{tagName: 'circle', selector: 'portBody'}],
                    attrs: {portBody: {r: BOX.PORT_R, magnet: 'passive', strokeWidth: 1.5}},
                },
            },
        },
    });
    joint.dia.Element.define('dt.Execution', {});
    joint.dia.Element.define('dt.Group', {});
    joint.shapes.standard.Link.define('dt.Edge', {
        attrs: {line: {stroke: COLORS.link, strokeWidth: 1.5, targetMarker: ARROW}},
        connector: {name: 'curve', args: {sourceDirection: 'right', targetDirection: 'left'}},
        z: -1,
    });
}

/** @type {?CanvasRenderingContext2D} */
let measureContext = null;

/**
 * Width of a text in the canvas font (browser text metrics).
 *
 * @param {string} text
 * @param {number} size - font size
 * @param {boolean} bold
 * @returns {number}
 */
export function measureText(text, size, bold){
    measureContext ??= document.createElement('canvas').getContext('2d');
    measureContext.font = `${bold ? 'bold ' : ''}${size}px ${FONT_FAMILY}`;
    return measureContext.measureText(text).width;
}

/** @param {string} attribute - link attribute @returns {string} id of the port of its row */
export function linkPortId(attribute){
    return `link:${attribute}`;
}

/**
 * The +/− button of a node (expand or collapse; for a stub: load).
 *
 * @param {boolean} expanded
 * @param {string} kind - 'entity' or 'execution'
 * @param {boolean} loaded
 * @param {number} x - center
 * @param {number} y - center
 * @returns {{markup: Object[], attrs: Object}}
 */
function button(expanded, kind, loaded, x, y){
    const tip = expanded
        ? (kind === 'entity' ? 'Collapse: hide the links' : 'Collapse: hide the inputs and outputs')
        : (kind === 'entity' ? 'Expand: show the linked entities' : (loaded ? 'Expand: show the inputs and outputs' : 'Load the execution details'));
    return {
        markup: [{tagName: 'circle', selector: 'button', children: [{tagName: 'title', selector: 'buttonTitle'}]},
            {tagName: 'text', selector: 'buttonLabel'}],
        attrs: {
            button: {cx: x, cy: y, r: 7, fill: expanded ? COLORS.stroke : COLORS.button, stroke: COLORS.portStroke, strokeWidth: 1.5,
                cursor: 'pointer'},
            buttonTitle: {text: tip},
            buttonLabel: {x, y, text: expanded ? '−' : '+', fill: COLORS.buttonText, fontSize: 12, fontWeight: 'bold',
                fontFamily: FONT_FAMILY, textAnchor: 'middle', textVerticalAnchor: 'middle', pointerEvents: 'none'},
        },
    };
}

/**
 * Create the box of an entity.
 *
 * @param {import('../graph/GraphModel.js').EntityNode} node
 * @param {import('./describe.js').NodeDescription} desc
 * @param {{x: number, y: number}} position
 * @param {{w: number, h: number}} size
 * @param {Object} [marks]
 * @param {boolean} [marks.selected] - the entity is selected (inspected)
 * @param {?string} [marks.selectedAttribute] - its attribute row to highlight
 * @param {boolean} [marks.folded] - the values are folded into a summary row
 * @param {boolean} [marks.root] - the entity was opened by the user (blue left edge)
 * @returns {joint.dia.Element}
 */
export function createEntityCell(node, desc, position, size, marks = {}){
    const {selected = false, selectedAttribute = null, folded = false, root = false} = marks;
    const stub = node.state !== 'loaded';
    const markup = [
        {tagName: 'rect', selector: 'body', children: [{tagName: 'title', selector: 'bodyTitle'}]},
        {tagName: 'rect', selector: 'header'},
        {tagName: 'rect', selector: 'headerBase'},
        {tagName: 'rect', selector: 'rootMark'},
        {tagName: 'text', selector: 'title'},
        {tagName: 'text', selector: 'subtitle'},
    ];
    const titleX = BOX.PAD + (desc.values > 0 ? BOX.TOGGLE_W : 0);
    const headerFill = stub ? COLORS.stub : COLORS.header;
    const attrs = {
        body: {width: size.w, height: size.h, rx: 6, ry: 6, fill: stub ? COLORS.stub : COLORS.body,
            stroke: selected && selectedAttribute === null ? COLORS.selected : COLORS.stroke,
            strokeWidth: selected && selectedAttribute === null ? 2.5 : 1, strokeDasharray: stub ? '5 3' : null,
            filter: stub ? null : {name: 'dropShadow', args: {dx: 0, dy: 1, blur: 3, color: '#000000', opacity: COLORS.shadow}},
            cursor: 'move'},
        bodyTitle: {text: `${node.type} ${node.id} (${node.db})${stub ? ' — not loaded' : ''}`},
        header: {width: size.w, height: BOX.HEADER_H, rx: 6, ry: 6, fill: headerFill, pointerEvents: stub ? 'none' : null},
        headerBase: {y: BOX.HEADER_H - 6, width: size.w, height: desc.rows.length ? 6 : 0, fill: headerFill},
        rootMark: {x: 0, y: 6, width: 3, height: Math.max(0, size.h - 12), fill: COLORS.root, display: root ? null : 'none',
            pointerEvents: 'none'},
        title: {x: titleX, y: BOX.HEADER_H / 2, text: desc.title, textVerticalAnchor: 'middle', fontSize: BOX.TITLE_FONT,
            fontWeight: 'bold', fontFamily: FONT_FAMILY, fill: stub ? COLORS.muted : COLORS.headerText, pointerEvents: 'none'},
        subtitle: {x: size.w - BOX.BUTTON_W, y: BOX.HEADER_H / 2, text: desc.subtitle, textAnchor: 'end', textVerticalAnchor: 'middle',
            fontSize: BOX.ID_FONT, fontFamily: FONT_FAMILY, fill: stub ? COLORS.muted : COLORS.headerText, opacity: 0.8,
            pointerEvents: 'none'},
    };
    if(desc.values > 0){
        markup.push({tagName: 'text', selector: 'toggle', children: [{tagName: 'title', selector: 'toggleTitle'}]});
        attrs.toggle = {x: BOX.PAD - 2, y: BOX.HEADER_H / 2, text: folded ? '▸' : '▾', textVerticalAnchor: 'middle', fontSize: 11,
            fontFamily: FONT_FAMILY, fill: COLORS.headerText, cursor: 'pointer'};
        attrs.toggleTitle = {text: folded ? 'Unfold: show all values' : 'Fold: show only the links'};
    }
    const b = button(node.expanded, 'entity', !stub, size.w - BOX.BUTTON_W / 2 - 2, BOX.HEADER_H / 2);
    markup.push(...b.markup);
    Object.assign(attrs, b.attrs);
    desc.rows.forEach((row, i) => {
        markup.push({tagName: 'rect', selector: `rowBg${i}`, children: [{tagName: 'title', selector: `rowTitle${i}`}]},
            {tagName: 'text', selector: `rowText${i}`});
        const fill = row.name !== null && row.name === selectedAttribute ? COLORS.selectedRow : 'transparent';
        attrs[`rowBg${i}`] = {x: 1, y: BOX.HEADER_H + i * BOX.ROW_H, width: size.w - 2, height: BOX.ROW_H, fill, cursor: 'pointer'};
        attrs[`rowTitle${i}`] = {text: row.summary ? `Unfold: ${row.full}` : row.full};
        attrs[`rowText${i}`] = {x: BOX.PAD, y: rowCenter(i), text: row.text, textVerticalAnchor: 'middle', fontSize: BOX.FONT,
            fontFamily: FONT_FAMILY, fill: row.link ? COLORS.linkRow : (row.summary ? COLORS.muted : COLORS.text),
            fontStyle: row.summary ? 'italic' : 'normal', pointerEvents: 'none'};
    });
    const ports = [
        {id: 'head', group: 'head', args: {x: 0, y: BOX.HEADER_H / 2}, attrs: {portBody: {fill: COLORS.stroke, stroke: COLORS.portStroke}}},
        {id: 'tail', group: 'tail', args: {x: size.w, y: BOX.HEADER_H / 2}},
    ];
    desc.rows.forEach((row, i) => {
        if(row.link !== null) ports.push({id: linkPortId(row.name), group: 'out', args: {x: size.w, y: rowCenter(i)},
            attrs: {portBody: {fill: COLORS.linkRow, stroke: COLORS.portStroke}}});
    });
    return new joint.shapes.dt.Entity({
        id: node.key,
        position: {x: position.x, y: position.y},
        size: {width: size.w, height: size.h},
        markup,
        attrs,
        ports: {items: ports},
        dtRows: desc.rows.map(r => r.name),
        dtSummaryRow: desc.rows.findIndex(r => r.summary),
    });
}

/**
 * Create the hexagon of an execution.
 *
 * @param {import('../graph/GraphModel.js').ExecutionNode} node
 * @param {import('./describe.js').NodeDescription} desc
 * @param {{x: number, y: number}} position
 * @param {{w: number, h: number}} size
 * @param {{selected?: boolean}} [marks]
 * @returns {joint.dia.Element}
 */
export function createExecutionCell(node, desc, position, size, {selected = false} = {}){
    const {w, h} = size;
    const s = HEX_SLANT;
    const stub = node.state !== 'loaded';
    // +: load the details, or show the inputs and outputs; executions are not collapsed (no −)
    const b = node.expanded ? {markup: [], attrs: {}} : button(false, 'execution', !stub, w - s - 10, h);
    return new joint.shapes.dt.Execution({
        id: node.key,
        position: {x: position.x, y: position.y},
        size: {width: w, height: h},
        markup: [
            {tagName: 'polygon', selector: 'body', children: [{tagName: 'title', selector: 'bodyTitle'}]},
            {tagName: 'text', selector: 'title'},
            {tagName: 'text', selector: 'subtitle'},
            ...b.markup,
        ],
        attrs: {
            body: {points: hexagon(w, h),
                fill: COLORS.execFill, stroke: selected ? COLORS.selected : COLORS.execStroke, strokeWidth: selected ? 2.5 : 1.5,
                strokeDasharray: stub ? '5 3' : null, cursor: 'move',
                filter: stub ? null : {name: 'dropShadow', args: {dx: 0, dy: 1, blur: 3, color: '#000000', opacity: COLORS.shadow}}},
            bodyTitle: {text: `Execution ${node.id}${stub ? ' — details not loaded' : ''}`},
            title: {x: w / 2, y: h / 2 - 8, text: desc.title, textAnchor: 'middle', textVerticalAnchor: 'middle',
                fontSize: HEX.TITLE_FONT, fontWeight: 'bold', fontFamily: FONT_FAMILY, fill: COLORS.execText, pointerEvents: 'none'},
            subtitle: {x: w / 2, y: h / 2 + 9, text: desc.subtitle, textAnchor: 'middle', textVerticalAnchor: 'middle',
                fontSize: HEX.FONT, fontFamily: FONT_FAMILY, fill: COLORS.execText, opacity: 0.85, pointerEvents: 'none'},
            ...b.attrs,
        },
    });
}

/**
 * @param {number} w
 * @param {number} h
 * @param {number} [inset]
 * @returns {string} the points of a hexagon filling a w × h box (less *inset* on every side)
 */
function hexagon(w, h, inset = 0){
    const s = HEX_SLANT, i = inset;
    return `${i},${h / 2} ${s + i * 0.5},${i} ${w - s - i * 0.5},${i} ${w - i},${h / 2} ${w - s - i * 0.5},${h - i} ${s + i * 0.5},${h - i}`;
}

/**
 * Create the double-outlined hexagon of a group of executions using an entity.
 *
 * @param {import('../graph/GraphModel.js').GroupNode} node
 * @param {import('./describe.js').NodeDescription} desc
 * @param {{x: number, y: number}} position
 * @param {{w: number, h: number}} size
 * @param {{selected?: boolean}} [marks]
 * @returns {joint.dia.Element}
 */
export function createGroupCell(node, desc, position, size, {selected = false} = {}){
    const {w, h} = size;
    const stroke = selected ? COLORS.selected : COLORS.execStroke;
    return new joint.shapes.dt.Group({
        id: node.key,
        position: {x: position.x, y: position.y},
        size: {width: w, height: h},
        markup: [
            {tagName: 'polygon', selector: 'body', children: [{tagName: 'title', selector: 'bodyTitle'}]},
            {tagName: 'polygon', selector: 'inner'},
            {tagName: 'text', selector: 'title'},
            {tagName: 'text', selector: 'subtitle'},
        ],
        attrs: {
            body: {points: hexagon(w, h), fill: COLORS.body, stroke, strokeWidth: selected ? 2.5 : 1.5, cursor: 'move'},
            bodyTitle: {text: `${node.total} executions use ${node.type} ${node.id}: select to list them`},
            inner: {points: hexagon(w, h, 4), fill: 'none', stroke, strokeWidth: 1.5, pointerEvents: 'none'},
            title: {x: w / 2, y: h / 2 - 8, text: desc.title, textAnchor: 'middle', textVerticalAnchor: 'middle',
                fontSize: HEX.TITLE_FONT, fontWeight: 'bold', fontFamily: FONT_FAMILY, fill: COLORS.process, pointerEvents: 'none'},
            subtitle: {x: w / 2, y: h / 2 + 9, text: desc.subtitle, textAnchor: 'middle', textVerticalAnchor: 'middle',
                fontSize: HEX.FONT, fontFamily: FONT_FAMILY, fill: COLORS.process, pointerEvents: 'none'},
        },
    });
}

/**
 * How an edge of a kind is drawn (as in the interactive browser): a link is a gray line with a diamond at the
 * container; ``belongs to`` purple dashed; ``derived from`` orange dashed; the inputs and outputs of executions
 * orange arrows, dashed to a group of executions (``uses``).
 *
 * @param {string} kind - edge kind (GraphModel)
 * @returns {{color: string, dash: ?string, sourceMarker: ?Object, targetMarker: ?Object}}
 */
export function edgeStyle(kind){
    switch(kind){
    case 'link': return {color: COLORS.link, dash: null, sourceMarker: DIAMOND, targetMarker: null};
    case 'parent': return {color: COLORS.parent, dash: '6 4', sourceMarker: null, targetMarker: ARROW};
    case 'derived': return {color: COLORS.process, dash: '6 4', sourceMarker: null, targetMarker: ARROW};
    case 'uses': return {color: COLORS.process, dash: '4 3', sourceMarker: null, targetMarker: ARROW};
    default: return {color: COLORS.process, dash: null, sourceMarker: null, targetMarker: ARROW};
    }
}

/**
 * Create an edge.
 *
 * @param {import('../graph/GraphModel.js').Edge} edge
 * @param {import('../graph/GraphModel.js').GraphModel} model
 * @param {boolean} selected
 * @returns {joint.dia.Link}
 */
export function createEdgeCell(edge, model, selected){
    const end = (key, side) => {
        const node = model.node(key);
        if(node.kind !== 'entity') return {id: key, anchor: {name: side === 'source' ? 'right' : 'left'}};
        if(side === 'target') return {id: key, port: 'head'};
        return {id: key, port: edge.kind === 'link' ? linkPortId(edge.attribute) : 'tail'};
    };
    const style = edgeStyle(edge.kind);
    const label = edge.kind === 'link' ? (edge.index !== null ? `[${edge.index}]` : '') : edge.label;
    return new joint.shapes.dt.Edge({
        id: edge.key,
        source: end(edge.source, 'source'),
        target: end(edge.target, 'target'),
        attrs: {line: {stroke: selected ? COLORS.selected : style.color, strokeWidth: selected ? 2.5 : 1.5, strokeDasharray: style.dash,
            sourceMarker: style.sourceMarker ?? {type: 'none'}, targetMarker: style.targetMarker ?? {type: 'none'}}},
        labels: label ? [{
            position: edge.kind === 'link' ? {distance: -30} : 0.5,   // list indices at the target end (they part there)
            attrs: {
                text: {text: label, fontSize: 10, fontFamily: FONT_FAMILY, fill: edge.kind === 'link' ? COLORS.muted : style.color},
                rect: {fill: COLORS.paper, stroke: 'none', rx: 3, ry: 3},
            },
        }] : [],
        dtKind: edge.kind,
    });
}

/**
 * Show or clear the selection mark of an existing cell, without rebuilding it (a rebuilt cell gets a new view, which
 * would lose the second click of a double click).
 *
 * @param {joint.dia.Cell} cell - a cell created by this module
 * @param {boolean} selected
 * @param {?string} [attribute] - for an entity: the selected attribute row (null: the entity itself)
 */
export function markSelected(cell, selected, attribute = null){
    const type = cell.get('type');
    if(type === 'dt.Edge'){
        cell.attr('line', {stroke: selected ? COLORS.selected : edgeStyle(cell.get('dtKind')).color, strokeWidth: selected ? 2.5 : 1.5});
    }else if(type === 'dt.Execution'){
        cell.attr('body', {stroke: selected ? COLORS.selected : COLORS.execStroke, strokeWidth: selected ? 2.5 : 1.5});
    }else if(type === 'dt.Group'){
        const stroke = selected ? COLORS.selected : COLORS.execStroke;
        cell.attr('body', {stroke, strokeWidth: selected ? 2.5 : 1.5});
        cell.attr('inner/stroke', stroke);
    }else if(type === 'dt.Entity'){
        const whole = selected && attribute === null;
        cell.attr('body', {stroke: whole ? COLORS.selected : COLORS.stroke, strokeWidth: whole ? 2.5 : 1});
        (cell.get('dtRows') ?? []).forEach((name, i) => cell.attr(`rowBg${i}/fill`,
            selected && name !== null && name === attribute ? COLORS.selectedRow : 'transparent'));
    }
}
