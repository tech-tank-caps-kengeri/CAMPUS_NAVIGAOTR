<script>
	import { onMount, onDestroy } from 'svelte';

	const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;

	let map;
	let mapboxgl;
	let MapboxDraw;
	let draw;
	let mapReady = false;

	// Form state
	let areaName = '';
	let areaColor = '#e74c3c';
	let areaId = Date.now();

	// Saved new areas (only the ones drawn in this session)
	let newAreas = [];
	let selectedFeatureId = null;
	let copySuccess = false;
	let showHelp = true;

	const colorPresets = [
		{ label: 'Red', value: '#e74c3c' },
		{ label: 'Yellow', value: '#f1c40f' },
		{ label: 'Orange', value: '#e67e22' },
		{ label: 'Blue', value: '#2980b9' },
		{ label: 'Purple', value: '#8e44ad' },
		{ label: 'Green', value: '#27ae60' },
		{ label: 'Pink', value: '#e91e63' },
		{ label: 'Teal', value: '#1abc9c' },
		{ label: 'Black', value: '#2d3436' },
		{ label: 'White', value: '#ecf0f1' }
	];

	onMount(() => {
		// Load Mapbox GL JS
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.href = 'https://api.mapbox.com/mapbox-gl-js/v3.0.0/mapbox-gl.css';
		document.head.appendChild(link);

		const drawLink = document.createElement('link');
		drawLink.rel = 'stylesheet';
		drawLink.href = 'https://api.mapbox.com/mapbox-gl-js/plugins/mapbox-gl-draw/v1.4.3/mapbox-gl-draw.css';
		document.head.appendChild(drawLink);

		const script = document.createElement('script');
		script.src = 'https://api.mapbox.com/mapbox-gl-js/v3.0.0/mapbox-gl.js';
		script.onload = () => {
			const drawScript = document.createElement('script');
			drawScript.src = 'https://api.mapbox.com/mapbox-gl-js/plugins/mapbox-gl-draw/v1.4.3/mapbox-gl-draw.js';
			drawScript.onload = initMap;
			document.body.appendChild(drawScript);
		};
		document.body.appendChild(script);
	});

	onDestroy(() => {
		if (map) map.remove();
	});

	function initMap() {
		mapboxgl = window.mapboxgl;
		MapboxDraw = window.MapboxDraw;

		mapboxgl.accessToken = MAPBOX_TOKEN;

		map = new mapboxgl.Map({
			container: 'editor-map',
			style: 'mapbox://styles/mapbox/satellite-streets-v12',
			center: [77.4395, 12.8610],
			zoom: 17.5,
			pitch: 0,
			bearing: 0
		});

		draw = new MapboxDraw({
			displayControlsDefault: false,
			controls: {
				polygon: true,
				trash: true
			},
			defaultMode: 'simple_select',
			styles: [
				{
					id: 'gl-draw-polygon-fill',
					type: 'fill',
					filter: ['all', ['==', '$type', 'Polygon'], ['!=', 'mode', 'static']],
					paint: {
						'fill-color': '#e74c3c',
						'fill-opacity': 0.4
					}
				},
				{
					id: 'gl-draw-polygon-stroke',
					type: 'line',
					filter: ['all', ['==', '$type', 'Polygon'], ['!=', 'mode', 'static']],
					paint: {
						'line-color': '#ffffff',
						'line-width': 2
					}
				},
				{
					id: 'gl-draw-polygon-fill-static',
					type: 'fill',
					filter: ['all', ['==', '$type', 'Polygon'], ['==', 'mode', 'static']],
					paint: {
						'fill-color': '#e74c3c',
						'fill-opacity': 0.4
					}
				},
				{
					id: 'gl-draw-polygon-stroke-static',
					type: 'line',
					filter: ['all', ['==', '$type', 'Polygon'], ['==', 'mode', 'static']],
					paint: {
						'line-color': '#ffffff',
						'line-width': 2
					}
				},
				{
					id: 'gl-draw-point',
					type: 'circle',
					filter: ['all', ['==', '$type', 'Point'], ['==', 'meta', 'vertex']],
					paint: {
						'circle-radius': 5,
						'circle-color': '#ffffff'
					}
				},
				{
					id: 'gl-draw-point-active',
					type: 'circle',
					filter: ['all', ['==', '$type', 'Point'], ['==', 'meta', 'midpoint']],
					paint: {
						'circle-radius': 3,
						'circle-color': '#ffd700'
					}
				}
			]
		});

		map.addControl(draw);
		map.addControl(new mapboxgl.NavigationControl(), 'top-right');

		map.on('load', () => {
			// Load existing GeoJSON as reference layer
			map.addSource('existing-campus', {
				type: 'geojson',
				data: '/map_main.geojson'
			});

			map.addLayer({
				id: 'existing-fill',
				type: 'fill',
				source: 'existing-campus',
				filter: ['==', '$type', 'Polygon'],
				paint: {
					'fill-color': ['get', 'color'],
					'fill-opacity': 0.3
				}
			});

			map.addLayer({
				id: 'existing-outline',
				type: 'line',
				source: 'existing-campus',
				filter: ['==', '$type', 'Polygon'],
				paint: {
					'line-color': '#ffffff',
					'line-width': 1,
					'line-opacity': 0.5
				}
			});

			map.addLayer({
				id: 'existing-labels',
				type: 'symbol',
				source: 'existing-campus',
				layout: {
					'text-field': ['get', 'name'],
					'text-size': 11,
					'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold']
				},
				paint: {
					'text-color': '#ffffff',
					'text-halo-color': 'rgba(0,0,0,0.7)',
					'text-halo-width': 1.5
				}
			});

			mapReady = true;
		});

		// Listen for polygon creation
		map.on('draw.create', (e) => {
			selectedFeatureId = e.features[0].id;
			showHelp = false;
		});

		map.on('draw.selectionchange', (e) => {
			if (e.features.length > 0) {
				selectedFeatureId = e.features[0].id;
			} else {
				selectedFeatureId = null;
			}
		});
	}

	function saveArea() {
		if (!areaName.trim()) {
			alert('Please enter an area name!');
			return;
		}

		const allFeatures = draw.getAll().features;
		if (allFeatures.length === 0) {
			alert('Please draw a polygon first by clicking the polygon tool (■) on the map!');
			return;
		}

		// Get the last drawn or selected feature
		let targetFeature = selectedFeatureId
			? allFeatures.find((f) => f.id === selectedFeatureId)
			: allFeatures[allFeatures.length - 1];

		if (!targetFeature) {
			alert('No polygon selected. Draw or click a polygon first.');
			return;
		}

		// Calculate centroid for destination
		const coords = targetFeature.geometry.coordinates[0];
		const centroid = coords.reduce(
			(acc, c) => [acc[0] + c[0] / coords.length, acc[1] + c[1] / coords.length],
			[0, 0]
		);

		const newFeature = {
			type: 'Feature',
			properties: {
				id: areaId++,
				name: areaName.trim(),
				color: areaColor,
				destination: [
					Math.round(centroid[0] * 1e7) / 1e7,
					Math.round(centroid[1] * 1e7) / 1e7
				]
			},
			geometry: targetFeature.geometry
		};

		newAreas = [...newAreas, newFeature];

		// Remove from draw so it doesn't show twice
		draw.delete(targetFeature.id);

		// Add as a permanent colored layer on map
		const layerId = `area-${newFeature.properties.id}`;
		if (map.getSource(layerId)) {
			map.getSource(layerId).setData(newFeature);
		} else {
			map.addSource(layerId, { type: 'geojson', data: newFeature });
			map.addLayer({
				id: `${layerId}-fill`,
				type: 'fill',
				source: layerId,
				paint: {
					'fill-color': areaColor,
					'fill-opacity': 0.55
				}
			});
			map.addLayer({
				id: `${layerId}-outline`,
				type: 'line',
				source: layerId,
				paint: {
					'line-color': '#ffffff',
					'line-width': 2
				}
			});
			map.addLayer({
				id: `${layerId}-label`,
				type: 'symbol',
				source: layerId,
				layout: {
					'text-field': areaName.trim(),
					'text-size': 12,
					'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold']
				},
				paint: {
					'text-color': '#ffffff',
					'text-halo-color': 'rgba(0,0,0,0.8)',
					'text-halo-width': 1.5
				}
			});
		}

		// Reset form
		areaName = '';
		selectedFeatureId = null;
	}

	function deleteArea(index) {
		const area = newAreas[index];
		const layerId = `area-${area.properties.id}`;
		if (map.getLayer(`${layerId}-fill`)) map.removeLayer(`${layerId}-fill`);
		if (map.getLayer(`${layerId}-outline`)) map.removeLayer(`${layerId}-outline`);
		if (map.getLayer(`${layerId}-label`)) map.removeLayer(`${layerId}-label`);
		if (map.getSource(layerId)) map.removeSource(layerId);
		newAreas = newAreas.filter((_, i) => i !== index);
	}

	function generateGeoJSON() {
		return JSON.stringify(newAreas, null, 4);
	}

	function copyToClipboard() {
		const text = generateGeoJSON();
		navigator.clipboard.writeText(text).then(() => {
			copySuccess = true;
			setTimeout(() => (copySuccess = false), 2500);
		});
	}

	function downloadGeoJSON() {
		const text = generateGeoJSON();
		const blob = new Blob([text], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = 'new_areas.geojson';
		a.click();
		URL.revokeObjectURL(url);
	}
</script>

<svelte:head>
	<title>Area Editor — Campus Navigator</title>
</svelte:head>

<div class="editor-root">
	<!-- Sidebar -->
	<aside class="sidebar">
		<div class="sidebar-header">
			<span class="logo-icon">🗺️</span>
			<div>
				<h1>Area Editor</h1>
				<p>Draw & colour map areas</p>
			</div>
		</div>

		<!-- Instructions -->
		{#if showHelp}
			<div class="help-card">
				<div class="help-steps">
					<div class="step"><span class="step-num">1</span>Click the <strong>polygon tool</strong> (■) on the map</div>
					<div class="step"><span class="step-num">2</span>Click to place polygon corners</div>
					<div class="step"><span class="step-num">3</span>Double-click to finish the shape</div>
					<div class="step"><span class="step-num">4</span>Fill in the form below and click <strong>Save Area</strong></div>
				</div>
			</div>
		{/if}

		<!-- Area Form -->
		<div class="form-card">
			<h2>New Area Details</h2>

			<label class="field-label" for="area-name">Area Name</label>
			<input
				id="area-name"
				class="field-input"
				type="text"
				placeholder="e.g. Block 7, Tennis Court..."
				bind:value={areaName}
			/>

			<label class="field-label" for="area-color">Color</label>
			<div class="color-grid">
				{#each colorPresets as preset}
					<button
						class="color-swatch"
						class:active={areaColor === preset.value}
						style="background:{preset.value}"
						title={preset.label}
						on:click={() => (areaColor = preset.value)}
					></button>
				{/each}
			</div>
			<div class="custom-color-row">
				<label class="field-label" for="custom-color" style="margin:0">Custom:</label>
				<input id="custom-color" type="color" bind:value={areaColor} class="color-picker" />
				<span class="color-hex">{areaColor}</span>
			</div>

			<div class="color-preview" style="background:{areaColor}">
				<span>Preview: {areaName || 'Area Name'}</span>
			</div>

			<button class="btn-save" on:click={saveArea}>
				✅ Save Area
			</button>
		</div>

		<!-- Saved Areas List -->
		{#if newAreas.length > 0}
			<div class="areas-card">
				<h2>Saved Areas ({newAreas.length})</h2>
				<div class="areas-list">
					{#each newAreas as area, i}
						<div class="area-item">
							<span class="area-dot" style="background:{area.properties.color}"></span>
							<span class="area-name">{area.properties.name}</span>
							<button class="btn-delete" on:click={() => deleteArea(i)} title="Remove">✕</button>
						</div>
					{/each}
				</div>

				<div class="export-row">
					<button class="btn-copy" on:click={copyToClipboard}>
						{copySuccess ? '✅ Copied!' : '📋 Copy GeoJSON'}
					</button>
					<button class="btn-download" on:click={downloadGeoJSON}>
						⬇️ Download
					</button>
				</div>

				<div class="export-hint">
					📌 Paste the copied JSON inside the <code>features: [...]</code> array in <code>map_main.geojson</code>
				</div>
			</div>
		{/if}

		<a href="/" class="back-link">← Back to Navigator</a>
	</aside>

	<!-- Map -->
	<div id="editor-map"></div>
</div>

<style>
	:global(body) {
		margin: 0;
		padding: 0;
		overflow: hidden;
		font-family: 'Inter', 'Segoe UI', sans-serif;
	}

	.editor-root {
		display: flex;
		width: 100vw;
		height: 100vh;
		overflow: hidden;
	}

	/* ---- Sidebar ---- */
	.sidebar {
		width: 320px;
		min-width: 300px;
		height: 100vh;
		overflow-y: auto;
		background: #0f1117;
		color: #e8eaf0;
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
		box-sizing: border-box;
		z-index: 10;
		scrollbar-width: thin;
		scrollbar-color: #2d3041 transparent;
	}

	.sidebar-header {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 8px 0 4px;
		border-bottom: 1px solid rgba(255,255,255,0.08);
		padding-bottom: 14px;
	}

	.logo-icon {
		font-size: 32px;
	}

	.sidebar-header h1 {
		margin: 0;
		font-size: 18px;
		font-weight: 700;
		color: #fff;
	}

	.sidebar-header p {
		margin: 2px 0 0;
		font-size: 12px;
		color: #7b8099;
	}

	/* Help */
	.help-card {
		background: rgba(99, 102, 241, 0.12);
		border: 1px solid rgba(99, 102, 241, 0.3);
		border-radius: 10px;
		padding: 12px 14px;
	}

	.help-steps {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.step {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 13px;
		color: #c5c9e0;
		line-height: 1.4;
	}

	.step-num {
		background: #6366f1;
		color: white;
		border-radius: 50%;
		width: 20px;
		height: 20px;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 11px;
		font-weight: 700;
		flex-shrink: 0;
	}

	/* Form card */
	.form-card {
		background: rgba(255,255,255,0.04);
		border: 1px solid rgba(255,255,255,0.08);
		border-radius: 12px;
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.form-card h2 {
		margin: 0 0 4px;
		font-size: 14px;
		font-weight: 600;
		color: #fff;
		letter-spacing: 0.02em;
	}

	.field-label {
		font-size: 12px;
		color: #9498b3;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.field-input {
		background: rgba(255,255,255,0.06);
		border: 1px solid rgba(255,255,255,0.12);
		border-radius: 8px;
		padding: 10px 12px;
		color: #fff;
		font-size: 14px;
		outline: none;
		transition: border 0.2s;
		width: 100%;
		box-sizing: border-box;
	}

	.field-input:focus {
		border-color: #6366f1;
		background: rgba(99,102,241,0.08);
	}

	.field-input::placeholder {
		color: #4b5068;
	}

	/* Color grid */
	.color-grid {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 6px;
	}

	.color-swatch {
		width: 100%;
		aspect-ratio: 1;
		border-radius: 8px;
		border: 2px solid transparent;
		cursor: pointer;
		transition: transform 0.15s, border-color 0.15s;
	}

	.color-swatch:hover {
		transform: scale(1.15);
	}

	.color-swatch.active {
		border-color: #ffffff;
		transform: scale(1.15);
		box-shadow: 0 0 0 3px rgba(255,255,255,0.2);
	}

	.custom-color-row {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 2px;
	}

	.color-picker {
		width: 36px;
		height: 28px;
		border: none;
		border-radius: 6px;
		cursor: pointer;
		padding: 0;
		background: none;
	}

	.color-hex {
		font-size: 13px;
		color: #9498b3;
		font-family: monospace;
	}

	.color-preview {
		border-radius: 8px;
		padding: 10px 14px;
		font-size: 13px;
		color: white;
		font-weight: 600;
		text-shadow: 0 1px 3px rgba(0,0,0,0.5);
		border: 1px solid rgba(255,255,255,0.15);
		transition: background 0.2s;
	}

	.btn-save {
		background: linear-gradient(135deg, #6366f1, #4f46e5);
		color: white;
		border: none;
		border-radius: 10px;
		padding: 12px;
		font-size: 14px;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.2s;
		letter-spacing: 0.02em;
	}

	.btn-save:hover {
		background: linear-gradient(135deg, #7c7ff5, #6055f5);
		transform: translateY(-1px);
		box-shadow: 0 6px 20px rgba(99,102,241,0.4);
	}

	.btn-save:active {
		transform: translateY(0);
	}

	/* Areas list */
	.areas-card {
		background: rgba(255,255,255,0.04);
		border: 1px solid rgba(255,255,255,0.08);
		border-radius: 12px;
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.areas-card h2 {
		margin: 0;
		font-size: 14px;
		font-weight: 600;
		color: #fff;
	}

	.areas-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-height: 180px;
		overflow-y: auto;
	}

	.area-item {
		display: flex;
		align-items: center;
		gap: 8px;
		background: rgba(255,255,255,0.05);
		padding: 8px 10px;
		border-radius: 8px;
	}

	.area-dot {
		width: 12px;
		height: 12px;
		border-radius: 50%;
		flex-shrink: 0;
		border: 1px solid rgba(255,255,255,0.3);
	}

	.area-name {
		flex: 1;
		font-size: 13px;
		color: #e8eaf0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.btn-delete {
		background: rgba(231,76,60,0.2);
		border: 1px solid rgba(231,76,60,0.4);
		color: #e74c3c;
		border-radius: 6px;
		width: 24px;
		height: 24px;
		cursor: pointer;
		font-size: 11px;
		display: flex;
		align-items: center;
		justify-content: center;
		transition: background 0.15s;
	}

	.btn-delete:hover {
		background: rgba(231,76,60,0.4);
	}

	.export-row {
		display: flex;
		gap: 8px;
	}

	.btn-copy {
		flex: 1;
		background: rgba(39,174,96,0.2);
		border: 1px solid rgba(39,174,96,0.4);
		color: #2ecc71;
		border-radius: 8px;
		padding: 9px 12px;
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.2s;
	}

	.btn-copy:hover {
		background: rgba(39,174,96,0.35);
	}

	.btn-download {
		flex: 1;
		background: rgba(52,152,219,0.2);
		border: 1px solid rgba(52,152,219,0.4);
		color: #3498db;
		border-radius: 8px;
		padding: 9px 12px;
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.2s;
	}

	.btn-download:hover {
		background: rgba(52,152,219,0.35);
	}

	.export-hint {
		font-size: 11.5px;
		color: #7b8099;
		line-height: 1.5;
		background: rgba(255,255,255,0.03);
		border-radius: 6px;
		padding: 8px 10px;
	}

	.export-hint code {
		color: #a5b4fc;
		font-family: monospace;
	}

	.back-link {
		color: #6366f1;
		text-decoration: none;
		font-size: 13px;
		font-weight: 600;
		padding: 8px 0;
		display: inline-block;
		transition: color 0.15s;
	}

	.back-link:hover {
		color: #a5b4fc;
	}

	/* Map */
	#editor-map {
		flex: 1;
		height: 100vh;
	}

	/* Responsive */
	@media (max-width: 700px) {
		.editor-root {
			flex-direction: column;
		}
		.sidebar {
			width: 100%;
			height: auto;
			max-height: 45vh;
		}
		#editor-map {
			height: 55vh;
		}
	}
</style>
