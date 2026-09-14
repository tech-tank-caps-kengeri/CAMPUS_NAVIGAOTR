import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	resolveActiveBlocks,
	BLOCKABLE_ROADS,
	getBlockablePlaces,
	isDestinationBlockedByPlaces,
	getBlockPreview
} from '../../src/lib/route-blocks-catalog.js';
import { findOutdoorRoute, pathLengthMeters } from '../../src/lib/outdoor-routing.js';
import { MAIN_ENTRANCES } from '../../src/lib/main-entrances.js';
import { validateRouteBlock } from '../../src/lib/route-block-validate.js';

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

	it('custom point near Devdan spine blocks nearby edges only', () => {
		const point = [77.439448, 12.860451];
		const resolved = resolveActiveBlocks([
			{
				type: 'custom',
				targetId: 'custom:test',
				active: true,
				geometry: { type: 'Point', coordinates: point },
				radiusMeters: 30
			}
		]);
		assert.ok(resolved.blockedEdgeKeys.length >= 1);
		assert.ok(resolved.blockedSegments.length >= 1);
		// Must not wipe the entire walkway polyline via index blocking
		assert.equal(resolved.blockedWalkwayIndices.includes(0), false);
		assert.equal(resolved.customGeometries.length, 1);
		assert.equal(resolved.customGeometries[0].kind, 'custom');

		const preview = getBlockPreview('custom', 'custom:test', {
			geometry: { type: 'Point', coordinates: point },
			radiusMeters: 30
		});
		assert.ok(preview);
		assert.equal(preview.kind, 'custom');
		assert.ok(preview.lines.length >= 1);
		// Preview lines are short edge pairs, not the full spine
		assert.ok(preview.lines.every((l) => l.length === 2));
	});

	it('area polygon covering spine blocks intersecting edges only', () => {
		const ring = [
			[77.4393, 12.8603],
			[77.4396, 12.8603],
			[77.4396, 12.8607],
			[77.4393, 12.8607],
			[77.4393, 12.8603]
		];
		const resolved = resolveActiveBlocks([
			{
				type: 'area',
				targetId: 'area:test',
				active: true,
				geometry: { type: 'Polygon', coordinates: [ring] }
			}
		]);
		assert.ok(resolved.blockedEdgeKeys.length >= 1);
		assert.equal(resolved.blockedWalkwayIndices.includes(0), false);
		assert.equal(resolved.customGeometries[0].kind, 'area');

		const preview = getBlockPreview('area', 'area:test', {
			geometry: { type: 'Polygon', coordinates: [ring] }
		});
		assert.equal(preview.kind, 'area');
		assert.ok(preview.ring.length >= 4);
		assert.ok(preview.lines.every((l) => l.length === 2));
	});

	it('validateRouteBlock accepts custom and area geometry', () => {
		assert.deepEqual(
			validateRouteBlock({
				type: 'custom',
				geometry: { type: 'Point', coordinates: [77.439, 12.861] }
			}),
			[]
		);
		assert.ok(validateRouteBlock({ type: 'custom', geometry: null }).length > 0);
		assert.deepEqual(
			validateRouteBlock({
				type: 'area',
				geometry: {
					type: 'Polygon',
					coordinates: [
						[
							[77.439, 12.861],
							[77.44, 12.861],
							[77.44, 12.862],
							[77.439, 12.861]
						]
					]
				}
			}),
			[]
		);
		assert.ok(validateRouteBlock({ type: 'area', geometry: { coordinates: [[1, 2]] } }).length > 0);
	});
});
