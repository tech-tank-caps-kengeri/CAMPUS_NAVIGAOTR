const DEVICE_KEY = 'cn_device_id';
const SESSION_KEY = 'cn_session_id';
const FEEDBACK_ASKED_KEY = 'cn_feedback_asked';
const HEARTBEAT_MS = 30_000;
const FEEDBACK_AFTER_HEARTBEATS = 4; // ~2 min of heartbeats
const FEEDBACK_CHANCE = 0.08;

function uuid() {
	if (typeof crypto !== 'undefined' && crypto.randomUUID) {
		return crypto.randomUUID().replace(/-/g, '');
	}
	return `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export function getOrCreateDeviceId() {
	if (typeof localStorage === 'undefined') return '';
	let id = localStorage.getItem(DEVICE_KEY);
	if (!id || id.length < 8) {
		id = uuid();
		localStorage.setItem(DEVICE_KEY, id);
	}
	return id;
}

export function getOrCreateSessionId() {
	if (typeof sessionStorage === 'undefined') return '';
	let id = sessionStorage.getItem(SESSION_KEY);
	if (!id || id.length < 8) {
		id = uuid();
		sessionStorage.setItem(SESSION_KEY, id);
	}
	return id;
}

export function hasAskedFeedback() {
	if (typeof localStorage === 'undefined') return true;
	return localStorage.getItem(FEEDBACK_ASKED_KEY) === '1';
}

export function markFeedbackAsked() {
	if (typeof localStorage === 'undefined') return;
	localStorage.setItem(FEEDBACK_ASKED_KEY, '1');
}

async function postHeartbeat(payload, useBeacon = false) {
	const body = JSON.stringify(payload);
	if (useBeacon && typeof navigator !== 'undefined' && navigator.sendBeacon) {
		const blob = new Blob([body], { type: 'application/json' });
		navigator.sendBeacon('/api/analytics/heartbeat', blob);
		return;
	}
	try {
		await fetch('/api/analytics/heartbeat', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body,
			keepalive: true
		});
	} catch {
		/* non-fatal */
	}
}

/**
 * Start anonymous device/session heartbeats on the public map.
 * @param {{ onMaybeAskFeedback?: () => void }} [opts]
 * @returns {() => void} cleanup
 */
export function startAnalyticsTracking(opts = {}) {
	if (typeof window === 'undefined') return () => {};

	const deviceId = getOrCreateDeviceId();
	const sessionId = getOrCreateSessionId();
	if (!deviceId || !sessionId) return () => {};

	let heartbeatCount = 0;
	let timer = null;
	let stopped = false;

	const send = (ending = false, beacon = false) => {
		if (stopped && !ending) return;
		postHeartbeat(
			{ deviceId, sessionId, ts: Date.now(), ending },
			beacon
		);
		if (!ending) {
			heartbeatCount += 1;
			if (
				!hasAskedFeedback() &&
				heartbeatCount >= FEEDBACK_AFTER_HEARTBEATS &&
				Math.random() < FEEDBACK_CHANCE &&
				typeof opts.onMaybeAskFeedback === 'function'
			) {
				markFeedbackAsked();
				opts.onMaybeAskFeedback();
			}
		}
	};

	const startTimer = () => {
		if (timer || stopped) return;
		timer = setInterval(() => {
			if (document.visibilityState === 'visible') send(false);
		}, HEARTBEAT_MS);
	};

	const stopTimer = () => {
		if (timer) {
			clearInterval(timer);
			timer = null;
		}
	};

	send(false);
	startTimer();

	const onVisibility = () => {
		if (document.visibilityState === 'visible') {
			send(false);
			startTimer();
		} else {
			stopTimer();
		}
	};

	const onPageHide = () => {
		send(true, true);
	};

	document.addEventListener('visibilitychange', onVisibility);
	window.addEventListener('pagehide', onPageHide);

	return () => {
		stopped = true;
		stopTimer();
		document.removeEventListener('visibilitychange', onVisibility);
		window.removeEventListener('pagehide', onPageHide);
		send(true, true);
	};
}

export async function submitAnalyticsFeedback({ rating, comment }) {
	const deviceId = getOrCreateDeviceId();
	const res = await fetch('/api/analytics/feedback', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ deviceId, rating, comment })
	});
	if (!res.ok) throw new Error('Feedback failed');
	return res.json();
}

/**
 * Record navigation trip events for route-optimization analytics.
 * @param {{
 *   tripId: string,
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
 * }} payload
 */
export async function trackRouteTrip(payload) {
	if (typeof window === 'undefined') return;
	const deviceId = getOrCreateDeviceId();
	const sessionId = getOrCreateSessionId();
	if (!deviceId || !payload?.tripId) return;

	const body = JSON.stringify({
		...payload,
		deviceId,
		sessionId
	});

	try {
		if (payload.event === 'cancel' && typeof navigator !== 'undefined' && navigator.sendBeacon) {
			navigator.sendBeacon('/api/analytics/routes', new Blob([body], { type: 'application/json' }));
			return;
		}
		await fetch('/api/analytics/routes', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body,
			keepalive: true
		});
	} catch {
		/* non-fatal */
	}
}

export function createRouteTripId() {
	return `rt_${uuid()}`;
}
