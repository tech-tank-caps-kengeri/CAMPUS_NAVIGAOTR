<script>
	import { onMount, onDestroy, createEventDispatcher } from 'svelte';

	const dispatch = createEventDispatcher();

	// --- CONFIGURATION ---
	const CONFIG = {
		MAX_ZOOM: 20, // Clear limit for satellite imagery
		MIN_ZOOM: 14.8, // Allow full-campus context without loading far-away areas
		DEFAULT_PITCH: 30, // Comfortable viewing angle
		TERRAIN_EXAGGERATION: 1.0, // Realistic terrain
		ANIMATION_DURATION: 2000,
		ACCESS_TOKEN: import.meta.env.VITE_MAPBOX_TOKEN,
		ROUTE_CACHE_TTL_MS: 1000 * 60 * 60 * 24 * 7
	};

	const CAMPUS_BOUNDS = {
		west: 77.4362,
		east: 77.4427,
		south: 12.8571,
		north: 12.8634
	};

	const MAP_BOUNDS = [
		[77.4335, 12.8545],
		[77.4455, 12.866]
	];

	const ROUTE_CACHE_PREFIX = 'caps-route-v1:';

	let map;
	let mapboxgl;
	let userMarker = null;
	let destinationMarker = null; // Dynamic Destination Marker
	let eventMarker = null; // Highlighted Event Marker
	let watchId = null;
	let mapCanvasContainer = null;
	export let isNavigating = false; // Track if auto-tracking is active
	export let showRecenterBtn = false; // UI State
	export let isManualLocation = false; // Manual override flag

	let navInterval;
	let currentDestination = null;
	let currentDestinationName = '';

	/* ---------------------------------------------------------
     EXPORTED METHOD
  --------------------------------------------------------- */
	export function navigateTo(targetCoords, locationName = 'Destination') {
		if (!map || !mapboxgl) return;
		currentDestinationName = locationName;
		startNavigation(locationName); // Pass name to state

		// Add Dynamic Destination Marker
		if (destinationMarker) destinationMarker.remove();
		destinationMarker = new mapboxgl.Marker({ color: '#ff4444' })
			.setLngLat(targetCoords)
			.setPopup(new mapboxgl.Popup().setHTML(`<b>${locationName}</b>`))
			.addTo(map);
		destinationMarker.togglePopup(); // Show it immediately

		// If we know where the user is, immediately calculate route and focus on user
		if (userMarker) {
			currentDestination = targetCoords;
			const userPos = userMarker.getLngLat();
			const userCoords = [userPos.lng, userPos.lat];

			if (!isInsideCampus(userCoords)) {
				openExternalMaps(targetCoords, locationName);
				stopNavigation();
				return;
			}

			// Initial focus: Go directly to user location at high zoom
			map.flyTo({
				center: userCoords,
				zoom: 19,
				pitch: CONFIG.DEFAULT_PITCH,
				bearing: 0,
				speed: 1.5,
				curve: 1
			});

			getRoute(userCoords, targetCoords, false); // Fetch route but don't force overview
		} else {
			// Fallback: wait for GPS
			if (!navigator.geolocation) {
				alert('Your device does not support GPS.');
				return;
			}
			navigator.geolocation.getCurrentPosition(
				(pos) => {
					const userCoords = [pos.coords.longitude, pos.coords.latitude];
					if (!isInsideCampus(userCoords)) {
						openExternalMaps(targetCoords, locationName);
						stopNavigation();
						return;
					}
					map.flyTo({ center: userCoords, zoom: 19 });
					getRoute(userCoords, targetCoords, false);
				},
				() => alert('Enable GPS to get directions'),
				{ enableHighAccuracy: true }
			);
		}
	}

	export function focusOnLocation(targetCoords, locationName = 'Location') {
		if (!map || !mapboxgl) return;

		// Fly to coordinates
		map.flyTo({
			center: targetCoords,
			zoom: 19,
			pitch: CONFIG.DEFAULT_PITCH,
			bearing: 0,
			speed: 1.2,
			curve: 1.42
		});

		// Create popup at location
		new mapboxgl.Popup({ offset: 25 })
			.setLngLat(targetCoords)
			.setHTML(
				`<b>${locationName}</b><br><button id="btn-go-search" class="popup-btn">Go Here</button>`
			)
			.addTo(map);

		setTimeout(() => {
			const btn = document.getElementById('btn-go-search');
			if (btn) btn.onclick = () => navigateTo(targetCoords, locationName);
		}, 50);
	}

	export function focusOnEvent(targetCoords, locationName, eventTitle) {
		if (!map || !mapboxgl) return;

		// Remove existing event marker
		if (eventMarker) {
			eventMarker.remove();
			eventMarker = null;
		}

		// Smoothly fly to coordinates
		map.flyTo({
			center: targetCoords,
			zoom: 19,
			pitch: CONFIG.DEFAULT_PITCH,
			bearing: 0,
			speed: 1.2,
			curve: 1.42
		});

		// Create popups & markers for event
		const popup = new mapboxgl.Popup({ offset: 25 })
			.setHTML(
				`<b>${eventTitle}</b><br><span style="font-size: 12px; color: var(--text-muted);">📍 ${locationName}</span><br><button id="btn-go-event" class="popup-btn">Go Here</button>`
			);

		eventMarker = new mapboxgl.Marker({ color: '#6366f1' }) // Indigo highlight color
			.setLngLat(targetCoords)
			.setPopup(popup)
			.addTo(map);

		eventMarker.togglePopup();

		setTimeout(() => {
			const btn = document.getElementById('btn-go-event');
			if (btn) {
				btn.onclick = () => {
					navigateTo(targetCoords, locationName);
				};
			}
		}, 50);
	}

	/* ---------------------------------------------------------
     LIFECYCLE
  --------------------------------------------------------- */
	onMount(() => {
		const script = document.createElement('script');
		script.src = 'https://api.mapbox.com/mapbox-gl-js/v3.0.0/mapbox-gl.js';
		script.onload = initMap;
		document.body.appendChild(script);
	});

	onDestroy(() => {
		if (watchId) navigator.geolocation.clearWatch(watchId);
		if (navInterval) clearInterval(navInterval);
		if (mapCanvasContainer) {
			mapCanvasContainer.removeEventListener('wheel', handleControlledWheel);
		}
		if (map) map.remove();
	});

	/* ---------------------------------------------------------
     INIT MAP
  --------------------------------------------------------- */
	function initMap() {
		mapboxgl = window.mapboxgl;
		const token = CONFIG.ACCESS_TOKEN;

		if (!token || token === 'undefined') {
			console.error('Mapbox Access Token is missing or undefined.');
			alert(
				'Mapbox Token Missing! 🛑\n\nPlease ensure you have a .env file with VITE_MAPBOX_TOKEN correctly set and restart your terminal.'
			);
			return;
		}

		mapboxgl.accessToken = token;

		map = new mapboxgl.Map({
			container: 'map',
			style: 'mapbox://styles/mapbox/satellite-streets-v12',
			center: [77.4395, 12.8622], // Christ University campus center
			zoom: 18,
			maxZoom: CONFIG.MAX_ZOOM,
			minZoom: CONFIG.MIN_ZOOM,
			pitch: CONFIG.DEFAULT_PITCH,
			bearing: 0,
			attributionControl: false,
			cooperativeGestures: false,
			scrollZoom: false,
			touchZoomRotate: true,
			maxBounds: MAP_BOUNDS
		});

		mapCanvasContainer = map.getCanvasContainer();
		mapCanvasContainer.addEventListener('wheel', handleControlledWheel, { passive: false });

		map.addControl(new mapboxgl.NavigationControl(), 'top-right');
		map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');

		map.on('load', () => {
			loadCampusLayers();
			loadTerrainAndSky();
			// loadEventMarker(); // REMOVED HARDCODED MARKER
						const layers = map.getStyle().layers;

layers.forEach((layer) => {
	if (layer.type === 'symbol' && layer.id !== 'campus-labels') {
		map.setLayoutProperty(layer.id, 'visibility', 'none');
	}
});
			startLiveTracking();
			dispatch('ready');
		});

		// Initial ease-in
		map.easeTo({
			pitch: CONFIG.DEFAULT_PITCH,
			bearing: 0,
			duration: CONFIG.ANIMATION_DURATION
		});

		// --- INTERACTION HANDLING ---
		// Stop tracking if user manually moves the map
		map.on('dragstart', handleUserInteraction);
		map.on('zoomstart', handleUserInteraction);
		map.on('pitchstart', handleUserInteraction);
	}

	function handleUserInteraction(e) {
		// Only show recenter button if the interaction originated from the user (touch/mouse)
		if (e && e.originalEvent && !isManualLocation) {
			isManualLocation = true;
			showRecenterBtn = true;
		}
	}

	export function startNavigation(locationName = 'Destination') {
		if (!map) return;
		isNavigating = true;
		showRecenterBtn = false;

		// Dispatch event to parent
		dispatch('navigationStart', { name: locationName });

		// Close any open popups to reduce clutter
		const popups = document.getElementsByClassName('mapboxgl-popup');
		if (popups.length) {
			for (let i = 0; i < popups.length; i++) {
				popups[i].remove();
			}
		}

		// Clear existing interval if any
		if (navInterval) clearInterval(navInterval);

		// Start dynamic route updates (don't move camera focus)
		// Reduced frequency (10s) to save battery/resources
		navInterval = setInterval(() => {
			if (isNavigating && userMarker && currentDestination) {
				const userPos = userMarker.getLngLat().toArray();
				if (isInsideCampus(userPos)) {
					getRoute(userPos, currentDestination, false);
				}
			}
		}, 20000); // Keep API usage low while walking.
	}

	export function stopNavigation() {
		isNavigating = false;
		showRecenterBtn = true;

		// Dispatch event to parent
		dispatch('navigationEnd');

		if (navInterval) {
			clearInterval(navInterval);
			navInterval = null;
		}

		// Clear Destination Marker
		if (destinationMarker) {
			destinationMarker.remove();
			destinationMarker = null;
		}

		// Clear the route line
		if (map && map.getSource('route')) {
			map.getSource('route').setData({
				type: 'Feature',
				properties: {},
				geometry: {
					type: 'LineString',
					coordinates: []
				}
			});
		}
	}

	export function handleRecenter() {
		isManualLocation = false; // Resume GPS
		showRecenterBtn = false;

		if (userMarker) {
			const pos = userMarker.getLngLat();
			const currentZoom = map.getZoom();
			map.flyTo({
				center: pos,
				zoom: Math.max(currentZoom, 19), // Don't zoom out if already closer
				pitch: CONFIG.DEFAULT_PITCH,
				bearing: 0,
				speed: 1.2,
				curve: 1.42
			});
		} else {
			alert('Waiting for GPS location...');
		}
	}

	/* ---------------------------------------------------------
     GPS TRACKING
  --------------------------------------------------------- */
	function startLiveTracking() {
		if (!navigator.geolocation) return;

		// Initialize Accuracy Source & Layer
		if (!map.getSource('user-accuracy')) {
			map.addSource('user-accuracy', {
				type: 'geojson',
				data: { type: 'FeatureCollection', features: [] }
			});
			map.addLayer(
				{
					id: 'user-accuracy-fill',
					type: 'fill',
					source: 'user-accuracy',
					paint: {
						'fill-color': '#00aaff',
						'fill-opacity': 0.15
					}
				},
				'campus-labels'
			); // Put below labels
		}

		watchId = navigator.geolocation.watchPosition(
			(pos) => {
				const lng = pos.coords.longitude;
				const lat = pos.coords.latitude;
				const heading = pos.coords.heading;
				const accuracy = pos.coords.accuracy; // Accuracy in meters

				const userPos = [lng, lat];

				// Update or Create Marker
				if (!userMarker) {
					const el = document.createElement('div');
					el.className = 'user-marker-glow';
					userMarker = new mapboxgl.Marker({ element: el, draggable: true })
						.setLngLat(userPos)
						.addTo(map);

					userMarker.on('dragstart', () => {
						isManualLocation = true;
						stopNavigation();
					});
				} else {
					if (!isManualLocation) {
						userMarker.setLngLat(userPos);
					}
				}

				// Accuracy Circle Logic
				if (isManualLocation) {
					const source = map.getSource('user-accuracy');
					if (source) source.setData({ type: 'FeatureCollection', features: [] });
				} else if (accuracy) {
					const circleFeature = createGeoJSONCircle([lng, lat], accuracy / 1000);
					const source = map.getSource('user-accuracy');
					if (source) {
						source.setData({
							type: 'FeatureCollection',
							features: [circleFeature]
						});
					}
				}

				// Follow User if Navigating
				if (isNavigating && !isManualLocation) {
					map.easeTo({
						center: userPos,
						bearing: heading ?? 0,
						duration: 1000,
						easing: (t) => t
					});

					// Arrival Detection
					if (currentDestination) {
						const dist = getDistance(userPos, currentDestination);

						if (dist < 15) {
							// 15 meters
							dispatch('arrival', { destinationName: currentDestinationName });
							stopNavigation();
						}
					}
				}
			},
			(err) => {
				console.error('GPS Error:', err);
				if (err.code === 1) alert('Please enable Location permissions to use navigation.');
			},
			{ enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
		);
	}

	// Haversine formula to calculate distance in meters
	function getDistance(coord1, coord2) {
		const R = 6371000; // Radius of Earth in meters
		const dLat = ((coord2[1] - coord1[1]) * Math.PI) / 180;
		const dLon = ((coord2[0] - coord1[0]) * Math.PI) / 180;
		const a =
			Math.sin(dLat / 2) * Math.sin(dLat / 2) +
			Math.cos((coord1[1] * Math.PI) / 180) *
				Math.cos((coord2[1] * Math.PI) / 180) *
				Math.sin(dLon / 2) *
				Math.sin(dLon / 2);
		const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
		return R * c;
	}

	function handleControlledWheel(event) {
		if (!map) return;
		event.preventDefault();

		const zoomDirection = event.deltaY > 0 ? -1 : 1;
		const zoomStep = event.ctrlKey ? 0.18 : 0.28;
		const targetZoom = Math.max(
			CONFIG.MIN_ZOOM,
			Math.min(CONFIG.MAX_ZOOM, map.getZoom() + zoomDirection * zoomStep)
		);

		if (Math.abs(targetZoom - map.getZoom()) < 0.01) return;

		map.easeTo({
			zoom: targetZoom,
			center: map.getCenter(),
			duration: 90,
			easing: (t) => t
		});
	}

	function isInsideCampus(coords) {
		const [lng, lat] = coords;
		return (
			lng >= CAMPUS_BOUNDS.west &&
			lng <= CAMPUS_BOUNDS.east &&
			lat >= CAMPUS_BOUNDS.south &&
			lat <= CAMPUS_BOUNDS.north
		);
	}

	function openExternalMaps(targetCoords, locationName = 'Campus') {
		const [lng, lat] = targetCoords;
		const isAppleDevice = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);
		const label = encodeURIComponent(locationName || 'Campus destination');
		const googleUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
		const appleUrl = `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=d&q=${label}`;

		alert(
			`You are outside the campus.\n\nWe will open ${isAppleDevice ? 'Apple Maps' : 'Google Maps'} to guide you to ${locationName} first. Once you reach campus, reopen CAPS Navigator for precise walking directions inside campus.`
		);

		window.location.href = isAppleDevice ? appleUrl : googleUrl;
	}

	// Helper: Create a circular polygon around a point
	function createGeoJSONCircle(center, radiusInKm, points = 64) {
		const coords = { longitude: center[0], latitude: center[1] };
		const km = radiusInKm;
		const ret = [];
		const distanceX = km / (111.32 * Math.cos((coords.latitude * Math.PI) / 180));
		const distanceY = km / 110.574;

		let theta, x, y;
		for (let i = 0; i < points; i++) {
			theta = (i / points) * (2 * Math.PI);
			x = distanceX * Math.cos(theta);
			y = distanceY * Math.sin(theta);
			ret.push([coords.longitude + x, coords.latitude + y]);
		}
		ret.push(ret[0]); // Close the ring

		return {
			type: 'Feature',
			geometry: {
				type: 'Polygon',
				coordinates: [ret]
			}
		};
	}

	/* ---------------------------------------------------------
     LOADERS & LAYERS
  --------------------------------------------------------- */
	function loadCampusLayers() {
		map.addSource('campus', {
			type: 'geojson',
			data: '/map_main.geojson'
		});

		// 1. Polygons Fill
		map.addLayer({
			id: 'campus-fill',
			type: 'fill',
			source: 'campus',
			filter: ['==', '$type', 'Polygon'], // Explicitly only polygons
			paint: {
				'fill-color': ['get', 'color'],
				'fill-opacity': 0.5
			}
		});

		// 2. Polygon Outlines
		map.addLayer({
			id: 'campus-outline',
			type: 'line',
			source: 'campus',
			filter: ['==', '$type', 'Polygon'],
			paint: {
				'line-color': '#ffffff',
				'line-width': 1.5
			}
		});

		// 3. Paths (LineStrings) - Make them POP
		map.addLayer({
			id: 'campus-paths',
			type: 'line',
			source: 'campus',
			filter: ['==', '$type', 'LineString'],
			layout: {
				'line-join': 'round',
				'line-cap': 'round'
			},
			paint: {
				'line-color': '#D3D3D3',
				'line-width': 4,
				'line-opacity': 0.9
			}
		});

		const isMobile = window.innerWidth < 768;
		map.addLayer({
			id: 'campus-labels',
			type: 'symbol',
			source: 'campus',
			layout: {
				'text-field': ['get', 'name'],
				'text-size': isMobile ? 10 : 13,
				'text-offset': isMobile ? [0, 1.5] : [0, 1],
				'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold']
			},
			paint: {
				'text-color': '#ffffff',
				'text-halo-color': 'rgba(0,0,0,0.8)',
				'text-halo-width': 1.5
			}
		});

		// Click Handler
		map.on('click', 'campus-fill', (e) => {
			const feature = e.features[0];
			const name = feature.properties.name;
			if (!name) return;

			// Use destination property if available, otherwise use polygon center
			let targetCoords;
			const dest = feature.properties.destination;

			if (dest) {
				try {
					const parsedDest = typeof dest === 'string' ? JSON.parse(dest) : dest;
					if (Array.isArray(parsedDest) && parsedDest.length >= 2) {
						targetCoords = [Number(parsedDest[0]), Number(parsedDest[1])];
						console.log(`✓ Map click ${name}: Using precise destination`, targetCoords);
					}
				} catch (err) {
					console.warn('Error parsing destination:', err);
				}
			}

			if (!targetCoords) {
				// Fallback: use first coordinate of polygon (remove elevation if present)
				const coordinates = feature.geometry.coordinates[0];
				const firstCoord = coordinates[0];
				targetCoords = Array.isArray(firstCoord) ? firstCoord.slice(0, 2) : firstCoord;
				console.log(`⚠ Map click ${name}: Using fallback coords`, targetCoords);
			}

			dispatch('selectBuilding', {
				name,
				properties: feature.properties,
				coordinates: targetCoords
			});

			new mapboxgl.Popup({ offset: 25 })
				.setLngLat(e.lngLat)
				.setHTML(`<b>${name}</b><br><button id="btn-go" class="popup-btn">Go Here</button>`)
				.addTo(map);

			setTimeout(() => {
				const btn = document.getElementById('btn-go');
				if (btn) btn.onclick = () => navigateTo(targetCoords, name);
			}, 50);
		});
	}

	function loadTerrainAndSky() {
		map.addSource('mapbox-dem', {
			type: 'raster-dem',
			url: 'mapbox://mapbox.terrain-rgb',
			tileSize: 512,
			maxzoom: 14
		});
		map.setTerrain({ source: 'mapbox-dem', exaggeration: CONFIG.TERRAIN_EXAGGERATION });

		map.addLayer({
			id: 'sky',
			type: 'sky',
			paint: {
				'sky-type': 'atmosphere',
				'sky-atmosphere-sun': [0.0, 0.0],
				'sky-atmosphere-sun-intensity': 15
			}
		});
	}

	/* ---------------------------------------------------------
     ROUTING
  --------------------------------------------------------- */
	async function getRoute(start, end, fitToRoute = false) {
		if (!map || !map.getStyle()) return;
		try {
			const cachedRoute = getCachedRoute(start, end);
			if (cachedRoute) {
				drawRoute(cachedRoute, fitToRoute);
				return;
			}

			const url = `https://api.mapbox.com/directions/v5/mapbox/walking/${start[0]},${start[1]};${end[0]},${end[1]}?geometries=geojson&overview=full&access_token=${mapboxgl.accessToken}`;
			const res = await fetch(url);
			const data = await res.json();

			if (!data.routes || !data.routes.length) {
				alert('No campus walking route found. Try again when you are closer to the destination.');
				return;
			}

			const rawCoords = data.routes[0].geometry.coordinates;

			// Extend the route to the exact destination point
			if (end && Array.isArray(end) && end.length >= 2) {
				const lastPoint = rawCoords[rawCoords.length - 1];
				const isDifferent =
					Math.abs(lastPoint[0] - end[0]) > 0.000001 || Math.abs(lastPoint[1] - end[1]) > 0.000001;

				if (isDifferent) {
					rawCoords.push(end);
				}
			}

			setCachedRoute(start, end, rawCoords);
			drawRoute(rawCoords, fitToRoute);
		} catch (err) {
			console.error(err);
		}
	}

	function getRouteCacheKey(start, end) {
		const rounded = [...start, ...end].map((value) => Number(value).toFixed(5));
		return `${ROUTE_CACHE_PREFIX}${rounded.join(',')}`;
	}

	function getCachedRoute(start, end) {
		try {
			const raw = localStorage.getItem(getRouteCacheKey(start, end));
			if (!raw) return null;

			const cached = JSON.parse(raw);
			if (!cached?.coordinates || Date.now() - cached.createdAt > CONFIG.ROUTE_CACHE_TTL_MS) {
				localStorage.removeItem(getRouteCacheKey(start, end));
				return null;
			}

			return cached.coordinates;
		} catch (err) {
			console.warn('Route cache read failed:', err);
			return null;
		}
	}

	function setCachedRoute(start, end, coordinates) {
		try {
			localStorage.setItem(
				getRouteCacheKey(start, end),
				JSON.stringify({
					createdAt: Date.now(),
					coordinates
				})
			);
		} catch (err) {
			console.warn('Route cache write failed:', err);
		}
	}

	function drawRoute(coordinates, fitToRoute = false) {
		const geojson = {
			type: 'Feature',
			properties: {},
			geometry: {
				type: 'LineString',
				coordinates
			}
		};

		if (map.getSource('route')) {
			map.getSource('route').setData(geojson);
		} else {
			map.addLayer({
				id: 'route',
				type: 'line',
				source: { type: 'geojson', data: geojson },
				layout: {
					'line-join': 'round',
					'line-cap': 'round'
				},
				paint: {
					'line-color': '#00aaff',
					'line-width': 6,
					'line-opacity': 0.85
				}
			});
		}

		if (fitToRoute) {
			fitRouteBounds(geojson.geometry.coordinates);
		}
	}

	function fitRouteBounds(coordinates) {
		const bounds = new mapboxgl.LngLatBounds();
		coordinates.forEach((p) => bounds.extend(p));
		map.fitBounds(bounds, {
			padding:
				window.innerWidth < 769
					? { top: 120, bottom: 180, left: 40, right: 40 }
					: { top: 100, bottom: 100, left: 80, right: 430 },
			duration: 1500,
			maxZoom: 19
		});
	}
