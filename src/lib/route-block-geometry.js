import { OUTDOOR_WALKWAYS } from './outdoor-walkways-data.js';
import { keyForCoord, undirectedEdgeKey } from './outdoor-routing.js';

const R_EARTH = 6371000;

export function haversineMeters(a, b) {
	const toRad = (d) => (d * Math.PI) / 180;
	const dLat = toRad(b[1] - a[1]);
	const dLon = toRad(b[0] - a[0]);
	const lat1 = toRad(a[1]);
	const lat2 = toRad(b[1]);
	const x =
		Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
	return 2 * R_EARTH * Math.asin(Math.sqrt(x));
}

/** Distance from point P to segment AB (meters, approximate local plane). */
export function distancePointToSegmentMeters(p, a, b) {
	const lat0 = ((a[1] + b[1] + p[1]) / 3) * (Math.PI / 180);
	const mx = (lng) => ((lng * Math.PI) / 180) * Math.cos(lat0) * R_EARTH;
	const my = (lat) => (lat * Math.PI) / 180 * R_EARTH;
	const px = mx(p[0]);
	const py = my(p[1]);
	const ax = mx(a[0]);
	const ay = my(a[1]);
	const bx = mx(b[0]);
	const by = my(b[1]);
	const abx = bx - ax;
	const aby = by - ay;
	const apx = px - ax;
	const apy = py - ay;
	const ab2 = abx * abx + aby * aby;
	if (ab2 <= 0) return Math.hypot(apx, apy);
	let t = (apx * abx + apy * aby) / ab2;
	t = Math.max(0, Math.min(1, t));
	const cx = ax + t * abx;
	const cy = ay + t * aby;
	return Math.hypot(px - cx, py - cy);
}

/** Ray-casting; ring is [[lng,lat],...] (may or may not be closed). */
export function pointInPolygon(point, ring) {
	if (!ring || ring.length < 3) return false;
	const x = point[0];
	const y = point[1];
	let inside = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const xi = ring[i][0];
		const yi = ring[i][1];
		const xj = ring[j][0];
		const yj = ring[j][1];
		const intersect =
			yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 0.0) + xi;
		if (intersect) inside = !inside;
	}
	return inside;
}

function segmentsIntersect(a, b, c, d) {
	const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
	const d1 = cross(a, b, c);
	const d2 = cross(a, b, d);
	const d3 = cross(c, d, a);
	const d4 = cross(c, d, b);
	if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
		return true;
	}
	return false;
}

export function lineIntersectsPolygon(line, ring) {
	if (!line?.length || !ring?.length) return false;
	for (const pt of line) {
		if (pointInPolygon(pt, ring)) return true;
	}
	for (let i = 0; i < line.length - 1; i++) {
		for (let j = 0; j < ring.length - 1; j++) {
			if (segmentsIntersect(line[i], line[i + 1], ring[j], ring[j + 1])) return true;
		}
	}
	return false;
}

function closedRing(ring) {
	if (!Array.isArray(ring) || ring.length < 3) return null;
	if (
		ring.length >= 4 &&
		ring[0][0] === ring[ring.length - 1][0] &&
		ring[0][1] === ring[ring.length - 1][1]
	) {
		return ring;
	}
	return [...ring, ring[0]];
}

/**
 * Graph edges (consecutive walkway vertices) near a point — not whole polylines.
 * @returns {{ edgeKeys: string[], segments: number[][][] }}
 */
export function walkwayEdgesNearPoint(point, radiusMeters = 25, walkways = OUTDOOR_WALKWAYS) {
	const edgeKeys = [];
	const segments = [];
	if (!Array.isArray(point) || point.length < 2) return { edgeKeys, segments };
	const radius = Math.max(5, Number(radiusMeters) || 25);
	const seen = new Set();
	walkways.forEach((line) => {
		if (!Array.isArray(line) || line.length < 2) return;
		for (let i = 0; i < line.length - 1; i++) {
			const a = line[i];
			const b = line[i + 1];
			const hit =
				haversineMeters(point, a) <= radius ||
				haversineMeters(point, b) <= radius ||
				distancePointToSegmentMeters(point, a, b) <= radius;
			if (!hit) continue;
			const key = undirectedEdgeKey(keyForCoord(a), keyForCoord(b));
			if (seen.has(key)) continue;
			seen.add(key);
			edgeKeys.push(key);
			segments.push([a, b]);
		}
	});
	return { edgeKeys, segments };
}

