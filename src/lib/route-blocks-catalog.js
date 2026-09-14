/**
 * Catalog of blockable campus roads & entrances for admin + routing.
 * walkwayIndices refer to OUTDOOR_WALKWAYS in outdoor-walkways-data.js
 */

import { MAIN_ENTRANCES, MULTI_ENTRANCES } from './main-entrances.js';
import { OUTDOOR_WALKWAYS } from './outdoor-walkways-data.js';
	import {
	walkwayEdgesNearPoint,
	walkwayEdgesIntersectingPolygon,
	circlePolygon,
	normalizePolygonRing
} from './route-block-geometry.js';

/** @typedef {{ id: string, label: string, group: string, walkwayIndices: number[] }} BlockableRoad */
/** @typedef {{ id: string, label: string, place: string, entranceId?: string, coords: [number, number] }} BlockableEntrance */
/** @typedef {{ id: string, label: string, group: string, place: string, coords: [number, number], matchPatterns: string[] }} BlockablePlace */

/** Top-level campus places that can be fully closed to navigation. */
const PLACE_DEFINITIONS = [
	{
		place: 'Block 1',
		group: 'Academic blocks',
		matchPatterns: [
			'block 1',
			'auditorium',
			'library',
			'accounts office',
			'conference rooms',
			'chemistry lab',
			'staff room',
			'principal office',
			'admin block'
		]
	},
	{ place: 'Block 2', group: 'Academic blocks', matchPatterns: ['block 2'] },
	{
		place: 'Block 3',
		group: 'Academic blocks',
		matchPatterns: ['block 3', 'caps', 'health', 'electric']
	},
	{
		place: 'Block 4',
		group: 'Academic blocks',
		matchPatterns: ['block 4', 'south canteen', 'gym']
	},
	{ place: 'Block 5', group: 'Academic blocks', matchPatterns: ['block 5', 'incubation cell'] },
	{ place: 'Block 6', group: 'Academic blocks', matchPatterns: ['block 6', 'engineering labs'] },
	{ place: 'Architecture Block', group: 'Academic blocks', matchPatterns: ['architecture block', 'architecture'] },
	{ place: 'Devdan Block', group: 'Academic blocks', matchPatterns: ['devdan block', 'devadan block'] },
	{ place: 'PU College', group: 'Academic blocks', matchPatterns: ['pu college'] },
	{ place: 'Open Auditorium', group: 'Academic blocks', matchPatterns: ['open auditorium'] },
	{ place: 'North Canteen', group: 'Amenities', matchPatterns: ['north canteen'] },
	{ place: 'MBA Canteen', group: 'Amenities', matchPatterns: ['mba canteen'] },
	{ place: 'CCD', group: 'Amenities', matchPatterns: ['ccd'] },
	{ place: 'Chapel', group: 'Amenities', matchPatterns: ['chapel'] },
	{ place: 'Laundry', group: 'Amenities', matchPatterns: ['laundry'] },
	{ place: 'Juice World', group: 'Amenities', matchPatterns: ['juice world'] },
	{ place: 'KNS / Bandstand', group: 'Amenities', matchPatterns: ['kns', 'bandstand'] },
	{ place: 'Amphitheatre 1', group: 'Outdoor venues', matchPatterns: ['amphitheatre 1', 'amphi 1'] },
	{ place: 'Amphitheatre 2', group: 'Outdoor venues', matchPatterns: ['amphitheatre 2', 'amphi 2'] },
	{ place: 'Football Ground', group: 'Sports', matchPatterns: ['football ground', 'football and track playground'] },
	{ place: 'Basketball 1', group: 'Sports', matchPatterns: ['basketball 1'] },
	{ place: 'Basketball 2', group: 'Sports', matchPatterns: ['basketball 2'] },
	{ place: 'Tennis Court', group: 'Sports', matchPatterns: ['tennis court'] },
	{ place: 'Long Jump', group: 'Sports', matchPatterns: ['long jump'] }
];

