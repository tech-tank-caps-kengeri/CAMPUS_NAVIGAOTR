import crypto from 'crypto';
import { getMongoDb } from './db.js';
import { createLogger } from './logger.js';

const log = createLogger('analytics');

const DEVICE_ID_RE = /^[a-zA-Z0-9_-]{8,128}$/;
const SESSION_ID_RE = /^[a-zA-Z0-9_-]{8,128}$/;
const HEARTBEAT_INTERVAL_MS = 30_000;
const IST = 'Asia/Kolkata';

async function getDevicesCollection() {
	const db = await getMongoDb();
	return db ? db.collection('analytics_devices') : null;
}

async function getSessionsCollection() {
	const db = await getMongoDb();
	return db ? db.collection('analytics_sessions') : null;
}

async function getFeedbackCollection() {
	const db = await getMongoDb();
	return db ? db.collection('analytics_feedback') : null;
}

async function getRouteTripsCollection() {
	const db = await getMongoDb();
	return db ? db.collection('analytics_route_trips') : null;
}

let indexesEnsured = false;

async function ensureIndexes() {
	if (indexesEnsured) return;
	try {
		const [devices, sessions, feedback, routeTrips] = await Promise.all([
			getDevicesCollection(),
			getSessionsCollection(),
			getFeedbackCollection(),
			getRouteTripsCollection()
		]);
		if (devices) {
			await devices.createIndex({ deviceId: 1 }, { unique: true });
			await devices.createIndex({ lastSeenAt: 1 });
		}
		if (sessions) {
			await sessions.createIndex({ sessionId: 1 }, { unique: true });
			await sessions.createIndex({ deviceId: 1, startedAt: -1 });
			await sessions.createIndex({ startedAt: 1 });
			await sessions.createIndex({ lastHeartbeatAt: 1 });
		}
		if (feedback) {
			await feedback.createIndex({ createdAt: -1 });
			await feedback.createIndex({ deviceId: 1 });
		}
		if (routeTrips) {
			await routeTrips.createIndex({ tripId: 1 }, { unique: true });
			await routeTrips.createIndex({ createdAt: -1 });
			await routeTrips.createIndex({ destinationName: 1, createdAt: -1 });
			await routeTrips.createIndex({ deviceId: 1, createdAt: -1 });
			await routeTrips.createIndex({ status: 1, createdAt: -1 });
		}
		indexesEnsured = true;
	} catch (err) {
		log.warn('Analytics index ensure failed', { err });
	}
}

