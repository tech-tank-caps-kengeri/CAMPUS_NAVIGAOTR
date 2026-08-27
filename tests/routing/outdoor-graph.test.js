import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAIN_ENTRANCES } from '../../src/lib/main-entrances.js';
import {
	auditOutdoorGraph,
	findOutdoorRoute,
	pathLengthMeters,
	getDistance
} from '../../src/lib/outdoor-routing.js';

describe('outdoor walkway graph', () => {
	it('is one connected component with no endpoint gaps <= 18m', () => {
		const audit = auditOutdoorGraph();
		assert.equal(audit.components, 1, `expected 1 component, got ${audit.components}`);
		assert.equal(audit.gapsUnder18m, 0, `found ${audit.gapsUnder18m} gaps`);
		assert.ok(audit.nodeCount >= 100);
	});

	it('Devdan → Amphitheatre 1 turns left (no north U-loop via Block 3/4 road)', () => {
		const start = MAIN_ENTRANCES['Devdan Block'];
		const end = MAIN_ENTRANCES['Amphitheatre 1'];
		const path = findOutdoorRoute(start, end);
		assert.ok(path && path.length >= 4);
		const goesNorthLoop = path.some((p) => p[1] > 12.8619);
		const turnsLeft = path.some(
			(p) => Math.abs(p[0] - 77.439245) < 1e-4 || Math.abs(p[0] - 77.439054) < 1e-4
		);
		assert.equal(goesNorthLoop, false);
		assert.equal(turnsLeft, true);
		assert.ok(pathLengthMeters(path) < 350);
	});

	it('NH → Block 4 is direct (~360m), not a kilometer U-loop', () => {
		const start = [77.436153, 12.862577];
		const end = MAIN_ENTRANCES['Block 4'];
		const path = findOutdoorRoute(start, end);
		assert.ok(path);
		assert.ok(pathLengthMeters(path) < 450);
	});

	it('Devdan → Block 1 stays under 450m on outdoor network', () => {
		const path = findOutdoorRoute(MAIN_ENTRANCES['Devdan Block'], MAIN_ENTRANCES['Block 1']);
		assert.ok(path);
		assert.ok(pathLengthMeters(path) < 450);
	});

	it('all priority entrances snap to graph within 1m', () => {
		const audit = auditOutdoorGraph();
		assert.equal(audit.components, 1);
		const critical = [
			'Block 1',
			'Block 3',
			'Block 4',
			'Devdan Block',
			'Amphitheatre 1',
			'Open Auditorium',
			'CCD',
			'South Canteen',
			'Gym'
		];
		for (const name of critical) {
			const pin = MAIN_ENTRANCES[name];
			const path = findOutdoorRoute(pin, pin);
			assert.ok(path, `${name} not on outdoor graph`);
			assert.ok(getDistance(pin, path[0]) <= 1, `${name} snap > 1m`);
		}
	});
});