</script>

<div id="map"></div>

<!-- Custom UI Elements -->
{#if showRecenterBtn}
	<button class="recenter-btn" on:click={handleRecenter} aria-label="Recenter Map">
		<span class="icon">🎯</span>
	</button>
{/if}

<link rel="stylesheet" href="https://api.mapbox.com/mapbox-gl-js/v3.0.0/mapbox-gl.css" />

<style>
	#map {
		width: 100vw;
		height: 100vh;
	}

	/* Floating Recenter Button (G-Maps Style) */
	.recenter-btn {
		position: absolute;
		bottom: 45px; /* Positioned above the Mapbox info icon */
		right: 10px; /* Moved to the right corner */
		width: 52px;
		height: 52px;
		background: rgba(255, 255, 255, 0.9);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		color: var(--primary, #6366f1);
		border: 1px solid rgba(0, 0, 0, 0.08);
		border-radius: 50%;
		font-weight: 600;
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.15);
		cursor: pointer;
		z-index: 999;
		transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0;
	}

	.recenter-btn .icon {
		font-size: 24px;
	}

	.recenter-btn:hover {
		transform: scale(1.1);
		background: #ffffff;
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.2);
	}

	.recenter-btn:active {
		transform: scale(0.9);
	}

	@media (max-width: 768px) {
		.recenter-btn {
			bottom: 16px; /* Perfect vertical center alignment with bottom controls row */
			right: 16px;
			width: 40px; /* Reduced by ~20% for mobile scaling */
			height: 40px;
			box-shadow: 0 4px 15px rgba(0, 0, 0, 0.12); /* Clean, subtle shadow */
		}

		.recenter-btn .icon {
			font-size: 20px; /* Scaled down icon size */
		}
	}

	/* Desktop adjustment for recenter - keep it in the corner */
	@media (min-width: 769px) {
		.recenter-btn {
			bottom: 45px;
			right: 10px;
		}
	}

	/* Custom Marker Styling */
	:global(.user-marker-glow) {
		width: 20px;
		height: 20px;
		background-color: #00aaff;
		border-radius: 50%;
		border: 3px solid white;
		box-shadow: 0 0 0 rgba(0, 170, 255, 0.4);
		animation: pulse 2s infinite;
	}

	@keyframes pulse {
		0% {
			box-shadow: 0 0 0 0 rgba(0, 170, 255, 0.7);
		}
		70% {
			box-shadow: 0 0 0 15px rgba(0, 170, 255, 0);
		}
		100% {
			box-shadow: 0 0 0 0 rgba(0, 170, 255, 0);
		}
	}

	/* Popup Button Styling */
	:global(.popup-btn) {
		margin-top: 5px;
		background: #00aaff;
		color: white;
		border: none;
		padding: 5px 10px;
		border-radius: 4px;
		cursor: pointer;
		width: 100%;
	}

	/* Hide the "Use Ctrl + scroll to zoom" message */
	:global(.mapboxgl-ctrl-message) {
		display: none !important;
	}
</style>
