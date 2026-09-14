import { normalizePolygonRing } from './route-block-geometry.js';

export function validateRouteBlock(data) {
	const errors = [];
	const type = data?.type;
	if (!type || !['road', 'entrance', 'place', 'custom', 'area'].includes(type)) {
		errors.push('type must be "road", "entrance", "place", "custom", or "area"');
		return errors;
	}

	if (type === 'road' || type === 'entrance' || type === 'place') {
		if (!data?.targetId || typeof data.targetId !== 'string') {
			errors.push('targetId is required');
		}
		return errors;
	}

	if (type === 'custom') {
		const coords = data.geometry?.coordinates;
		if (!Array.isArray(coords) || coords.length < 2) {
			errors.push('custom block requires a map point (click the preview map)');
		} else if (!Number.isFinite(Number(coords[0])) || !Number.isFinite(Number(coords[1]))) {
			errors.push('custom block coordinates are invalid');
		}
		return errors;
	}

	if (type === 'area') {
		const raw =
			data.geometry?.type === 'Polygon'
				? data.geometry.coordinates?.[0] || data.geometry.coordinates
				: data.geometry?.coordinates;
		const ring = normalizePolygonRing(raw);
		if (!ring || ring.length < 4) {
			errors.push('area block requires a closed polygon (at least 3 corners on the map)');
		}
	}

	return errors;
}
