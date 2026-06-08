const MAPBOX_CACHE = 'caps-mapbox-cache-v1';
const STATIC_CACHE = 'caps-static-cache-v2';
const MAX_MAPBOX_CACHE_ITEMS = 450;

const MAPBOX_HOSTS = new Set(['api.mapbox.com', 'a.tiles.mapbox.com', 'b.tiles.mapbox.com']);
const CACHEABLE_EXTENSIONS = [
	'.webp',
	'.png',
	'.jpg',
	'.jpeg',
	'.pbf',
	'.json',
	'.mvt',
	'.glyphs'
];

self.addEventListener('install', (event) => {
	event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		Promise.all([
			self.clients.claim(),
			caches.keys().then((keys) =>
				Promise.all(
					keys
						.filter((key) => ![MAPBOX_CACHE, STATIC_CACHE].includes(key))
						.map((key) => caches.delete(key))
				)
			)
		])
	);
});

self.addEventListener('fetch', (event) => {
	if (event.request.method !== 'GET') return;

	const url = new URL(event.request.url);

	if (url.origin === self.location.origin && url.pathname === '/map_main.geojson') {
		event.respondWith(networkFirst(event.request, STATIC_CACHE, event.request));
		return;
	}

	if (!isCacheableMapboxRequest(url)) return;

	event.respondWith(cacheFirst(event.request, MAPBOX_CACHE, normalizedMapboxRequest(url)));
});

function isCacheableMapboxRequest(url) {
	if (!MAPBOX_HOSTS.has(url.hostname)) return false;
	return CACHEABLE_EXTENSIONS.some((extension) => url.pathname.includes(extension));
}

function normalizedMapboxRequest(url) {
	const normalized = new URL(url.href);
	normalized.searchParams.delete('access_token');
	normalized.searchParams.delete('sku');
	normalized.searchParams.sort();
	return new Request(normalized.href, { method: 'GET' });
}

async function cacheFirst(networkRequest, cacheName, cacheRequest) {
	const cache = await caches.open(cacheName);
	const cached = await cache.match(cacheRequest);
	if (cached) return cached;

	const response = await fetch(networkRequest);
	if (response && response.ok) {
		await cache.put(cacheRequest, response.clone());
		trimCache(cache, MAX_MAPBOX_CACHE_ITEMS);
	}

	return response;
}

async function networkFirst(networkRequest, cacheName, cacheRequest) {
	const cache = await caches.open(cacheName);
	try {
		const response = await fetch(networkRequest);
		if (response && response.ok) {
			await cache.put(cacheRequest, response.clone());
		}
		return response;
	} catch (err) {
		const cached = await cache.match(cacheRequest);
		if (cached) return cached;
		throw err;
	}
}

async function trimCache(cache, maxItems) {
	const keys = await cache.keys();
	if (keys.length <= maxItems) return;

	await cache.delete(keys[0]);
	return trimCache(cache, maxItems);
}
