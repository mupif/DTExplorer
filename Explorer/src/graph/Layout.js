/**
 * Placement of the nodes of the explored graph on the canvas.
 *
 * The graph grows as the user expands nodes, so it is laid out again after every change of its nodes or edges: a
 * layered layout (dagre, left to right: an entity left of the entities it links to, an execution between its
 * inputs and outputs). To keep the view steady:
 *
 * - the nodes the user moved (*kept*) stay where they were put;
 * - the whole new layout is shifted so that the *anchor* node (the one just expanded) stays in place.
 *
 * *Arrange* (View menu) lays out everything anew: the caller passes no kept nodes and no anchor.
 *
 * Positions are the top-left corners of the boxes, rounded to the grid. The module has no DOM dependency; dagre
 * is passed in (the global ``dagre`` in the browser).
 */
import {BOX} from '../view/describe.js';

/** Gaps of the layout (canvas units). */
export const LAYOUT = {RANK_SEP: 110, NODE_SEP: 30, EDGE_SEP: 10, MARGIN: 40};

/** @param {number} v @returns {number} v rounded to the grid */
function snap(v){
    return Math.round(v / BOX.GRID) * BOX.GRID;
}

/**
 * Positions of all nodes.
 *
 * @param {import('./GraphModel.js').GraphModel} model
 * @param {Map<string, {w: number, h: number}>} sizes - box size of every node
 * @param {Map<string, {x: number, y: number}>} positions - current positions (not modified)
 * @param {Object} dagre - the dagre library
 * @param {Object} [options]
 * @param {Set<string>} [options.keep] - nodes keeping their current position (moved by the user)
 * @param {?string} [options.anchor] - node whose current position the new layout keeps (shifting all others)
 * @returns {Map<string, {x: number, y: number}>} position of every node
 */
export function layoutGraph(model, sizes, positions, dagre, {keep = new Set(), anchor = null} = {}){
    const g = new dagre.graphlib.Graph({multigraph: true});
    g.setGraph({rankdir: 'LR', ranksep: LAYOUT.RANK_SEP, nodesep: LAYOUT.NODE_SEP, edgesep: LAYOUT.EDGE_SEP,
        marginx: LAYOUT.MARGIN, marginy: LAYOUT.MARGIN});
    g.setDefaultEdgeLabel(() => ({}));
    for(const key of model.nodes.keys()) g.setNode(key, {width: sizes.get(key).w, height: sizes.get(key).h});
    for(const edge of model.edges.values())
        if(edge.source !== edge.target) g.setEdge(edge.source, edge.target, {}, edge.key);
    dagre.layout(g);

    const laid = new Map();
    for(const key of model.nodes.keys()){
        const n = g.node(key);
        laid.set(key, {x: n.x - n.width / 2, y: n.y - n.height / 2});
    }
    let dx = 0, dy = 0;
    if(anchor !== null && positions.has(anchor) && laid.has(anchor)){
        dx = positions.get(anchor).x - laid.get(anchor).x;
        dy = positions.get(anchor).y - laid.get(anchor).y;
    }
    const result = new Map();
    for(const [key, p] of laid)
        result.set(key, keep.has(key) && positions.has(key) ? {...positions.get(key)} : {x: snap(p.x + dx), y: snap(p.y + dy)});
    return result;
}
