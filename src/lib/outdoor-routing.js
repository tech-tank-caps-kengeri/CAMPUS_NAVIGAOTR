import { MAIN_ENTRANCES, MULTI_ENTRANCES } from './main-entrances.js';
import { OUTDOOR_WALKWAYS } from './outdoor-walkways-data.js';

export { OUTDOOR_WALKWAYS };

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

export function buildOutdoorGraph(walkways = OUTDOOR_WALKWAYS, options = {}) {
	const blockedIndices = new Set(options.blockedWalkwayIndices || []);
	const blockedCoordKeys = new Set(options.blockedCoordKeys || []);

	/** @type {Record<string, { coord: number[], edges: { key: string, dist: number }[] }>} */
	const graph = {};
	const ensure = (coord) => {
		const key = keyForCoord(coord);
		if (!graph[key]) graph[key] = { coord: [Number(coord[0]), Number(coord[1])], edges: [] };
		return key;
	};
	const link = (a, b) => {
		const ka = ensure(a);
		const kb = ensure(b);
		if (ka === kb) return;
		if (blockedCoordKeys.has(ka) || blockedCoordKeys.has(kb)) return;
		const dist = getDistance(a, b);
		if (dist <= 0) return;
		if ((graph[ka].edges || []).some((e) => e.key === kb)) return;
		graph[ka].edges.push({ key: kb, dist });
		graph[kb].edges.push({ key: ka, dist });
	};

	walkways.forEach((line, idx) => {
		if (blockedIndices.has(idx)) return;
		for (let i = 0; i < line.length - 1; i++) {
			link(line[i], line[i + 1]);
		}
	});

	const nodeList = Object.values(graph);
	for (let i = 0; i < nodeList.length; i++) {
		for (let j = i + 1; j < nodeList.length; j++) {
			const d = getDistance(nodeList[i].coord, nodeList[j].coord);
			if (d > 0 && d <= 18) link(nodeList[i].coord, nodeList[j].coord);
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
		if (best && bestDist > 1 && bestDist <= 90) link(pin, best);
	}

	return graph;
}

/**
 * @param {number[]} start
 * @param {number[]} end
 * @param {number[][][]|object} walkwaysOrOptions
 * @param {object} [maybeOptions]
 * @returns {number[][]|null}
 */
export function findOutdoorRoute(start, end, walkwaysOrOptions = OUTDOOR_WALKWAYS, maybeOptions) {
	let walkways = OUTDOOR_WALKWAYS;
	let options = {};
	if (Array.isArray(walkwaysOrOptions)) {
		walkways = walkwaysOrOptions;
		options = maybeOptions || {};
	} else if (walkwaysOrOptions && typeof walkwaysOrOptions === 'object') {
		options = walkwaysOrOptions;
		if (Array.isArray(options.walkways)) walkways = options.walkways;
	}

	const graph = buildOutdoorGraph(walkways, options);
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

	const dist = { [startKey]: 0 };
	const prev = {};
	const pq = [[0, startKey]];
	const visited = new Set();

	while (pq.length) {
		pq.sort((a, b) => a[0] - b[0]);
		const [d, u] = pq.shift();
		if (visited.has(u)) continue;
		visited.add(u);
		if (u === endKey) break;
		for (const { key: v, dist: w } of graph[u]?.edges || []) {
			const alt = d + w;
			if (dist[v] === undefined || alt < dist[v]) {
				dist[v] = alt;
				prev[v] = u;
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

	const coords = pathKeys.map((k) => graph[k].coord);
	if (getDistance(start, coords[0]) > 2) coords.unshift(start);
	if (getDistance(coords[coords.length - 1], end) > 2) coords.push(end);
	return coords;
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