function normalizePlaceKey(name) {
	return String(name || '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

function placeSlug(name) {
	return normalizePlaceKey(name).replace(/\s+/g, '-');
}

/** @type {BlockableRoad[]} */
export const BLOCKABLE_ROADS = [
	{
		id: 'devdan-north-spine',
		label: 'Devdan → main road (north spine)',
		group: 'Access roads',
		walkwayIndices: [0]
	},
	{
		id: 'block4-main-road-approach',
		label: 'Block 4 main-road approach',
		group: 'Block 4',
		walkwayIndices: [1]
	},
	{
		id: 'block4-block3-side-approach',
		label: 'Block 4 Block-3-side approach',
		group: 'Block 4',
		walkwayIndices: [2, 3]
	},
	{
		id: 'block4-door-link',
		label: 'Block 4 between doors (parallel strip)',
		group: 'Block 4',
		walkwayIndices: [4]
	},
	{
		id: 'amphi-mid-campus',
		label: 'Amphitheatre mid-campus link',
		group: 'Amphitheatre',
		walkwayIndices: [8, 9, 10]
	},
	{
		id: 'amphi-left-turn-from-devdan',
		label: 'Devdan left-turn to Amphitheatre',
		group: 'Amphitheatre',
		walkwayIndices: [10, 11]
	},
	{
		id: 'south-road-amphi',
		label: 'South road ↔ Amphitheatre / west',
		group: 'Amphitheatre',
		walkwayIndices: [6]
	},
	{
		id: 'nh-west-approach',
		label: 'NH / west approach to Block 1',
		group: 'West campus',
		walkwayIndices: [7]
	},
	{
		id: 'main-east-west-road',
		label: 'Main east–west campus road (OA / CCD / Juice)',
		group: 'Main road',
		walkwayIndices: [45]
	},
	{
		id: 'devdan-architecture-link',
		label: 'Devdan ↔ Architecture outdoor',
		group: 'Access roads',
		walkwayIndices: [31]
	},
	{
		id: 'north-canteen-link',
		label: 'Devdan → North Canteen',
		group: 'Access roads',
		walkwayIndices: [42, 43, 44]
	},
	{
		id: 'mba-canteen-approach',
		label: 'MBA Canteen approach',
		group: 'West campus',
		walkwayIndices: [39, 40, 41]
	},
	{
		id: 'chapel-south-spine',
		label: 'South spine (Chapel / Architecture / Devdan)',
		group: 'Access roads',
		walkwayIndices: [36, 37, 38]
	}
];

/** Build entrance catalog from MAIN + MULTI entrances */
export function getBlockableEntrances() {
	/** @type {BlockableEntrance[]} */
	const list = [];

	for (const [place, entrances] of Object.entries(MULTI_ENTRANCES)) {
		for (const e of entrances) {
			list.push({
				id: `entrance:${place}:${e.id}`,
				label: `${place} — ${e.label}`,
				place,
				entranceId: e.id,
				coords: e.coords
			});
		}
	}

	for (const [place, coords] of Object.entries(MAIN_ENTRANCES)) {
		if (MULTI_ENTRANCES[place]) continue; // already covered as multi
		list.push({
			id: `entrance:${place}`,
			label: `${place} (main entrance)`,
			place,
			coords
		});
	}

	return list.sort((a, b) => a.label.localeCompare(b.label));
}

/** Buildings / blocks that can be fully closed. */
export function getBlockablePlaces() {
	/** @type {BlockablePlace[]} */
	const list = [];
	for (const def of PLACE_DEFINITIONS) {
		const coords = MAIN_ENTRANCES[def.place];
		if (!coords) continue;
		list.push({
			id: `place:${placeSlug(def.place)}`,
			label: def.place,
			group: def.group,
			place: def.place,
			coords,
			matchPatterns: def.matchPatterns
		});
	}
	return list.sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));
}

export function getRoadById(id) {
	return BLOCKABLE_ROADS.find((r) => r.id === id) || null;
}

export function getEntranceById(id) {
	return getBlockableEntrances().find((e) => e.id === id) || null;
}

export function getPlaceById(id) {
	return getBlockablePlaces().find((p) => p.id === id) || null;
}

export function destinationMatchesBlockedPlace(destinationName, blockedPlaceName, matchPatterns = null) {
	const dest = normalizePlaceKey(destinationName);
	const blocked = normalizePlaceKey(blockedPlaceName);
	if (!dest || !blocked) return false;
	if (dest === blocked || dest.includes(blocked) || blocked.includes(dest)) return true;

	const patterns =
		matchPatterns ||
		getBlockablePlaces().find((p) => normalizePlaceKey(p.place) === blocked)?.matchPatterns ||
		[];
	return patterns.some((pattern) => {
		const pat = normalizePlaceKey(pattern);
		return pat && (dest.includes(pat) || pat.includes(dest));
	});
}

