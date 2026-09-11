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

let indexesEnsured = false;

async function ensureIndexes() {
	if (indexesEnsured) return;
	try {
		const [devices, sessions, feedback] = await Promise.all([
			getDevicesCollection(),
			getSessionsCollection(),
			getFeedbackCollection()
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
			}))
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
			recentFeedback: []
		};
	}
}
