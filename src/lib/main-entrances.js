/**
 * Canonical main-entrance coordinates [lng, lat] for campus navigation.
 * All menus (search, map popup, sub-venue, events, deep links) must resolve
 * through resolveMainEntrance() so routes approach the front / main path,
 * never a polygon back-corner fallback.
 *
 * Preference rules:
 * - Map-editor GeoJSON `destination` when present (path-side pin)
 * - Explicit front-entrance overrides (Block 3 / CAPS family)
 * - Venue entrance pins when GeoJSON destination is empty
 * - Never use polygon ring[0] for named places in this table
 */

/** @type {Record<string, [number, number]>} */
export const MAIN_ENTRANCES = {
	// Blocks 1–4 outdoor fronts for external approach (not the NH / highway, not indoor spine)
	'Block 1': [77.43794, 12.86270],
	'Block 2': [77.43819739350108, 12.862987292549626],
	'Block 3': [77.438869, 12.862155],
	'Block 4': [77.43909279950724, 12.862144807509239], // default: main-road entrance
	'Architecture Block': [77.43856050186861, 12.860465099951014],
	'Devdan Block': [77.43944299818281, 12.860406581107178],
	'Devadan Block': [77.43944299818281, 12.860406581107178],
	'PU College': [77.43727127425038, 12.860561896756215],

	// Amenities / outdoor
	'Open Auditorium': [77.438488, 12.862438],
	'North Canteen': [77.43921733062979, 12.859661471841568],
	'MBA Canteen': [77.43779, 12.86279],
	CCD: [77.439376, 12.861939],
	Chapel: [77.437702, 12.860101],
	Laundry: [77.44029991223346, 12.860543805499224],
	'Juice World': [77.439539, 12.862179],
	KNS: [77.436625, 12.862625],
	'KNS / Bandstand': [77.436625, 12.862625],
	Bandstand: [77.436625, 12.862625],
	// University exit / entry (user-surveyed)
	'Main Gate': [77.43491, 12.863846],
	'University Main Gate': [77.43491, 12.863846],
	'Campus Main Gate': [77.43491, 12.863846],
	'Amphitheatre 1': [77.43805, 12.8617],
	'Amphitheatre 2': [77.438, 12.861088],
	'Football Ground': [77.43686464882245, 12.861882398890462],
	'Football and track Playground': [77.43686464882245, 12.861882398890462],
	'Devadan Football Ground': [77.4413220822473, 12.858775924505295],
	'Block 5': [77.4386973525436, 12.861955453436156],
	'Block 6': [77.43986090198837, 12.862134370829297],
	'Basketball 1': [77.43716, 12.8619],
	'Basketball 2': [77.43695, 12.8618],
	'Tennis Court': [77.4368, 12.86119],
	'Long Jump': [77.43582, 12.86177],
	'Pond 1': [77.4387, 12.86159],
	'Pond 2': [77.43908, 12.86141],
	'Pond 3': [77.43952, 12.86144],
	'Pond 4': [77.44025, 12.86202],
	'Pond 5': [77.44066, 12.8617],
	'Pond 6': [77.44089, 12.86171],
	'Pond 7': [77.4414, 12.86148],
	'Pond 8': [77.43984, 12.86203],

	// Block 1 rooms (outdoor front of the actual building — south face)
	Auditorium: [77.43794, 12.86270],
	Library: [77.43794, 12.86270],
	'Accounts Office': [77.43794, 12.86270],

	// Block 3 rooms — outdoor south approach
	'Health Center': [77.438869, 12.862155],
	'CAPS Office': [77.438869, 12.862155],
	'Electric Lab': [77.438869, 12.862155],

	// Block 4 rooms — default to main-road entrance; resolveBestEntrance may switch
	'South Canteen': [77.43909279950724, 12.862144807509239],
	Gym: [77.43909279950724, 12.862144807509239],
	'Incubation Cell': [77.4386973525436, 12.861955453436156],
	'Engineering Labs': [77.43986090198837, 12.862134370829297]
};

/**
 * Places with more than one valid outdoor entrance.
 * Routing picks the entrance closest to the walker's start.
 */
