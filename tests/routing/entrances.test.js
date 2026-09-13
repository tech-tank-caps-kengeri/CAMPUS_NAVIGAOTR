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

	it('Devdan Auditorium does not resolve to Block 1', () => {
		const pin = resolveVenueEntrance('Auditorium', 'Devdan Block', MAIN_ENTRANCES['Devdan Block']);
		assert.ok(pin);
		assert.notDeepEqual(pin, MAIN_ENTRANCES['Block 1']);
	});

	it('Block 4 multi-entrances exist for Gym and South Canteen', () => {
		assert.equal(getMultiEntrances('Gym')?.length, 2);
		assert.equal(getMultiEntrances('South Canteen')?.length, 2);
	});
});

describe('Block 4 dual entrance (prefer main road)', () => {
	const block3Outdoor = [77.438869, 12.862155];
	const nh = [77.436153, 12.862577];
	const nearSide = [77.439036, 12.862558];
	const mainRoad = [77.439093, 12.862145];
	const block3Side = [77.439036, 12.862558];

	it('from Block 3 outdoor prefers main-road', () => {
		const pin = resolveBestEntrance('Block 4', block3Outdoor);
		assert.ok(getDistance(pin, mainRoad) < getDistance(pin, block3Side));
	});

	it('from NH prefers main-road (not side door just because it is closer)', () => {
		const pin = resolveBestEntrance('Block 4', nh);
		assert.ok(getDistance(pin, mainRoad) < 5);
	});

	it('when already at Block-3-side, keeps side entrance', () => {
		const pin = resolveBestEntrance('Block 4', nearSide);
		assert.ok(getDistance(pin, block3Side) < 5);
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
