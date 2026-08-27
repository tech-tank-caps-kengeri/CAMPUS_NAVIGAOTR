import { json } from '@sveltejs/kit';
import {
	getRouteBlocks,
	getActiveRouteBlocks,
	createRouteBlock,
	validateRouteBlock
} from '$lib/server/route-blocks.js';
import { canManageRoutes, getAuthenticatedUser } from '$lib/server/auth.js';
import { userCanManageRoutes } from '$lib/server/permissions.js';
import { BLOCKABLE_ROADS, getBlockableEntrances, getBlockablePlaces } from '$lib/route-blocks-catalog.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.route-blocks');

/** Public: active blocks only (tiny payload for map). Admin: full list + catalog. */
/** @type {import('./$types').RequestHandler} */
export async function GET({ url, cookies }) {
	const user = await getAuthenticatedUser(cookies);
	const canManage = userCanManageRoutes(user);
	const includeCatalog = url.searchParams.get('catalog') === '1';

	if (canManage) {
		const blocks = await getRouteBlocks();
		const body = { blocks };
		if (includeCatalog) {
			body.roads = BLOCKABLE_ROADS;
			body.entrances = getBlockableEntrances();
			body.places = getBlockablePlaces();
		}
		return json(body, {
			headers: { 'Cache-Control': 'private, no-store' }
		});
	}

	const blocks = await getActiveRouteBlocks();
	return json(
		{ blocks },
		{
			headers: {
				'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=60'
			}
		}
	);
}

/** @type {import('./$types').RequestHandler} */
export async function POST({ request, cookies }) {
	if (!(await canManageRoutes(cookies))) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	try {
		const data = await request.json();
		const errors = validateRouteBlock(data);
		if (errors.length) {
			return json({ error: 'Validation failed', errors }, { status: 400 });
		}
		const block = await createRouteBlock(data);
		return json(block, { status: 201 });
	} catch (err) {
		log.error('Failed to create route block', { err });
		return json({ error: 'Failed to create block' }, { status: 500 });
	}
}