export function isDestinationBlockedByPlaces(destinationName, blockedPlaces = []) {
	for (const blocked of blockedPlaces) {
		const def = getBlockablePlaces().find(
			(p) => normalizePlaceKey(p.place) === normalizePlaceKey(blocked)
		);
		if (destinationMatchesBlockedPlace(destinationName, blocked, def?.matchPatterns)) {
			return true;
		}
	}
	return false;
}

/** LineStrings for a blockable road (for map preview). */
export function getRoadLineStrings(roadId) {
	const road = getRoadById(roadId);
	if (!road) return [];
	return road.walkwayIndices
		.map((i) => OUTDOOR_WALKWAYS[i])
		.filter((line) => Array.isArray(line) && line.length >= 2);
}

/** Preview payload for admin UI map. */
export function getBlockPreview(type, targetId, extras = {}) {
	if (type === 'custom') {
		const point = extras.geometry?.coordinates || extras.point;
		if (!Array.isArray(point) || point.length < 2) return null;
		const radius = Math.max(5, Number(extras.radiusMeters) || 25);
		const { segments } = walkwayEdgesNearPoint(point, radius);
		const lines = segments;
		const circle = circlePolygon(point, radius);
		const flat = [...lines.flat(), ...(circle || [])];
		return {
			kind: 'custom',
			id: targetId || 'custom',
			label: extras.label || 'Custom construction spot',
			group: 'Custom',
			description: `Blocks path sections within ~${radius} m of the pin (${lines.length} section${lines.length === 1 ? '' : 's'}).`,
			point,
			radiusMeters: radius,
			circle,
			lines,
			center: point,
			bounds: boundsOfCoords(flat.length ? flat : [point], 0.00055)
		};
	}
	if (type === 'area') {
		const ring =
			extras.geometry?.type === 'Polygon'
				? normalizePolygonRing(extras.geometry.coordinates?.[0] || extras.geometry.coordinates)
				: normalizePolygonRing(extras.ring || extras.geometry?.coordinates);
		if (!ring) return null;
		const { segments } = walkwayEdgesIntersectingPolygon(ring);
		const lines = segments;
		const flat = [...ring, ...lines.flat()];
		return {
			kind: 'area',
			id: targetId || 'area',
			label: extras.label || 'Construction area',
			group: 'Custom',
			description: `Closes path sections that enter this area (${lines.length} section${lines.length === 1 ? '' : 's'} — not whole roads).`,
			ring,
			lines,
			center: centroidOfCoords(ring),
			bounds: boundsOfCoords(flat, 0.00045)
		};
	}

	if (!targetId) return null;
	if (type === 'road') {
		const road = getRoadById(targetId);
		const lines = getRoadLineStrings(targetId);
		if (!road || !lines.length) return null;
		const flat = lines.flat();
		return {
			kind: 'road',
			id: road.id,
			label: road.label,
			group: road.group,
			description: `Closes ${lines.length} walkway segment${lines.length === 1 ? '' : 's'} on the outdoor network.`,
			lines,
			center: centroidOfCoords(flat),
			bounds: boundsOfCoords(flat)
		};
	}
	if (type === 'entrance') {
		const ent = getEntranceById(targetId);
		if (!ent) return null;
		const siblings =
			MULTI_ENTRANCES[ent.place]?.map((e) => ({
				id: e.id,
				label: e.label,
				coords: e.coords,
				blocked: e.id === ent.entranceId
			})) || [];
		return {
			kind: 'entrance',
			id: ent.id,
			label: ent.label,
			group: ent.place,
			description: ent.entranceId
				? `Walkers cannot use the “${ent.label.split('—')[1]?.trim() || 'selected'}” door for ${ent.place}.`
				: `Main entrance for ${ent.place} is closed to outdoor routing.`,
			point: ent.coords,
			siblings,
			center: ent.coords,
			bounds: boundsOfCoords([ent.coords], 0.00045)
		};
	}
	if (type === 'place') {
		const place = getPlaceById(targetId);
		if (!place) return null;
		const entrances = getBlockableEntrances().filter(
			(e) => normalizePlaceKey(e.place) === normalizePlaceKey(place.place)
		);
		const points = entrances.length ? entrances.map((e) => e.coords) : [place.coords];
		return {
			kind: 'place',
			id: place.id,
			label: place.label,
			group: place.group,
			description: `Entire area closed — navigation to ${place.place} and related rooms is disabled.`,
			point: place.coords,
			points,
			center: place.coords,
			bounds: boundsOfCoords(points, 0.00055)
		};
	}
	return null;
}

