import { json } from '@sveltejs/kit';
import { getAnalyticsSummary } from '$lib/server/analytics.js';
import { hasRole } from '$lib/server/auth.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.analytics.summary');

/** @type {import('./$types').RequestHandler} */
export async function GET({ cookies }) {
	try {
		const allowed = await hasRole(cookies, ['admin', 'superadmin']);
		if (!allowed) {
			return json({ error: 'Forbidden' }, { status: 403 });
		}

		const summary = await getAnalyticsSummary();
		return json(summary, {
			headers: {
				'Cache-Control': 'private, max-age=30'
			}
		});
	} catch (err) {
		log.error('Analytics summary failed', { err });
		// Never blank the admin UI — return empty metrics on infra failure
		return json(
			{
				totalDevices: 0,
				dau: 0,
				mau: 0,
				peakHours: Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 })),
				avgSessionMinutes: 0,
				avgDailyMinutesPerDevice: 0,
				recentFeedback: [],
				routeTripsTotal: 0,
				routeTripsCompleted: 0,
				routeCompletionRate: 0,
				avgRouteMeters: 0,
				topDestinations: [],
				routeAltUsage: [],
				routeSources: [],
				recentRouteTrips: [],
				warning: 'Analytics temporarily unavailable'
			},
			{ status: 200 }
		);
	}
}
