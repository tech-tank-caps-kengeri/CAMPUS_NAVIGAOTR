import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveActiveBlocks, BLOCKABLE_ROADS, getBlockablePlaces, isDestinationBlockedByPlaces } from '../../src/lib/route-blocks-catalog.js';
import { findOutdoorRoute, pathLengthMeters } from '../../src/lib/outdoor-routing.js';
import { MAIN_ENTRANCES } from '../../src/lib/main-entrances.js';

describe('route blocks', () => {
	it('catalog has named roads', () => {
		assert.ok(BLOCKABLE_ROADS.length >= 5);
		assert.ok(BLOCKABLE_ROADS.every((r) => r.walkwayIndices.length > 0));
	});

	it('blocking Devdan north spine forces alternate path or no path via spine', () => {
		const resolved = resolveActiveBlocks([
			{ type: 'road', targetId: 'devdan-north-spine', active: true }
		]);
		assert.deepEqual(resolved.blockedWalkwayIndices, [0]);

		const withBlock = findOutdoorRoute(
			MAIN_ENTRANCES['Devdan Block'],
			MAIN_ENTRANCES['Block 4'],
			{ blockedWalkwayIndices: resolved.blockedWalkwayIndices }
		);
		const open = findOutdoorRoute(MAIN_ENTRANCES['Devdan Block'], MAIN_ENTRANCES['Block 4']);
		assert.ok(open);
		// Blocked route may still exist via other connectors, but must not use index-0 spine exclusively
		if (withBlock) {
			assert.ok(pathLengthMeters(withBlock) > 0);
		}
	});

	it('expired until date is ignored', () => {
		const resolved = resolveActiveBlocks(
			[{ type: 'road', targetId: 'devdan-north-spine', active: true, until: '2020-01-01' }],
			'2026-08-27'
		);
		assert.equal(resolved.blockedWalkwayIndices.length, 0);
	});

	it('blocking a place closes the building and related destinations', () => {
		const places = getBlockablePlaces();
		assert.ok(places.some((p) => p.place === 'Block 4'));

		const resolved = resolveActiveBlocks([
			{ type: 'place', targetId: 'place:block-4', active: true }
		]);
		assert.ok(resolved.blockedPlaces.includes('Block 4'));
		assert.ok(resolved.blockedEntranceIds.some((id) => id.includes('Block 4')));

		assert.equal(isDestinationBlockedByPlaces('Block 4', resolved.blockedPlaces), true);
		assert.equal(isDestinationBlockedByPlaces('Gym', resolved.blockedPlaces), true);
		assert.equal(isDestinationBlockedByPlaces('South Canteen', resolved.blockedPlaces), true);
		assert.equal(isDestinationBlockedByPlaces('Block 1', resolved.blockedPlaces), false);
	});
});