function centroidOfCoords(coords) {
	if (!coords.length) return [77.4388, 12.8619];
	let x = 0;
	let y = 0;
	for (const c of coords) {
		x += c[0];
		y += c[1];
	}
	return [x / coords.length, y / coords.length];
}

function boundsOfCoords(coords, pad = 0.00035) {
	if (!coords.length) {
		return [
			[77.436, 12.86],
			[77.441, 12.864]
		];
	}
	let minLng = Infinity;
	let minLat = Infinity;
	let maxLng = -Infinity;
	let maxLat = -Infinity;
	for (const c of coords) {
		minLng = Math.min(minLng, c[0]);
		minLat = Math.min(minLat, c[1]);
		maxLng = Math.max(maxLng, c[0]);
		maxLat = Math.max(maxLat, c[1]);
	}
	return [
		[minLng - pad, minLat - pad],
		[maxLng + pad, maxLat + pad]
	];
}

/**
 * Resolve active blocks into walkway indices + blocked entrance keys.
 * @param {Array<{ type: string, targetId: string, active?: boolean, until?: string|null, geometry?: object, radiusMeters?: number }>} blocks
 */
export function resolveActiveBlocks(blocks, todayIso = new Date().toISOString().split('T')[0]) {
	const walkwayIndexSet = new Set();
	const edgeKeySet = new Set();
	/** @type {number[][][]} */
	const blockedSegments = [];
	const blockedEntranceIds = new Set();
	const blockedPlaces = new Set();
	/** @type {object[]} */
	const customGeometries = [];

	for (const b of blocks || []) {
		if (b.active === false) continue;
		if (b.until && b.until < todayIso) continue;

		if (b.type === 'road') {
			const road = getRoadById(b.targetId);
			if (road) road.walkwayIndices.forEach((i) => walkwayIndexSet.add(i));
		} else if (b.type === 'entrance') {
			blockedEntranceIds.add(b.targetId);
			const ent = getEntranceById(b.targetId);
			if (ent?.place) blockedPlaces.add(ent.place);
		} else if (b.type === 'place') {
			const place = getPlaceById(b.targetId);
			if (place) {
				blockedPlaces.add(place.place);
				blockedEntranceIds.add(`entrance:${place.place}`);
				for (const ent of getBlockableEntrances()) {
					if (normalizePlaceKey(ent.place) === normalizePlaceKey(place.place)) {
						blockedEntranceIds.add(ent.id);
					}
				}
			}
		} else if (b.type === 'custom') {
			const point = b.geometry?.coordinates;
			if (Array.isArray(point) && point.length >= 2) {
				const radius = Math.max(5, Number(b.radiusMeters) || 25);
				const { edgeKeys, segments } = walkwayEdgesNearPoint(point, radius);
				edgeKeys.forEach((k) => edgeKeySet.add(k));
				blockedSegments.push(...segments);
				customGeometries.push({
					kind: 'custom',
					point,
					radiusMeters: radius,
					label: b.label,
					segments
				});
			}
		} else if (b.type === 'area') {
			const ring =
				b.geometry?.type === 'Polygon'
					? normalizePolygonRing(b.geometry.coordinates?.[0] || b.geometry.coordinates)
					: normalizePolygonRing(b.geometry?.coordinates);
			if (ring) {
				const { edgeKeys, segments } = walkwayEdgesIntersectingPolygon(ring);
				edgeKeys.forEach((k) => edgeKeySet.add(k));
				blockedSegments.push(...segments);
				customGeometries.push({ kind: 'area', ring, label: b.label, segments });
			}
		}
	}

	return {
		blockedWalkwayIndices: [...walkwayIndexSet].sort((a, b) => a - b),
		blockedEdgeKeys: [...edgeKeySet],
		blockedSegments,
		blockedEntranceIds: [...blockedEntranceIds],
		blockedPlaces: [...blockedPlaces],
		customGeometries
	};
}
