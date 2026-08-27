import { getRedisClient } from '$lib/server/db.js';
import { env } from '$env/dynamic/private';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.ola-proxy');

const OLA_MAPS_API_KEY = env.VITE_OLA_MAPS_API_KEY;

/** @type {import('./$types').RequestHandler} */
export async function GET({ url }) {
	const targetUrlStr = url.searchParams.get('url');
	if (!targetUrlStr) {
		return new Response('Missing url parameter', { status: 400 });
	}

	try {
		const targetUrl = new URL(decodeURIComponent(targetUrlStr));
		targetUrl.searchParams.set('api_key', OLA_MAPS_API_KEY);

		const cacheKey = `ola_cache:${targetUrl.toString()}`;
		let redis = null;
		
		try {
			redis = await getRedisClient();
		} catch (e) {
			log.warn('Redis unavailable in ola-proxy GET', { err: e });
		}

		if (redis) {
			const cached = await redis.get(cacheKey);
			if (cached) {
				const cachedData = JSON.parse(cached);
				const buffer = Buffer.from(cachedData.data, 'base64');
				return new Response(buffer, {
					headers: {
						'Content-Type': cachedData.contentType || 'application/octet-stream',
						'Cache-Control': 'public, max-age=86400',
						'X-Cache': 'HIT'
					}
				});
			}
		}

		const res = await fetch(targetUrl.toString());
		if (!res.ok) {
			return new Response(await res.text(), { status: res.status });
		}

		const contentType = res.headers.get('Content-Type') || 'application/octet-stream';
		const arrayBuffer = await res.arrayBuffer();
		const buffer = Buffer.from(arrayBuffer);

		if (redis) {
			const cacheData = {
				contentType,
				data: buffer.toString('base64')
			};
			await redis.set(cacheKey, JSON.stringify(cacheData), { EX: 86400 });
		}

		return new Response(buffer, {
			headers: {
				'Content-Type': contentType,
				'Cache-Control': 'public, max-age=86400',
				'X-Cache': 'MISS'
			}
		});
	} catch (err) {
		log.error('Ola proxy GET failed', { err });
		return new Response('Proxy request failed', { status: 500 });
	}
}

/** @type {import('./$types').RequestHandler} */
export async function POST({ url, request }) {
	const targetUrlStr = url.searchParams.get('url');
	if (!targetUrlStr) {
		return new Response('Missing url parameter', { status: 400 });
	}

	try {
		const targetUrl = new URL(decodeURIComponent(targetUrlStr));
		targetUrl.searchParams.set('api_key', OLA_MAPS_API_KEY);

		const bodyText = await request.text();
		const cacheKey = `ola_cache_post:${targetUrl.toString()}:${bodyText}`;
		
		let redis = null;
		try {
			redis = await getRedisClient();
		} catch (e) {
			log.warn('Redis unavailable in ola-proxy POST', { err: e });
		}

		if (redis) {
			const cached = await redis.get(cacheKey);
			if (cached) {
				const cachedData = JSON.parse(cached);
				return new Response(cachedData.data, {
					headers: {
						'Content-Type': 'application/json',
						'X-Cache': 'HIT'
					}
				});
			}
		}

		const res = await fetch(targetUrl.toString(), {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json'
			},
			body: bodyText
		});

		if (!res.ok) {
			return new Response(await res.text(), { status: res.status });
		}

		const resText = await res.text();
		if (redis) {
			await redis.set(cacheKey, JSON.stringify({ data: resText }), { EX: 3600 });
		}

		return new Response(resText, {
			headers: {
				'Content-Type': 'application/json',
				'X-Cache': 'MISS'
			}
		});
	} catch (err) {
		log.error('Ola proxy POST failed', { err });
		return new Response('Proxy POST request failed', { status: 500 });
	}
}
