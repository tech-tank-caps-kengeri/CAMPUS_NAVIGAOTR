import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	isNearFutureEvent,
	isPastEvent,
	matchesBlock,
	getEventCoords,
	getTodayIso,
	addDaysIso,
	getAllEventPocs,
	getEventPoc,
	eventMatchesQuery
} from '../../src/lib/event-utils.js';

const TODAY = getTodayIso();

describe('event date filters', () => {
	it('hides past events from near-future spotlight', () => {
		assert.equal(isNearFutureEvent({ date: '2026-07-27' }, TODAY), false);
		assert.equal(isPastEvent({ date: '2026-07-16' }, TODAY), true);
	});

	it('shows upcoming events within the near-future horizon', () => {
		const soon = addDaysIso(TODAY, 5);
		const later = addDaysIso(TODAY, 20);
		assert.equal(isNearFutureEvent({ date: soon }, TODAY), true);
		assert.equal(isNearFutureEvent({ date: later }, TODAY), true);
		assert.equal(isPastEvent({ date: soon }, TODAY), false);
	});

	it('matches Block 4 events by venue', () => {
		assert.equal(matchesBlock({ venue: 'Block 4 Audi', title: 'MIME' }, 'Block 4'), true);
		assert.equal(
			matchesBlock({ venue: 'Devdan Block Audi', title: 'STREET PLAY' }, 'Devdan Block'),
			true
		);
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

describe('event POCs', () => {
	const sample = {
		facultyPocName: 'Dr Rao',
		facultyPocPhone: '+91 90000 11111',
		studentPocName1: 'Anita',
		studentPocPhone1: '+91 90000 22222',
		studentPocName2: 'Vikram',
		studentPocPhone2: '+91 90000 33333',
		pocName: 'Dr Rao',
		pocPhone: '+91 90000 11111'
	};

	it('returns all role-labeled POCs and dedupes legacy phone', () => {
		const pocs = getAllEventPocs(sample);
		assert.equal(pocs.length, 3);
		assert.equal(pocs[0].role, 'Faculty');
		assert.equal(pocs[1].shortRole, 'POC 1');
		assert.equal(pocs[2].shortRole, 'POC 2');
	});

	it('prefers faculty as primary getEventPoc', () => {
		const poc = getEventPoc(sample);
		assert.equal(poc.name, 'Dr Rao');
		assert.equal(poc.phone, '+91 90000 11111');
	});
});

describe('event search matching', () => {
	const event = {
		title: 'MIME Night',
		description: 'Silent theatre showcase',
		venue: 'Block 4 Audi',
		facultyPocName: 'Dr Rao',
		studentPocName1: 'Anita'
	};

	it('matches title, description, venue, and POC names', () => {
		assert.equal(eventMatchesQuery(event, 'mime'), true);
		assert.equal(eventMatchesQuery(event, 'silent'), true);
		assert.equal(eventMatchesQuery(event, 'block 4'), true);
		assert.equal(eventMatchesQuery(event, 'anita'), true);
		assert.equal(eventMatchesQuery(event, 'xyz'), false);
	});
});