/**
 * Graph edges that enter / cross a polygon — only those short segments, not full roads.
 * @returns {{ edgeKeys: string[], segments: number[][][] }}
 */
export function walkwayEdgesIntersectingPolygon(ring, walkways = OUTDOOR_WALKWAYS) {
	const edgeKeys = [];
	const segments = [];
	const closed = closedRing(ring);
	if (!closed) return { edgeKeys, segments };
	const seen = new Set();
	walkways.forEach((line) => {
		if (!Array.isArray(line) || line.length < 2) return;
		for (let i = 0; i < line.length - 1; i++) {
			const a = line[i];
			const b = line[i + 1];
			if (!lineIntersectsPolygon([a, b], closed)) continue;
			const key = undirectedEdgeKey(keyForCoord(a), keyForCoord(b));
			if (seen.has(key)) continue;
			seen.add(key);
			edgeKeys.push(key);
			segments.push([a, b]);
		}
	});
	return { edgeKeys, segments };
}

/** Walkway indices within radiusMeters of a point (legacy / road-level). */
export function walkwayIndicesNearPoint(point, radiusMeters = 25, walkways = OUTDOOR_WALKWAYS) {
	const { edgeKeys } = walkwayEdgesNearPoint(point, radiusMeters, walkways);
	if (!edgeKeys.length) return [];
	const keySet = new Set(edgeKeys);
	const hits = [];
	walkways.forEach((line, idx) => {
		if (!Array.isArray(line) || line.length < 2) return;
		for (let i = 0; i < line.length - 1; i++) {
			const key = undirectedEdgeKey(keyForCoord(line[i]), keyForCoord(line[i + 1]));
			if (keySet.has(key)) {
				hits.push(idx);
				return;
			}
		}
	});
	return hits;
}

/** Walkway indices that enter / cross a polygon ring (legacy / road-level). */
export function walkwayIndicesIntersectingPolygon(ring, walkways = OUTDOOR_WALKWAYS) {
	const { edgeKeys } = walkwayEdgesIntersectingPolygon(ring, walkways);
	if (!edgeKeys.length) return [];
	const keySet = new Set(edgeKeys);
	const hits = [];
	walkways.forEach((line, idx) => {
		if (!Array.isArray(line) || line.length < 2) return;
		for (let i = 0; i < line.length - 1; i++) {
			const key = undirectedEdgeKey(keyForCoord(line[i]), keyForCoord(line[i + 1]));
			if (keySet.has(key)) {
				hits.push(idx);
				return;
			}
		}
	});
	return hits;
}

export function normalizePolygonRing(coords) {
	if (!Array.isArray(coords) || coords.length < 3) return null;
	const ring = coords
		.filter((c) => Array.isArray(c) && c.length >= 2)
		.map((c) => [Number(c[0]), Number(c[1])])
		.filter((c) => Number.isFinite(c[0]) && Number.isFinite(c[1]));
	if (ring.length < 3) return null;
	const first = ring[0];
	const last = ring[ring.length - 1];
	if (first[0] !== last[0] || first[1] !== last[1]) ring.push([...first]);
	return ring;
}

export function circlePolygon(center, radiusMeters = 25, steps = 32) {
	if (!Array.isArray(center) || center.length < 2) return null;
	const ring = [];
	const lat = (center[1] * Math.PI) / 180;
	const lng = (center[0] * Math.PI) / 180;
	const d = radiusMeters / R_EARTH;
	for (let i = 0; i <= steps; i++) {
		const brng = (2 * Math.PI * i) / steps;
		const lat2 = Math.asin(
			Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(brng)
		);
		const lng2 =
			lng +
			Math.atan2(
				Math.sin(brng) * Math.sin(d) * Math.cos(lat),
				Math.cos(d) - Math.sin(lat) * Math.sin(lat2)
			);
		ring.push([(lng2 * 180) / Math.PI, (lat2 * 180) / Math.PI]);
	}
	return ring;
}
