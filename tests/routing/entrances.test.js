import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	MAIN_ENTRANCES,
	resolveMainEntrance,
	resolveBestEntrance,
	resolveVenueEntrance,
	getMultiEntrances
} from '../../src/lib/main-entrances.js';

describe('main entrance resolver', () => {
	it('Block 1 uses south outdoor front, not NH pin', () => {
		const pin = resolveMainEntrance('Block 1');
		assert.ok(Math.abs(pin[0] - 77.43794) < 1e-4);
		assert.ok(Math.abs(pin[1] - 12.8627) < 1e-4);
	});

	it('Block 4 defaults to main-road entrance', () => {
		const pin = resolveMainEntrance('Block 4');
		assert.ok(Math.abs(pin[0] - 77.439093) < 1e-3);
	});

	it('Main Gate resolves to campus main gate entrance', () => {
		const pin = resolveMainEntrance('Main Gate');
		assert.ok(pin);
		assert.ok(Math.abs(pin[0] - 77.435001) < 1e-9);
		assert.ok(Math.abs(pin[1] - 12.863724) < 1e-9);
	});

	it('Devdan Auditorium does not resolve to Block 1', () => {
		const pin = resolveVenueEntrance('Auditorium', 'Devdan Block', MAIN_ENTRANCES['Devdan Block']);
		assert.ok(pin);
		assert.notDeepEqual(pin, MAIN_ENTRANCES['Block 1']);
	});

	it('Block 4 multi-entrances exist for Gym and South Canteen', () => {
		assert.equal(getMultiEntrances('Gym')?.length, 2);
		assert.equal(getMultiEntrances('South Canteen')?.length, 2);
	});

	it('Block 1 has south front and north entrance', () => {
		const entrances = getMultiEntrances('Block 1');
		assert.equal(entrances?.length, 2);
		const north = entrances.find((e) => e.id === 'north-entrance');
		assert.ok(north);
		assert.ok(Math.abs(north.coords[1] - 12.86313115953207) < 1e-9);
		assert.ok(Math.abs(north.coords[0] - 77.4377926188033) < 1e-9);
	});
});

describe('Block 4 dual entrance (straight-line fallback)', () => {
	const block3Outdoor = [77.438869, 12.862155];
	const nh = [77.436153, 12.862577];
	const mainRoad = [77.439093, 12.862145];
	const block3Side = [77.439036, 12.862558];

	it('from Block 3 outdoor prefers main-road by haversine (Map uses path length)', () => {
		const pin = resolveBestEntrance('Block 4', block3Outdoor);
		assert.ok(getDistance(pin, mainRoad) < getDistance(pin, block3Side));
	});

	it('from NH prefers block3-side by haversine fallback', () => {
		const pin = resolveBestEntrance('Block 4', nh);
		assert.ok(getDistance(pin, block3Side) < getDistance(pin, mainRoad));
	});
});

function getDistance(a, b) {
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
