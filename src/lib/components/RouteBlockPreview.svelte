<script>
	import { onMount, onDestroy, tick } from 'svelte';
	import { browser } from '$app/environment';
	import maplibregl from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import { OUTDOOR_WALKWAYS } from '$lib/outdoor-walkways-data.js';
	import { getBlockPreview } from '$lib/route-blocks-catalog.js';

	/** @type {'road' | 'entrance' | 'place'} */
	export let type = 'road';
	export let targetId = '';
	/** Compact height for list cards */
	export let compact = false;

	let mapEl;
	let map;
	let markers = [];
	let ready = false;

	$: preview = getBlockPreview(type, targetId);
	$: if (ready && map) syncPreview(preview);

	const OLA_STYLE =
		'https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json';
	const OLA_API_KEY = import.meta.env.VITE_OLA_MAPS_API_KEY;
	const useClassicMode =
		typeof window !== 'undefined' ? localStorage.getItem('cn_classic_mode') === 'true' : false;

	function createOlaTransformRequest() {
		return (url) => {
			if (url.startsWith('https://api.olamaps.io')) {
				if (useClassicMode) {
					const separator = url.includes('?') ? '&' : '?';
					return { url: `${url}${separator}api_key=${OLA_API_KEY}` };
				}
				const cleanUrl = url.replace(/[?&]api_key=[^&]+/, '');
				const origin = typeof window !== 'undefined' ? window.location.origin : '';
				return {
					url: new URL(`/api/ola-proxy?url=${encodeURIComponent(cleanUrl)}`, origin).toString()
				};
			}
			return { url };
		};
	}

	onMount(async () => {
		if (!browser || !mapEl) return;
		await tick();
		map = new maplibregl.Map({
			container: mapEl,
			style: OLA_STYLE,
			center: [77.4388, 12.8619],
			zoom: 16.2,
			pitch: 45,
			bearing: 0,
			interactive: true,
			attributionControl: false,
			transformRequest: createOlaTransformRequest()
		});
		map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
		map.on('load', () => {
			addContextWalkways();
			ready = true;
			syncPreview(preview);
		});
	});

	onDestroy(() => {
		clearMarkers();
		if (map) {
			map.remove();
			map = null;
		}
	});

	function clearMarkers() {
		for (const m of markers) m.remove();
		markers = [];
	}

	function addContextWalkways() {
		if (!map.getSource('context-walkways')) {
			map.addSource('context-walkways', {
				type: 'geojson',
				data: {
					type: 'FeatureCollection',
					features: OUTDOOR_WALKWAYS.filter((l) => l.length >= 2).map((coordinates) => ({
						type: 'Feature',
						properties: {},
						geometry: { type: 'LineString', coordinates }
					}))
				}
			});
			map.addLayer({
				id: 'context-walkways',
				type: 'line',
				source: 'context-walkways',
				paint: {
					'line-color': '#94a3b8',
					'line-width': 2,
					'line-opacity': 0.45
				}
			});
		}
	}

	function ensureHighlightSource(data) {
		if (map.getSource('block-highlight')) {
			map.getSource('block-highlight').setData(data);
			return;
		}
		map.addSource('block-highlight', { type: 'geojson', data });
		map.addLayer({
			id: 'block-highlight-glow',
			type: 'line',
			source: 'block-highlight',
			filter: ['==', ['geometry-type'], 'LineString'],
			paint: {
				'line-color': '#ef4444',
				'line-width': 10,
				'line-opacity': 0.25,
				'line-blur': 2
			}
		});
		map.addLayer({
			id: 'block-highlight-line',
			type: 'line',
			source: 'block-highlight',
			filter: ['==', ['geometry-type'], 'LineString'],
			paint: {
				'line-color': '#dc2626',
				'line-width': 5,
				'line-opacity': 0.95
			}
		});
		map.addLayer({
			id: 'block-highlight-point',
			type: 'circle',
			source: 'block-highlight',
			filter: ['==', ['geometry-type'], 'Point'],
			paint: {
				'circle-radius': 9,
				'circle-color': '#dc2626',
				'circle-stroke-width': 3,
				'circle-stroke-color': '#fff'
			}
		});
	}

	function syncPreview(p) {
		if (!map || !map.isStyleLoaded()) return;
		clearMarkers();

		if (!p) {
			ensureHighlightSource({ type: 'FeatureCollection', features: [] });
			map.easeTo({ center: [77.4388, 12.8619], zoom: 15.8, duration: 400 });
			return;
		}

		const features = [];
		if (p.kind === 'road' && p.lines) {
			for (const coordinates of p.lines) {
				features.push({
					type: 'Feature',
					properties: { role: 'blocked' },
					geometry: { type: 'LineString', coordinates }
				});
			}
		}
		if (p.kind === 'entrance' && p.point) {
			features.push({
				type: 'Feature',
				properties: { role: 'blocked' },
				geometry: { type: 'Point', coordinates: p.point }
			});
			for (const sib of p.siblings || []) {
				if (sib.blocked) continue;
				const el = document.createElement('div');
				el.className = 'preview-alt-door';
				el.title = `Still open: ${sib.label}`;
				el.textContent = 'Open';
				markers.push(new maplibregl.Marker({ element: el }).setLngLat(sib.coords).addTo(map));
			}
			const blockedEl = document.createElement('div');
			blockedEl.className = 'preview-blocked-door';
			blockedEl.textContent = 'BLOCKED';
			markers.push(new maplibregl.Marker({ element: blockedEl }).setLngLat(p.point).addTo(map));
		}
		if (p.kind === 'place') {
			for (const coords of p.points || [p.point]) {
				features.push({
					type: 'Feature',
					properties: { role: 'blocked' },
					geometry: { type: 'Point', coordinates: coords }
				});
				const blockedEl = document.createElement('div');
				blockedEl.className = 'preview-blocked-door';
				blockedEl.textContent = 'CLOSED';
				markers.push(new maplibregl.Marker({ element: blockedEl }).setLngLat(coords).addTo(map));
			}
		}

		ensureHighlightSource({ type: 'FeatureCollection', features });

		if (p.bounds) {
			map.fitBounds(p.bounds, { padding: compact ? 28 : 48, duration: 500, maxZoom: 18.5 });
		}
	}
