import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	isNearFutureEvent,
	isPastEvent,
	matchesBlock,
	getEventCoords,
	getTodayIso
} from '../../src/lib/event-utils.js';

const TODAY = getTodayIso();

describe('event date filters', () => {
	it('hides July 2026 past events from near-future spotlight', () => {
		assert.equal(isNearFutureEvent({ date: '2026-07-27' }, TODAY), false);
		assert.equal(isPastEvent({ date: '2026-07-16' }, TODAY), true);
	});

	it('shows September 2026 upcoming events', () => {
		assert.equal(isNearFutureEvent({ date: '2026-09-05' }, TODAY), true);
		assert.equal(isNearFutureEvent({ date: '2026-09-20' }, TODAY), true);
	});

	it('matches Block 4 events by venue', () => {
		assert.equal(matchesBlock({ venue: 'Block 4 Audi', title: 'MIME' }, 'Block 4'), true);
		assert.equal(matchesBlock({ venue: 'Devdan Block Audi', title: 'STREET PLAY' }, 'Devdan Block'), true);
	});
});

describe('event coordinates', () => {
	it('reads latitude/longitude fallback from JSON events', () => {
		const coords = getEventCoords({
			title: 'MIME',
			latitude: 12.862144807509239,
			longitude: 77.43909279950724
		});
		assert.deepEqual(coords, [77.43909279950724, 12.862144807509239]);
	});

	it('prefers location.coordinates when present', () => {
		const coords = getEventCoords({
			location: { coordinates: [77.1, 12.2] },
			latitude: 12.9,
			longitude: 77.9
		});
		assert.deepEqual(coords, [77.1, 12.2]);
	});
});