export const MULTI_ENTRANCES = {
	'Block 4': [
		{
			id: 'block3-side',
			label: 'Block 3 side',
			coords: [77.43903555943622, 12.862557927710295]
		},
		{
			id: 'main-road',
			label: 'Main road',
			coords: [77.43909279950724, 12.862144807509239]
		}
	],
	'South Canteen': [
		{
			id: 'block3-side',
			label: 'Block 3 side',
			coords: [77.43903555943622, 12.862557927710295]
		},
		{
			id: 'main-road',
			label: 'Main road',
			coords: [77.43909279950724, 12.862144807509239]
		}
	],
	Gym: [
		{
			id: 'block3-side',
			label: 'Block 3 side',
			coords: [77.43903555943622, 12.862557927710295]
		},
		{
			id: 'main-road',
			label: 'Main road',
			coords: [77.43909279950724, 12.862144807509239]
		}
	]
};

function haversineMeters(a, b) {
	const R = 6371000;
	const toRad = (d) => (d * Math.PI) / 180;
	const dLat = toRad(b[1] - a[1]);
	const dLon = toRad(b[0] - a[0]);
	const lat1 = toRad(a[1]);
	const lat2 = toRad(b[1]);
	const x =
		Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
	return 2 * R * Math.asin(Math.sqrt(x));
}

/**
 * @param {string} name
 * @returns {{ id: string, label: string, coords: [number, number] }[]|null}
 */
export function getMultiEntrances(name) {
	const key = normalizeKey(name);
	for (const [entryName, entrances] of Object.entries(MULTI_ENTRANCES)) {
		if (normalizeKey(entryName) === key || key.includes(normalizeKey(entryName))) {
			return entrances;
		}
	}
	if (/\bblock\s*4\b/.test(key) || key.includes('south canteen') || key === 'gym') {
		return MULTI_ENTRANCES['Block 4'];
	}
	return null;
}

/**
 * Pick the best entrance for a place.
 * For multi-entrance places (Block 4 family): prefer the main-road door unless the
 * walker is already near the Block-3-side / indoor spine (within nearSideMeters).
 * @param {string} name
 * @param {[number, number]|null|undefined} fromCoords
 * @param {[number, number]|null|undefined} fallback
 * @param {{ nearSideMeters?: number }} [opts]
 * @returns {[number, number]|null}
 */
export function resolveBestEntrance(name, fromCoords = null, fallback = null, opts = {}) {
	const multi = getMultiEntrances(name);
	const nearSideMeters = opts.nearSideMeters ?? 45;

	if (multi && Array.isArray(fromCoords) && fromCoords.length >= 2) {
		const mainRoad = multi.find((e) => e.id === 'main-road') || multi[multi.length - 1];
		const side = multi.find((e) => e.id === 'block3-side');

		if (side) {
			const distToSide = haversineMeters(fromCoords, side.coords);
			if (distToSide <= nearSideMeters) {
				return [...side.coords];
			}
		}

		if (mainRoad) return [...mainRoad.coords];

		let best = multi[0];
		let bestDist = Infinity;
		for (const entrance of multi) {
			const d = haversineMeters(fromCoords, entrance.coords);
			if (d < bestDist) {
				bestDist = d;
				best = entrance;
			}
		}
		return [...best.coords];
	}

	return resolveMainEntrance(name, fallback);
}

/** Aliases → canonical MAIN_ENTRANCES key */
const ALIASES = {
	'devadan block': 'Devdan Block',
	'kns / bandstand': 'KNS',
	'kns bakes & treats': 'KNS',
	'football and track playground': 'Football Ground',
	'devadan football ground': 'Devadan Football Ground',
	caps: 'CAPS Office',
	'caps office': 'CAPS Office',
	health: 'Health Center',
	'health center': 'Health Center',
	electric: 'Electric Lab',
	'electric lab': 'Electric Lab',
	'university main gate': 'Main Gate',
	'campus main gate': 'Main Gate',
	'main entrance': 'Main Gate',
	'campus exit': 'Main Gate',
	exit: 'Main Gate',
	gate: 'Main Gate'
};

/**
 * Venues that exist under multiple blocks — must be scoped by parent block.
 * Unscoped resolveMainEntrance('Auditorium') would incorrectly send Devdan → Block 1.
 */
const PARENT_SCOPED_VENUES = new Set([
	'auditorium',
	'library',
	'seminar hall',
	'staff room',
	'conference rooms'
]);

/**
 * @param {string} name
 * @returns {string}
 */
function normalizeKey(name) {
	return String(name || '')
		.trim()
		.toLowerCase()
		.replace(/\s+/g, ' ');
}

