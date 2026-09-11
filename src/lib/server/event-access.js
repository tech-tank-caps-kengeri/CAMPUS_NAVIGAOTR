import crypto from 'crypto';
import {
	getAdminsCollection,
	getEventById,
	hashPassword,
	invalidateUserCacheByUsername
} from './db.js';
import { sendEventAccessEmail } from './mail.js';
import { normalizePermissions } from './permissions.js';
import { createLogger } from './logger.js';

const log = createLogger('event-access');

/** Today as YYYY-MM-DD in Asia/Kolkata */
export function todayIstDate() {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: 'Asia/Kolkata',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(new Date());
}

/** @param {string|undefined|null} dateStr */
export function isAccessUntilValid(dateStr) {
	if (!dateStr || typeof dateStr !== 'string') return false;
	return dateStr.slice(0, 10) >= todayIstDate();
}

/**
 * Event contacts keep access through the latest assigned event date (inclusive).
 * @param {string[]} eventIds
 * @param {string|undefined} fallbackDate
 */
export async function computeAccessUntil(eventIds, fallbackDate) {
	const dates = [];
	if (fallbackDate) dates.push(String(fallbackDate).slice(0, 10));
	for (const id of eventIds || []) {
		const ev = await getEventById(id);
		if (ev?.date) dates.push(String(ev.date).slice(0, 10));
	}
	if (!dates.length) return todayIstDate();
	return dates.sort().at(-1);
}

function generateTempPassword() {
	return crypto.randomBytes(5).toString('hex'); // 10 chars
}

function normalizeEmail(email) {
	return String(email || '')
		.trim()
		.toLowerCase();
}

function isValidEmail(email) {
	return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Collect POC emails + display names from event payload.
 * @param {Record<string, unknown>} event
 */
export function collectEventContactEmails(event) {
	/** @type {{ email: string, name: string, role: string }[]} */
	const list = [];
	const push = (email, name, role) => {
		const e = normalizeEmail(email);
		if (!e || !isValidEmail(e)) return;
		if (list.some((x) => x.email === e)) return;
		list.push({ email: e, name: String(name || '').trim(), role });
	};
	push(event.facultyPocEmail, event.facultyPocName, 'faculty');
	push(event.studentPocEmail1, event.studentPocName1, 'student_poc_1');
	push(event.studentPocEmail2, event.studentPocName2, 'student_poc_2');
	return list;
}

/**
 * Upsert event_contact accounts, extend accessUntil, optionally email credentials.
 * @param {object} event - saved event with id
 * @param {{ sendEmail?: boolean, origin?: string }} options
 */
export async function grantEventContactAccess(event, options = {}) {
	const contacts = collectEventContactEmails(event);
	if (!contacts.length) {
		return { invited: 0, emailed: 0, errors: [] };
	}

	const collection = await getAdminsCollection();
	if (!collection) throw new Error('Database unavailable');

	const loginUrl = `${(options.origin || '').replace(/\/$/, '')}/admin` || '/admin';
	const errors = [];
	let invited = 0;
	let emailed = 0;

	for (const contact of contacts) {
		try {
			const existing = await collection.findOne({ username: contact.email });
			const tempPassword = generateTempPassword();
			const now = new Date().toISOString();

			let eventIds = [event.id];
			if (existing?.permissions?.eventIds) {
				eventIds = [...new Set([...existing.permissions.eventIds, event.id])];
			}

			const accessUntil = await computeAccessUntil(eventIds, event.date);
			const permissions = normalizePermissions({
				manageRoutes: false,
				eventIds,
				accessUntil
			});

			if (existing) {
				// Do not downgrade non-contact staff accounts
				if (existing.role && existing.role !== 'event_contact') {
					errors.push(`${contact.email}: already a staff account (${existing.role})`);
					continue;
				}
				await collection.updateOne(
					{ username: contact.email },
					{
						$set: {
							role: 'event_contact',
							isActive: true,
							permissions,
							password: hashPassword(tempPassword),
							displayName: contact.name || existing.displayName || '',
							updatedAt: now
						}
					}
				);
			} else {
				await collection.insertOne({
					username: contact.email,
					password: hashPassword(tempPassword),
					role: 'event_contact',
					isActive: true,
					permissions,
					displayName: contact.name || '',
					createdAt: now,
					updatedAt: now
				});
			}

			await invalidateUserCacheByUsername(contact.email);
			invited += 1;

			if (options.sendEmail) {
				await sendEventAccessEmail({
					to: contact.email,
					contactName: contact.name,
					eventTitle: event.title || 'Campus event',
					eventDate: event.date || '',
					username: contact.email,
					password: tempPassword,
					loginUrl,
					accessUntil
				});
				emailed += 1;
			}
		} catch (err) {
			log.error('Failed to grant event contact access', { email: contact.email, err });
			errors.push(`${contact.email}: ${err?.message || 'failed'}`);
		}
	}

	return { invited, emailed, errors };
}

/**
 * @param {{ role?: string, permissions?: { accessUntil?: string, eventIds?: string[] }, isActive?: boolean } | null} user
 */
export async function eventContactStillHasAccess(user) {
	if (!user || user.role !== 'event_contact') return true;
	if (user.isActive === false) return false;

	let until = user.permissions?.accessUntil;
	if (!until && user.permissions?.eventIds?.length) {
		until = await computeAccessUntil(user.permissions.eventIds);
	}
	return isAccessUntilValid(until);
}

/** Refresh accessUntil from current events (call after event date changes). */
export async function refreshContactAccessUntil(username) {
	const collection = await getAdminsCollection();
	if (!collection) return;
	const user = await collection.findOne({ username });
	if (!user || user.role !== 'event_contact') return;
	const eventIds = user.permissions?.eventIds || [];
	const accessUntil = await computeAccessUntil(eventIds);
	await collection.updateOne(
		{ username },
		{
			$set: {
				'permissions.accessUntil': accessUntil,
				updatedAt: new Date().toISOString()
			}
		}
	);
	await invalidateUserCacheByUsername(username);
}

/** After event update, refresh all contacts linked to that event. */
export async function refreshContactsForEvent(eventId) {
	const collection = await getAdminsCollection();
	if (!collection) return;
	const contacts = await collection
		.find({ role: 'event_contact', 'permissions.eventIds': eventId })
		.toArray();
	for (const c of contacts) {
		await refreshContactAccessUntil(c.username);
	}
}
