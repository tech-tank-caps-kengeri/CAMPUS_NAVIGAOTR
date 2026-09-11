import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

// Pure copies of IST helpers (avoid importing server db/$env in unit tests)
const IST = 'Asia/Kolkata';

function getIstParts(date = new Date()) {
	const d = date instanceof Date ? date : new Date(date);
	const parts = new Intl.DateTimeFormat('en-GB', {
		timeZone: IST,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(d);
	const get = (type) => parts.find((p) => p.type === type)?.value;
	return {
		year: Number(get('year')),
		month: Number(get('month')),
		day: Number(get('day')),
		hour: Number(get('hour'))
	};
}

function startOfIstDay(date = new Date()) {
	const { year, month, day } = getIstParts(date);
	return new Date(Date.UTC(year, month - 1, day, 0, 0, 0) - (5 * 60 + 30) * 60 * 1000);
}

describe('IST analytics day boundary', () => {
	it('maps late evening UTC to next IST calendar day hour', () => {
		// 2026-09-11 20:00 UTC = 2026-09-12 01:30 IST
		const parts = getIstParts(new Date('2026-09-11T20:00:00.000Z'));
		assert.equal(parts.day, 12);
		assert.equal(parts.month, 9);
		assert.equal(parts.hour, 1);
	});

	it('startOfIstDay is 18:30 UTC previous calendar day for a noon IST moment', () => {
		// 2026-09-12 06:30 UTC = 12:00 IST
		const start = startOfIstDay(new Date('2026-09-12T06:30:00.000Z'));
		assert.equal(start.toISOString(), '2026-09-11T18:30:00.000Z');
	});
});