/** @param {Date|string|number} date */
export function getIstParts(date = new Date()) {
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

/** Start of IST calendar day as UTC Date */
export function startOfIstDay(date = new Date()) {
	const { year, month, day } = getIstParts(date);
	// IST is UTC+5:30 → midnight IST = previous day 18:30 UTC
	return new Date(Date.UTC(year, month - 1, day, 0, 0, 0) - (5 * 60 + 30) * 60 * 1000);
}

export function validateDeviceId(deviceId) {
	return typeof deviceId === 'string' && DEVICE_ID_RE.test(deviceId);
}

export function validateSessionId(sessionId) {
	return typeof sessionId === 'string' && SESSION_ID_RE.test(sessionId);
}

/**
 * Record a heartbeat for a device/session.
 * @param {{ deviceId: string, sessionId: string, ts?: number, ending?: boolean }} input
 */
export async function recordHeartbeat(input) {
	try {
		await ensureIndexes();
		const devices = await getDevicesCollection();
		const sessions = await getSessionsCollection();
		if (!devices || !sessions) {
			log.error('Cannot record heartbeat: MongoDB unavailable');
			return false;
		}

		const now = input.ts ? new Date(input.ts) : new Date();
		if (Number.isNaN(now.getTime())) return false;

		const { deviceId, sessionId } = input;
		const hour = getIstParts(now).hour;
		const hourKey = `hourBuckets.${hour}`;
		const nowIso = now.toISOString();

		const existingSession = await sessions.findOne({ sessionId });
		let deltaMs = HEARTBEAT_INTERVAL_MS;
		if (existingSession?.lastHeartbeatAt) {
			const gap = now.getTime() - new Date(existingSession.lastHeartbeatAt).getTime();
			if (gap > 0 && gap < HEARTBEAT_INTERVAL_MS * 3) {
				deltaMs = gap;
			} else if (gap <= 0) {
				deltaMs = 0;
			}
		} else {
			deltaMs = Math.min(HEARTBEAT_INTERVAL_MS, 5_000);
		}

		const isNewSession = !existingSession;

		await sessions.updateOne(
			{ sessionId },
			{
				$set: {
					deviceId,
					lastHeartbeatAt: nowIso,
					...(input.ending ? { endedAt: nowIso } : {})
				},
				$setOnInsert: {
					sessionId,
					startedAt: nowIso
				},
				$inc: {
					activeMs: deltaMs,
					[hourKey]: 1
				}
			},
			{ upsert: true }
		);

		if (isNewSession) {
			await devices.updateOne(
				{ deviceId },
				{
					$set: { lastSeenAt: nowIso },
					$setOnInsert: {
						deviceId,
						firstSeenAt: nowIso
					},
					$inc: {
						totalActiveMs: deltaMs,
						sessionCount: 1
					}
				},
				{ upsert: true }
			);
		} else {
			await devices.updateOne(
				{ deviceId },
				{
					$set: { lastSeenAt: nowIso },
					$setOnInsert: {
						deviceId,
						firstSeenAt: nowIso,
						sessionCount: 0
					},
					$inc: {
						totalActiveMs: deltaMs
					}
				},
				{ upsert: true }
			);
		}

		return true;
	} catch (err) {
		log.error('recordHeartbeat failed', { err });
		return false;
	}
}

/**
 * @param {{ deviceId: string, rating: number, comment?: string }} input
 */
export async function submitFeedback(input) {
	await ensureIndexes();
	const feedback = await getFeedbackCollection();
	if (!feedback) {
		log.error('Cannot submit feedback: MongoDB unavailable');
		return null;
	}

	const rating = Number(input.rating);
	if (!Number.isInteger(rating) || rating < 1 || rating > 5) return null;

	const doc = {
		id: `fb_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
		deviceId: input.deviceId,
		rating,
		comment: typeof input.comment === 'string' ? input.comment.trim().slice(0, 500) : '',
		createdAt: new Date().toISOString(),
		promptedAt: new Date().toISOString()
	};

	await feedback.insertOne(doc);
	const { _id, ...rest } = doc;
	return rest;
}

export async function listFeedback(limit = 50) {
	await ensureIndexes();
	const feedback = await getFeedbackCollection();
	if (!feedback) return [];
	const docs = await feedback.find({}).sort({ createdAt: -1 }).limit(limit).toArray();
	return docs.map(({ _id, deviceId, ...rest }) => rest);
}

export async function getAnalyticsSummary() {
	try {
		await ensureIndexes();
		const devices = await getDevicesCollection();
		const sessions = await getSessionsCollection();
		const feedback = await getFeedbackCollection();

		if (!devices || !sessions) {
			return {
				totalDevices: 0,
				dau: 0,
				mau: 0,
				peakHours: Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 })),
				avgSessionMinutes: 0,
				avgDailyMinutesPerDevice: 0,
				recentFeedback: []
			};
		}

		const now = new Date();
		const todayStart = startOfIstDay(now);
		const mauStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
		const peakStart = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

		const [totalDevices, dau, mau, recentSessions, peakSessions, recentFeedback] =
			await Promise.all([
				devices.countDocuments({}),
				devices.countDocuments({ lastSeenAt: { $gte: todayStart.toISOString() } }),
				devices.countDocuments({ lastSeenAt: { $gte: mauStart.toISOString() } }),
				sessions
					.find({ startedAt: { $gte: peakStart.toISOString() }, activeMs: { $gt: 0 } })
					.project({ activeMs: 1 })
					.toArray(),
				sessions
					.find({ startedAt: { $gte: peakStart.toISOString() } })
					.project({ hourBuckets: 1 })
					.toArray(),
				feedback
					? feedback.find({}).sort({ createdAt: -1 }).limit(20).toArray()
					: Promise.resolve([])
			]);

		const hourTotals = Array.from({ length: 24 }, () => 0);
		for (const s of peakSessions) {
			const buckets = s.hourBuckets || {};
			for (let h = 0; h < 24; h++) {
				hourTotals[h] += Number(buckets[String(h)] || buckets[h] || 0);
			}
		}

		const peakHours = hourTotals
			.map((count, hour) => ({ hour, count }))
			.sort((a, b) => b.count - a.count || a.hour - b.hour);

		const totalActiveMs = recentSessions.reduce((sum, s) => sum + (Number(s.activeMs) || 0), 0);
		const avgSessionMinutes =
			recentSessions.length > 0 ? totalActiveMs / recentSessions.length / 60_000 : 0;

		const activeDevices14 = await devices.countDocuments({
			lastSeenAt: { $gte: peakStart.toISOString() }
		});
		const avgDailyMinutesPerDevice =
			activeDevices14 > 0 ? totalActiveMs / activeDevices14 / 14 / 60_000 : 0;

		return {
			totalDevices: Number(totalDevices) || 0,
			dau: Number(dau) || 0,
			mau: Number(mau) || 0,
			peakHours,
			avgSessionMinutes: Math.round(avgSessionMinutes * 10) / 10,
			avgDailyMinutesPerDevice: Math.round(avgDailyMinutesPerDevice * 10) / 10,
			recentFeedback: (recentFeedback || []).map((doc) => ({
				id: doc.id,
				rating: doc.rating,
				comment: doc.comment || '',
				createdAt: doc.createdAt,
				promptedAt: doc.promptedAt
			})),
			...(await getRouteTripAnalytics())
		};
	} catch (err) {
		log.error('getAnalyticsSummary failed', { err });
		return {
			totalDevices: 0,
			dau: 0,
			mau: 0,
			peakHours: Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 })),
			avgSessionMinutes: 0,
			avgDailyMinutesPerDevice: 0,
			recentFeedback: [],
			...emptyRouteTripAnalytics()
		};
	}
}

function emptyRouteTripAnalytics() {
	return {
		routeTripsTotal: 0,
		routeTripsCompleted: 0,
		routeCompletionRate: 0,
		avgRouteMeters: 0,
		topDestinations: [],
		routeAltUsage: [],
		routeSources: [],
		recentRouteTrips: []
	};
}

function roundCoord(n) {
	return Math.round(Number(n) * 10000) / 10000;
}

function sanitizeDestinationName(name) {
	return String(name || 'Destination')
		.trim()
		.slice(0, 120);
}

/**
 * Upsert a navigation trip for route-optimization analytics.
 * Does not store full polylines — only destination, rounded endpoints, alt choice, length, status.
 * @param {{
 *   tripId: string,
 *   deviceId: string,
 *   sessionId?: string,
 *   event: 'start'|'select'|'complete'|'cancel',
 *   destinationName?: string,
 *   start?: number[],
 *   end?: number[],
 *   routeSource?: string,
 *   altCount?: number,
 *   selectedAltIndex?: number,
 *   routeLabel?: string,
 *   meters?: number,
 *   etaMinutes?: number,
 *   classesUsed?: string[]
 * }} input
 */
export async function recordRouteTrip(input) {
	try {
		await ensureIndexes();
		const trips = await getRouteTripsCollection();
		if (!trips) return null;

		const tripId = String(input.tripId || '').trim();
		if (!tripId || tripId.length < 8 || tripId.length > 128) return null;
		if (!validateDeviceId(input.deviceId)) return null;

		const event = input.event;
		if (!['start', 'select', 'complete', 'cancel'].includes(event)) return null;

		const nowIso = new Date().toISOString();
		const existing = await trips.findOne({ tripId });

		if (event === 'start' || !existing) {
			const doc = {
				tripId,
				deviceId: input.deviceId,
				sessionId: validateSessionId(input.sessionId) ? input.sessionId : '',
				destinationName: sanitizeDestinationName(input.destinationName),
				startApprox:
					Array.isArray(input.start) && input.start.length >= 2
						? [roundCoord(input.start[0]), roundCoord(input.start[1])]
						: null,
				endApprox:
					Array.isArray(input.end) && input.end.length >= 2
						? [roundCoord(input.end[0]), roundCoord(input.end[1])]
						: null,
				routeSource: String(input.routeSource || 'outdoor').slice(0, 32),
				altCount: Number(input.altCount) || 1,
				selectedAltIndex: Number(input.selectedAltIndex) || 0,
				routeLabel: String(input.routeLabel || '').slice(0, 80),
				meters: Math.max(0, Math.round(Number(input.meters) || 0)),
				etaMinutes: Math.max(0, Math.round(Number(input.etaMinutes) || 0)),
				classesUsed: Array.isArray(input.classesUsed)
					? input.classesUsed.filter((c) => typeof c === 'string').slice(0, 8)
					: [],
				status: 'started',
				createdAt: nowIso,
				updatedAt: nowIso
			};
			await trips.updateOne({ tripId }, { $set: doc }, { upsert: true });
			const { _id, ...rest } = doc;
			return rest;
		}

		/** @type {Record<string, unknown>} */
		const patch = { updatedAt: nowIso };
		if (input.selectedAltIndex != null) patch.selectedAltIndex = Number(input.selectedAltIndex) || 0;
		if (input.routeLabel) patch.routeLabel = String(input.routeLabel).slice(0, 80);
		if (input.meters != null) patch.meters = Math.max(0, Math.round(Number(input.meters) || 0));
		if (input.etaMinutes != null) {
			patch.etaMinutes = Math.max(0, Math.round(Number(input.etaMinutes) || 0));
		}
		if (input.routeSource) patch.routeSource = String(input.routeSource).slice(0, 32);
		if (Array.isArray(input.classesUsed)) {
			patch.classesUsed = input.classesUsed.filter((c) => typeof c === 'string').slice(0, 8);
		}
		if (event === 'complete' && existing.status !== 'completed') {
			patch.status = 'completed';
			patch.completedAt = nowIso;
		} else if (event === 'cancel' && existing.status === 'started') {
			patch.status = 'cancelled';
			patch.cancelledAt = nowIso;
		} else if (event === 'select' && existing.status === 'started') {
			patch.status = 'started';
		}

		await trips.updateOne({ tripId }, { $set: patch });
		return { tripId, ...patch };
	} catch (err) {
		log.error('recordRouteTrip failed', { err });
		return null;
	}
}

async function getRouteTripAnalytics() {
	try {
		const trips = await getRouteTripsCollection();
		if (!trips) return emptyRouteTripAnalytics();

		const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
		const recent = await trips
			.find({ createdAt: { $gte: since } })
			.project({
				tripId: 1,
				destinationName: 1,
				routeSource: 1,
				selectedAltIndex: 1,
				routeLabel: 1,
				meters: 1,
				status: 1,
				createdAt: 1,
				altCount: 1
			})
			.sort({ createdAt: -1 })
			.limit(500)
			.toArray();

		const total = recent.length;
		const completed = recent.filter((t) => t.status === 'completed').length;
		const metersSum = recent.reduce((s, t) => s + (Number(t.meters) || 0), 0);

		/** @type {Record<string, number>} */
		const destCounts = {};
		/** @type {Record<string, number>} */
		const altCounts = {};
		/** @type {Record<string, number>} */
		const sourceCounts = {};

		for (const t of recent) {
			const dest = t.destinationName || 'Unknown';
			destCounts[dest] = (destCounts[dest] || 0) + 1;
			const altKey = `Route ${(Number(t.selectedAltIndex) || 0) + 1}`;
			altCounts[altKey] = (altCounts[altKey] || 0) + 1;
			const src = t.routeSource || 'outdoor';
			sourceCounts[src] = (sourceCounts[src] || 0) + 1;
		}

		const topDestinations = Object.entries(destCounts)
			.map(([name, count]) => ({ name, count }))
			.sort((a, b) => b.count - a.count)
			.slice(0, 10);

		const routeAltUsage = Object.entries(altCounts)
			.map(([label, count]) => ({ label, count }))
			.sort((a, b) => b.count - a.count);

		const routeSources = Object.entries(sourceCounts)
			.map(([source, count]) => ({ source, count }))
			.sort((a, b) => b.count - a.count);

		const recentRouteTrips = recent.slice(0, 15).map((t) => ({
			tripId: t.tripId,
			destinationName: t.destinationName,
			routeLabel: t.routeLabel || '',
			selectedAltIndex: t.selectedAltIndex || 0,
			meters: t.meters || 0,
			status: t.status,
			routeSource: t.routeSource,
			createdAt: t.createdAt
		}));

		return {
			routeTripsTotal: total,
			routeTripsCompleted: completed,
			routeCompletionRate: total ? Math.round((completed / total) * 1000) / 10 : 0,
			avgRouteMeters: total ? Math.round(metersSum / total) : 0,
			topDestinations,
			routeAltUsage,
			routeSources,
			recentRouteTrips
		};
	} catch (err) {
		log.warn('getRouteTripAnalytics failed', { err });
		return emptyRouteTripAnalytics();
	}
}
