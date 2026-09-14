/** Shared event date / venue helpers for sidebar, popups, and tests. */

export const NEAR_FUTURE_DAYS = 45;

export function getTodayIso() {
	return new Date().toISOString().split('T')[0];
}

export function addDaysIso(isoDate, days) {
	const [y, m, d] = isoDate.split('-').map(Number);
	const dt = new Date(Date.UTC(y, m - 1, d));
	dt.setUTCDate(dt.getUTCDate() + days);
	return dt.toISOString().split('T')[0];
}

export function isNearFutureEvent(event, today = getTodayIso(), horizonDays = NEAR_FUTURE_DAYS) {
	const date = event?.date;
	if (!date) return false;
	const end = addDaysIso(today, horizonDays);
	return date >= today && date <= end;
}

export function isPastEvent(event, today = getTodayIso()) {
	const date = event?.date;
	if (!date) return true;
	return date < today;
}

export function normalizeText(value) {
	return (value || '')
		.toString()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

export function matchesBlock(event, blockName) {
	const venue = normalizeText(event?.venue || event?.location?.name);
	const title = normalizeText(event?.title);
	const block = normalizeText(blockName);
	return venue.includes(block) || block.includes(venue) || title.includes(block);
}

/** Resolve [lng, lat] and display name from API / JSON event records. */
export function getEventCoords(event) {
	if (Array.isArray(event?.location?.coordinates) && event.location.coordinates.length >= 2) {
		return [Number(event.location.coordinates[0]), Number(event.location.coordinates[1])];
	}
	if (
		event?.location?.coordinates &&
		typeof event.location.coordinates === 'object' &&
		!Array.isArray(event.location.coordinates)
	) {
		const c = event.location.coordinates;
		const lng = c.lng ?? c.lon ?? c.longitude;
		const lat = c.lat ?? c.latitude;
		if (lng != null && lat != null) return [Number(lng), Number(lat)];
	}
	if (event?.longitude != null && event?.latitude != null) {
		return [Number(event.longitude), Number(event.latitude)];
	}
	if (event?.lng != null && event?.lat != null) {
		return [Number(event.lng), Number(event.lat)];
	}
	if (Array.isArray(event?.coordinates) && event.coordinates.length >= 2) {
		return [Number(event.coordinates[0]), Number(event.coordinates[1])];
	}
	return null;
}

export function getEventVenueName(event) {
	return event?.location?.name || event?.venue || event?.title || 'Event';
}

function normalizePhoneKey(phone) {
	return String(phone || '').replace(/[^\d+]/g, '');
}

/** @returns {{ name: string, phone: string }} */
export function getEventPoc(event) {
	const all = getAllEventPocs(event);
	if (all.length > 0) {
		return { name: all[0].name, phone: all[0].phone };
	}
	return { name: '', phone: '' };
}

/**
 * @returns {Array<{role: string, shortRole: string, name: string, phone: string}>}
 * Faculty → Student 1 → Student 2 → legacy POC; phones deduped.
 */
export function getAllEventPocs(event) {
	const candidates = [
		{
			role: 'Faculty',
			shortRole: 'Faculty',
			name: event?.facultyPocName,
			phone: event?.facultyPocPhone
		},
		{
			role: 'Student POC 1',
			shortRole: 'POC 1',
			name: event?.studentPocName1,
			phone: event?.studentPocPhone1
		},
		{
			role: 'Student POC 2',
			shortRole: 'POC 2',
			name: event?.studentPocName2,
			phone: event?.studentPocPhone2
		},
		{
			role: 'Contact',
			shortRole: 'Contact',
			name: event?.pocName || event?.poc?.name,
			phone: event?.pocPhone || event?.poc?.phone
		}
	];

	const seen = new Set();
	const result = [];
	for (const c of candidates) {
		const phone = String(c.phone || '').trim();
		if (!phone) continue;
		const key = normalizePhoneKey(phone);
		if (!key || seen.has(key)) continue;
		seen.add(key);
		result.push({
			role: c.role,
			shortRole: c.shortRole,
			name: String(c.name || '').trim(),
			phone
		});
	}
	return result;
}

export function hasEventPoc(event) {
	return getAllEventPocs(event).length > 0;
}

export function getEventTelUri(phoneOrEvent) {
	const phone =
		typeof phoneOrEvent === 'string'
			? phoneOrEvent
			: getEventPoc(phoneOrEvent).phone;
	if (!phone) return '';
	const normalized = phone.replace(/[^\d+]/g, '');
	return normalized ? `tel:${normalized}` : '';
}

/** Match event against a free-text query (title, description, venue, domain, POC names). */
export function eventMatchesQuery(event, query) {
	const q = normalizeText(query);
	if (!q) return true;

	const haystack = [
		event?.title,
		event?.description,
		event?.domain,
		event?.venue,
		event?.location?.name,
		event?.facultyPocName,
		event?.studentPocName1,
		event?.studentPocName2,
		event?.pocName,
		event?.poc?.name
	]
		.map(normalizeText)
		.filter(Boolean)
		.join(' ');

	return haystack.includes(q) || q.split(' ').every((token) => token && haystack.includes(token));
}
