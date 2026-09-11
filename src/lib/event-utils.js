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
	if (event?.longitude != null && event?.latitude != null) {
		return [Number(event.longitude), Number(event.latitude)];
	}
	return null;
}

export function getEventVenueName(event) {
	return event?.location?.name || event?.venue || event?.title || 'Event';
}

/** @returns {{ name: string, phone: string }} */
export function getEventPoc(event) {
	// Priority: faculty → student1 → student2 → legacy pocName/pocPhone
	const candidates = [
		{ name: event?.facultyPocName, phone: event?.facultyPocPhone },
		{ name: event?.studentPocName1, phone: event?.studentPocPhone1 },
		{ name: event?.studentPocName2, phone: event?.studentPocPhone2 },
		{ name: event?.pocName || event?.poc?.name, phone: event?.pocPhone || event?.poc?.phone }
	];
	for (const c of candidates) {
		const phone = String(c.phone || '').trim();
		if (phone) {
			return { name: String(c.name || '').trim(), phone };
		}
	}
	return { name: '', phone: '' };
}

/** @returns {Array<{name: string, phone: string}>} All POC contacts that have a phone */
export function getAllEventPocs(event) {
	const candidates = [
		{ name: event?.facultyPocName, phone: event?.facultyPocPhone },
		{ name: event?.studentPocName1, phone: event?.studentPocPhone1 },
		{ name: event?.studentPocName2, phone: event?.studentPocPhone2 },
		{ name: event?.pocName || event?.poc?.name, phone: event?.pocPhone || event?.poc?.phone }
	];
	return candidates
		.map((c) => ({ name: String(c.name || '').trim(), phone: String(c.phone || '').trim() }))
		.filter((c) => c.phone.length > 0);
}

export function hasEventPoc(event) {
	return getEventPoc(event).phone.length > 0;
}

export function getEventTelUri(event) {
	const { phone } = getEventPoc(event);
	if (!phone) return '';
	const normalized = phone.replace(/[^\d+]/g, '');
	return normalized ? `tel:${normalized}` : '';
}