</script>

<div class="preview-shell" class:compact>
	{#if preview}
		<div class="preview-banner">
			<span class="preview-kicker">{preview.kind === 'road' ? 'Road / walkway' : preview.kind === 'place' ? 'Building / block' : 'Entrance'}</span>
			<strong class="preview-title">{preview.label}</strong>
			<p class="preview-desc">{preview.description}</p>
		</div>
	{:else}
		<div class="preview-banner empty">
			<span class="preview-kicker">Preview</span>
			<strong class="preview-title">Select a road or entrance</strong>
			<p class="preview-desc">The map will highlight exactly what navigation will avoid.</p>
		</div>
	{/if}
	<div class="preview-map" class:compact bind:this={mapEl}></div>
	{#if preview?.kind === 'road'}
		<div class="preview-legend">
			<span class="leg-item"><i class="swatch context"></i> Other campus paths</span>
			<span class="leg-item"><i class="swatch blocked"></i> Will be blocked</span>
		</div>
	{:else if preview?.kind === 'entrance'}
		<div class="preview-legend">
			<span class="leg-item"><i class="swatch blocked"></i> Blocked door</span>
			<span class="leg-item"><i class="swatch open"></i> Still open (if any)</span>
		</div>
	{:else if preview?.kind === 'place'}
		<div class="preview-legend">
			<span class="leg-item"><i class="swatch blocked"></i> Entire block closed</span>
		</div>
	{/if}
</div>

<style>
	.preview-shell {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
	}

	.preview-banner {
		background: #fff7ed;
		border: 1px solid #fed7aa;
		border-radius: 12px;
		padding: 12px 14px;
	}

	.preview-banner.empty {
		background: #f8fafc;
		border-color: #e2e8f0;
	}

	.preview-kicker {
		display: block;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: #c2410c;
		margin-bottom: 4px;
	}

	.preview-banner.empty .preview-kicker {
		color: #64748b;
	}

	.preview-title {
		display: block;
		font-size: 16px;
		color: #9a3412;
		margin-bottom: 4px;
	}

	.preview-banner.empty .preview-title {
		color: #334155;
	}

	.preview-desc {
		margin: 0;
		font-size: 13px;
		line-height: 1.4;
		color: #7c2d12;
	}

	.preview-banner.empty .preview-desc {
		color: #64748b;
	}

	.preview-map {
		height: 320px;
		border-radius: 12px;
		overflow: hidden;
		border: 1px solid #e2e8f0;
		background: #e2e8f0;
	}

	.preview-map.compact {
		height: 180px;
	}

	@media (max-width: 768px) {
		.preview-map {
			height: 240px;
		}

		.preview-map.compact {
			height: 160px;
		}

		.preview-banner {
			padding: 10px 12px;
		}

		.preview-title {
			font-size: 15px;
		}

		.preview-desc {
			font-size: 12px;
		}
	}

	.preview-legend {
		display: flex;
		flex-wrap: wrap;
		gap: 14px;
		font-size: 12px;
		color: #475569;
	}

	.leg-item {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.swatch {
		width: 18px;
		height: 4px;
		border-radius: 2px;
		display: inline-block;
	}

	.swatch.context {
		background: #94a3b8;
	}

	.swatch.blocked {
		background: #dc2626;
		height: 6px;
	}

	.swatch.open {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: #16a34a;
	}

	:global(.preview-blocked-door),
	:global(.preview-alt-door) {
		font-size: 10px;
		font-weight: 800;
		letter-spacing: 0.04em;
		padding: 4px 8px;
		border-radius: 6px;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
		white-space: nowrap;
	}

	:global(.preview-blocked-door) {
		background: #dc2626;
		color: #fff;
	}

	:global(.preview-alt-door) {
		background: #16a34a;
		color: #fff;
	}
</style>