/**
 * Resolve the main-entrance coordinate for a place name.
 * @param {string} name
 * @param {[number, number]|null|undefined} fallback
 * @returns {[number, number]|null}
 */
export function resolveMainEntrance(name, fallback = null) {
	if (!name && fallback) return fallback;

	const key = normalizeKey(name);
	if (!key) return fallback || null;

	// Ambiguous room names need resolveVenueEntrance(parent)
	if (PARENT_SCOPED_VENUES.has(key)) {
		if (Array.isArray(fallback) && fallback.length >= 2) {
			return [Number(fallback[0]), Number(fallback[1])];
		}
		return null;
	}

	const aliasTarget = ALIASES[key];
	if (aliasTarget && MAIN_ENTRANCES[aliasTarget]) {
		return [...MAIN_ENTRANCES[aliasTarget]];
	}

	for (const [entryName, coords] of Object.entries(MAIN_ENTRANCES)) {
		if (normalizeKey(entryName) === key) {
			return [...coords];
		}
	}

	// Compound navigation labels e.g. "Block 3 - CAPS Office (Ground Floor)"
	// Match longest entrance name contained in the label first.
	const contained = Object.entries(MAIN_ENTRANCES)
		.map(([entryName, coords]) => ({ entryKey: normalizeKey(entryName), coords }))
		.filter(({ entryKey }) => entryKey.length >= 4 && key.includes(entryKey))
		.sort((a, b) => b.entryKey.length - a.entryKey.length);
	if (contained.length) {
		return [...contained[0].coords];
	}

	// Block 3 family keywords (legacy override behavior)
	if (
		key.includes('block 3') ||
		/\bcaps\b/.test(key) ||
		/\bhealth\b/.test(key) ||
		/\belectric\b/.test(key)
	) {
		return [...MAIN_ENTRANCES['Block 3']];
	}

	if (Array.isArray(fallback) && fallback.length >= 2) {
		return [Number(fallback[0]), Number(fallback[1])];
	}

	return null;
}

/**
 * Resolve entrance for a sub-venue under a selected parent block.
 * @param {string} venueName
 * @param {string} parentBlockName
 * @param {[number, number]|null|undefined} parentFallback
 * @returns {[number, number]|null}
 */
export function resolveVenueEntrance(venueName, parentBlockName, parentFallback = null) {
	const venueKey = normalizeKey(venueName);
	const parentKey = normalizeKey(parentBlockName);

	if (PARENT_SCOPED_VENUES.has(venueKey)) {
		// Block 1–specific rooms keep their dedicated pins when parent is Block 1
		if (parentKey === 'block 1') {
			for (const [entryName, coords] of Object.entries(MAIN_ENTRANCES)) {
				if (normalizeKey(entryName) === venueKey) return [...coords];
			}
		}
		return resolveMainEntrance(parentBlockName, parentFallback);
	}

	const direct = resolveMainEntrance(venueName, null);
	if (direct) return direct;

	return resolveMainEntrance(parentBlockName, parentFallback);
}

/**
 * Parse a GeoJSON destination property; return null if empty/invalid.
 * @param {unknown} dest
 * @returns {[number, number]|null}
 */
export function parseDestinationProp(dest) {
	if (!dest) return null;
	try {
		const parsed = typeof dest === 'string' ? JSON.parse(dest) : dest;
		if (Array.isArray(parsed) && parsed.length >= 2) {
			const lng = Number(parsed[0]);
			const lat = Number(parsed[1]);
			if (Number.isFinite(lng) && Number.isFinite(lat)) {
				return [lng, lat];
			}
		}
	} catch {
		// ignore
	}
	return null;
}

/**
 * Pick navigation target for a named feature: main entrance > GeoJSON dest > fallback.
 * Intentionally skips polygon ring[0] when a main entrance exists.
 * @param {string} name
 * @param {unknown} destinationProp
 * @param {[number, number]|null|undefined} geometryFallback
 * @returns {[number, number]|null}
 */
export function resolveFeatureDestination(name, destinationProp, geometryFallback = null) {
	const main = resolveMainEntrance(name, null);
	if (main) return main;

	const fromProp = parseDestinationProp(destinationProp);
	if (fromProp) return fromProp;

	if (Array.isArray(geometryFallback) && geometryFallback.length >= 2) {
		return [Number(geometryFallback[0]), Number(geometryFallback[1])];
	}

	return null;
}
