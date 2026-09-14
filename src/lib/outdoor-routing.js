import { MAIN_ENTRANCES, MULTI_ENTRANCES } from './main-entrances.js';
import {
	OUTDOOR_WALKWAYS,
	getWalkwayClass,
	getWalkwayCostMultiplier
} from './outdoor-walkways-data.js';

export { OUTDOOR_WALKWAYS };
export {
	WALKWAY_CLASSES,
	WALKWAY_COST_MULTIPLIERS,
	getWalkwayClass,
	getWalkwayCostMultiplier
} from './outdoor-walkways-data.js';

export function getDistance(coord1, coord2) {
	const R = 6371000;
	const toRad = (d) => (d * Math.PI) / 180;
	const dLat = toRad(coord2[1] - coord1[1]);
	const dLon = toRad(coord2[0] - coord1[0]);
	const lat1 = toRad(coord1[1]);
	const lat2 = toRad(coord2[1]);
	const x =
		Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
	return 2 * R * Math.asin(Math.sqrt(x));
}

export function keyForCoord(coord) {
	return `${Number(coord[0]).toFixed(6)},${Number(coord[1]).toFixed(6)}`;
}

/** Undirected edge id for penalty / overlap. */
export function undirectedEdgeKey(a, b) {
	return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * @param {number[][][]} [walkways]
 * @param {{
 *   blockedWalkwayIndices?: number[],
 *   blockedCoordKeys?: string[],
 *   blockedEdgeKeys?: string[],
 *   edgePenalties?: Record<string, number>,
 *   classMultipliers?: Record<string, number>
 * }} [options]
 */
export function buildOutdoorGraph(walkways = OUTDOOR_WALKWAYS, options = {}) {
	const blockedIndices = new Set(options.blockedWalkwayIndices || []);
	const blockedCoordKeys = new Set(options.blockedCoordKeys || []);
	const blockedEdgeKeys = new Set(options.blockedEdgeKeys || []);
	const edgePenalties = options.edgePenalties || {};
	const classMultipliers = options.classMultipliers || null;

	const multiplierFor = (cls) => {
		if (classMultipliers && classMultipliers[cls] != null) return classMultipliers[cls];
		return getWalkwayCostMultiplier(cls);
	};

	/** @type {Record<string, { coord: number[], edges: { key: string, dist: number, meters: number, walkwayClass: string }[] }>} */
	const graph = {};
	const ensure = (coord) => {
		const key = keyForCoord(coord);
		if (!graph[key]) graph[key] = { coord: [Number(coord[0]), Number(coord[1])], edges: [] };
		return key;
	};
	const link = (a, b, walkwayClass = 'access') => {
		const ka = ensure(a);
		const kb = ensure(b);
		if (ka === kb) return;
		if (blockedCoordKeys.has(ka) || blockedCoordKeys.has(kb)) return;
		const edgeId = undirectedEdgeKey(ka, kb);
		if (blockedEdgeKeys.has(edgeId)) return;
		const meters = getDistance(a, b);
		if (meters <= 0) return;
		if ((graph[ka].edges || []).some((e) => e.key === kb)) return;
		const penalty = edgePenalties[edgeId] || 1;
		const dist = meters * multiplierFor(walkwayClass) * penalty;
		graph[ka].edges.push({ key: kb, dist, meters, walkwayClass });
		graph[kb].edges.push({ key: ka, dist, meters, walkwayClass });
	};

	walkways.forEach((line, idx) => {
		if (blockedIndices.has(idx)) return;
		const cls = getWalkwayClass(idx);
		for (let i = 0; i < line.length - 1; i++) {
			link(line[i], line[i + 1], cls);
		}
	});

	const nodeList = Object.values(graph);
	for (let i = 0; i < nodeList.length; i++) {
		for (let j = i + 1; j < nodeList.length; j++) {
			const d = getDistance(nodeList[i].coord, nodeList[j].coord);
			if (d > 0 && d <= 18) link(nodeList[i].coord, nodeList[j].coord, 'access');
		}
	}

	const destPins = [
		...Object.values(MAIN_ENTRANCES),
		...Object.values(MULTI_ENTRANCES).flatMap((list) => list.map((e) => e.coords))
	];
	for (const pin of destPins) {
		if (!Array.isArray(pin) || pin.length < 2) continue;
		const pinKey = keyForCoord(pin);
		if (blockedCoordKeys.has(pinKey)) continue;
		let best = null;
		let bestDist = Infinity;
		for (const node of Object.values(graph)) {
			const d = getDistance(pin, node.coord);
			if (d < bestDist) {
				bestDist = d;
				best = node.coord;
			}
		}
		if (best && bestDist > 1 && bestDist <= 90) link(pin, best, 'access');
	}

	return graph;
}

/**
 * @param {Record<string, { coord: number[], edges: { key: string, dist: number, meters?: number, walkwayClass?: string }[] }>} graph
 * @param {string} startKey
 * @param {string} endKey
 * @returns {{ coords: number[][], cost: number, meters: number, edgeKeys: string[], classesUsed: string[] }|null}
 */
function dijkstraPath(graph, startKey, endKey) {
	const dist = { [startKey]: 0 };
	const prev = {};
	const prevEdge = {};
	const pq = [[0, startKey]];
	const visited = new Set();

	while (pq.length) {
		pq.sort((a, b) => a[0] - b[0]);
		const [d, u] = pq.shift();
		if (visited.has(u)) continue;
		visited.add(u);
		if (u === endKey) break;
		for (const edge of graph[u]?.edges || []) {
			const v = edge.key;
			const alt = d + edge.dist;
			if (dist[v] === undefined || alt < dist[v]) {
				dist[v] = alt;
				prev[v] = u;
				prevEdge[v] = edge;
				pq.push([alt, v]);
			}
		}
	}

	if (dist[endKey] === undefined) return null;

	const pathKeys = [];
	let cur = endKey;
	while (cur !== undefined) {
		pathKeys.unshift(cur);
		cur = prev[cur];
	}

	const edgeKeys = [];
	const classesUsed = [];
	let meters = 0;
	for (let i = 1; i < pathKeys.length; i++) {
		const u = pathKeys[i - 1];
		const v = pathKeys[i];
		edgeKeys.push(undirectedEdgeKey(u, v));
		const edge = prevEdge[v];
		if (edge) {
			meters += edge.meters ?? getDistance(graph[u].coord, graph[v].coord);
			if (edge.walkwayClass) classesUsed.push(edge.walkwayClass);
		} else {
			meters += getDistance(graph[u].coord, graph[v].coord);
		}
	}

	return {
		coords: pathKeys.map((k) => graph[k].coord),
		cost: dist[endKey],
		meters,
		edgeKeys,
		classesUsed
	};
}

function snapEndpoints(graph, start, end) {
	const nodes = Object.values(graph);
	if (!nodes.length) return null;

	let startKey = null;
	let endKey = null;
	let startDist = Infinity;
	let endDist = Infinity;
	for (const node of nodes) {
		const ds = getDistance(start, node.coord);
		const de = getDistance(end, node.coord);
		if (ds < startDist) {
			startDist = ds;
			startKey = keyForCoord(node.coord);
		}
		if (de < endDist) {
			endDist = de;
			endKey = keyForCoord(node.coord);
		}
	}

	if (!startKey || !endKey || startDist > 120 || endDist > 120) return null;
	return { startKey, endKey, startDist, endDist };
}

function attachStartEnd(coords, start, end) {
	const out = coords.map((c) => [...c]);
	if (getDistance(start, out[0]) > 2) out.unshift([...start]);
	if (getDistance(out[out.length - 1], end) > 2) out.push([...end]);
	return out;
}

function parseRouteArgs(walkwaysOrOptions, maybeOptions) {
	let walkways = OUTDOOR_WALKWAYS;
	let options = {};
	if (Array.isArray(walkwaysOrOptions)) {
		walkways = walkwaysOrOptions;
		options = maybeOptions || {};
	} else if (walkwaysOrOptions && typeof walkwaysOrOptions === 'object') {
		options = walkwaysOrOptions;
		if (Array.isArray(options.walkways)) walkways = options.walkways;
	}
	return { walkways, options };
}

/**
 * @param {number[]} start
 * @param {number[]} end
 * @param {number[][][]|object} walkwaysOrOptions
 * @param {object} [maybeOptions]
 * @returns {number[][]|null}
 */
export function findOutdoorRoute(start, end, walkwaysOrOptions = OUTDOOR_WALKWAYS, maybeOptions) {
	const detail = findOutdoorRouteDetail(start, end, walkwaysOrOptions, maybeOptions);
	return detail ? detail.coordinates : null;
}

/**
 * Weighted shortest path with road-class costs.
 * @returns {{ coordinates: number[][], cost: number, meters: number, edgeKeys: string[], classesUsed: string[], label: string }|null}
 */
export function findOutdoorRouteDetail(start, end, walkwaysOrOptions = OUTDOOR_WALKWAYS, maybeOptions) {
	const { walkways, options } = parseRouteArgs(walkwaysOrOptions, maybeOptions);
	const graph = buildOutdoorGraph(walkways, options);
	const snap = snapEndpoints(graph, start, end);
	if (!snap) return null;

	const result = dijkstraPath(graph, snap.startKey, snap.endKey);
	if (!result) return null;

	const coordinates = attachStartEnd(result.coords, start, end);
	return {
		coordinates,
		cost: result.cost,
		meters: pathLengthMeters(coordinates),
		edgeKeys: result.edgeKeys,
		classesUsed: result.classesUsed,
		label: routeLabelFromClasses(result.classesUsed)
	};
}

function routeLabelFromClasses(classesUsed = []) {
	const set = new Set(classesUsed);
	if (set.has('main') && !set.has('indoor')) return 'Via main road';
	if (set.has('indoor')) return 'Via indoor corridor';
	if (set.has('service')) return 'Via side path';
	return 'Via campus paths';
}

/**
 * Path overlap ratio by shared undirected edges (0–1).
 * @param {string[]} a
 * @param {string[]} b
 */
export function pathEdgeOverlapRatio(a = [], b = []) {
	if (!a.length || !b.length) return 0;
	const setB = new Set(b);
	let shared = 0;
	for (const e of a) if (setB.has(e)) shared++;
	return shared / Math.max(a.length, b.length);
}

/**
 * Google-style alternatives via edge-penalty re-runs on the outdoor graph.
 * @param {number[]} start
 * @param {number[]} end
 * @param {number[][][]|object} walkwaysOrOptions
 * @param {object} [maybeOptions]
 * @returns {{ coordinates: number[][], cost: number, meters: number, edgeKeys: string[], classesUsed: string[], label: string, etaMinutes: number }[]}
 */
export function findOutdoorRouteAlternatives(
	start,
	end,
	walkwaysOrOptions = OUTDOOR_WALKWAYS,
	maybeOptions
) {
	const { walkways, options } = parseRouteArgs(walkwaysOrOptions, maybeOptions);
	const k = Math.max(1, Math.min(5, options.k ?? 3));
	const maxOverlap = options.maxOverlap ?? 0.8;
	const penaltyFactor = options.penaltyFactor ?? 3;

	/** @type {ReturnType<typeof findOutdoorRouteDetail>[]} */
	const found = [];
	/** @type {Record<string, number>} */
	const edgePenalties = { ...(options.edgePenalties || {}) };

	for (let i = 0; i < k + 2 && found.length < k; i++) {
		const detail = findOutdoorRouteDetail(start, end, walkways, {
			...options,
			edgePenalties: { ...edgePenalties }
		});
		if (!detail) break;

		const tooSimilar = found.some(
			(prev) => pathEdgeOverlapRatio(prev.edgeKeys, detail.edgeKeys) > maxOverlap
		);
		if (!tooSimilar) {
			found.push(detail);
		}

		for (const edgeId of detail.edgeKeys) {
			edgePenalties[edgeId] = (edgePenalties[edgeId] || 1) * penaltyFactor;
		}
	}

	return found.map((r, idx) => ({
		...r,
		label: idx === 0 ? r.label || 'Best route' : r.label || `Alternative ${idx + 1}`,
		etaMinutes: Math.max(1, Math.round(r.meters / 80))
	}));
}

/** Filter walkways by removing blocked indices (for tests / Map). */
export function filterWalkways(blockedWalkwayIndices = [], walkways = OUTDOOR_WALKWAYS) {
	const blocked = new Set(blockedWalkwayIndices);
	return walkways.filter((_, i) => !blocked.has(i));
}

export function pathLengthMeters(path) {
	if (!path || path.length < 2) return 0;
	let len = 0;
	for (let i = 0; i < path.length - 1; i++) len += getDistance(path[i], path[i + 1]);
	return len;
}

/** Indices of indoor-class walkways. */
export function getIndoorWalkwayIndices() {
	const indices = [];
	for (let i = 0; i < OUTDOOR_WALKWAYS.length; i++) {
		if (getWalkwayClass(i) === 'indoor') indices.push(i);
	}
	return indices;
}

/** Audit helper: count connected components and endpoint gaps. */
export function auditOutdoorGraph(walkways = OUTDOOR_WALKWAYS) {
	const graph = buildOutdoorGraph(walkways);
	const nodes = Object.values(graph);
	const visited = new Set();
	let components = 0;

	for (const n of nodes) {
		const k = keyForCoord(n.coord);
		if (visited.has(k)) continue;
		components++;
		const q = [k];
		visited.add(k);
		while (q.length) {
			const u = q.shift();
			for (const { key: v } of graph[u].edges) {
				if (!visited.has(v)) {
					visited.add(v);
					q.push(v);
				}
			}
		}
	}

	const endpoints = [];
	for (const line of walkways) {
		endpoints.push(line[0], line[line.length - 1]);
	}
	const uniq = [];
	const seen = new Set();
	for (const p of endpoints) {
		const k = keyForCoord(p);
		if (!seen.has(k)) {
			seen.add(k);
			uniq.push(p);
		}
	}

	let gapsUnder18m = 0;
	for (let i = 0; i < uniq.length; i++) {
		for (let j = i + 1; j < uniq.length; j++) {
			const d = getDistance(uniq[i], uniq[j]);
			if (d > 0.5 && d <= 18) {
				const ka = keyForCoord(uniq[i]);
				const kb = keyForCoord(uniq[j]);
				const linked = (graph[ka]?.edges || []).some((e) => e.key === kb);
				if (!linked) gapsUnder18m++;
			}
		}
	}

	return { nodeCount: nodes.length, components, gapsUnder18m };
}
