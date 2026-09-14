<script>
	import { onMount } from 'svelte';
	import Map from '$lib/components/Map.svelte';
	import EventsSidebar from '$lib/components/EventsSidebar.svelte';
	import SubVenuePopup from '$lib/components/SubVenuePopup.svelte';
	import SearchBar from '$lib/components/SearchBar.svelte';
	import {
		MAIN_ENTRANCES,
		resolveMainEntrance,
		resolveFeatureDestination,
		resolveVenueEntrance
	} from '$lib/main-entrances.js';
	import {
		getEventCoords,
		getEventVenueName,
		isPastEvent,
		eventMatchesQuery
	} from '$lib/event-utils.js';
	import FeedbackPrompt from '$lib/components/FeedbackPrompt.svelte';
	import { startAnalyticsTracking } from '$lib/analytics-client.js';

	let mapComponent;

	// Sub-venue popup state
	let showSubVenuePopup = false;
	let selectedBlockName = '';
	let currentSubVenues = [];
	let searchableItems = [];
	let highlightedVenue = '';

	// Navigation state
	let isNavigating = false;
	let isManualLocation = false;
	let currentDestinationName = '';
	let arrivalInfo = null;
	let sidebarMinimized = true; // start collapsed so map is visible (esp. on phone)
	let sidebarHovered = false;
	let showNavOverlay = false;
	// Increment to tell the SearchBar to force-close its dropdown
	let searchCloseTrigger = 0;
	let showFeedbackPrompt = false;
	let routePickerOpen = false;

	// Live walk telemetry (bound from Map.svelte, rendered by the trip sheet)
	let distanceRemaining = null;
	let etaMinutes = null;
	let nextInstruction = '';
	let gpsAccuracy = null;
	let routeBlockNotice = '';
	let campusBlockSummaries = [];

	const allowedBlocks = [
		'Block 1',
		'Block 2',
		'Block 3',
		'Block 4',
		'Block 5',
		'Block 6',
		'Devadan Block',
		'Devdan Block',
		'Architecture Block',
		'PU College',
		'KNS / Bandstand',
		'CCD',
		'Amphitheatre 1',
		'Amphitheatre 2',
		'Football Ground',
		'Basketball 1',
		'Basketball 2',
		'Tennis Court',
		'Long Jump',
		'Chapel',
		'Open Auditorium',
		'North Canteen',
		'MBA Canteen',
		'Pond 1',
		'Pond 2',
		'Pond 3',
		'Pond 4',
		'Pond 5',
		'Pond 6',
		'Pond 7',
		'Pond 8',
		'Laundry',
		'Juice World'
	];

	const SubVenues = {
		'Block 1': [
			'Auditorium',
			'Library',
			'Accounts Office',
			'Conference Rooms',
			'Chemistry Lab',
			'Staff Room',
			'Principal Office',
			'Admin Block'
		],
		'Block 2': [
			'Seminar Hall',
			'IT Services',
			'SWO Office',
			"Dean's Office",
			'Faculty Cabins',
			'Electronics Lab',
			'Computer Science Dept',
			'Mathematics Dept'
		],
		'Block 3': [
			'Auditorium',
			'Health Center',
			'CAPS Office',
			'Electric Lab',
			'Placement Office',
			'GD Room',
			'Sports Department',
			'Music Room',
			'Amogha Hall',
			'Physics Dept'
		],
		'Block 4': [
			'Library',
			'South Canteen',
			"Nandhi's",
			'Lake View',
			'Stationery Shop',
			'Gym',
			'Dance Studio',
			'Sports Room',
			"Mingo's",
			'Girls Hostel',
			'ATM',
			'Commerce Dept',
			'Management Dept'
		],
		'Block 5': [
			'Incubation Cell',
			'LG Labs',
			'Centre of Excellence',
			'Happiness Hub',
			'Examination Office',
			'Seminar Hall',
			'Research Centre',
			'Biotechnology Lab'
		],
		'Block 6': [
			'Physics Lab',
			'Mech Labs',
			'Civil Lab',
			'Engineering Labs',
			'Robotics Lab',
			'3D Printing Lab',
			'Project Lab'
		],
		'Architecture Block': [
			'Design Studio',
			'Model Making Room',
			'Crystal Block',
			'Seminar Hall',
			'Architecture Library',
			'Exhibition Hall'
		],
		'Devdan Block': ['Auditorium', 'Green Room', 'Backstage Area'],
		'PU College': [
			'PU Admin',
			'PU Library',
			'Science Lab',
			'Computer Lab',
			'PU Auditorium',
			'Staff Room'
		],
		'KNS / Bandstand': ['KNS Bakes & Treats', 'Bandstand Seating', 'Food Court'],
		CCD: ['Coffee & Beverages', 'Indoor Seating', 'Outdoor Terrace'],
		'Amphitheatre 1': ['Amphitheatre 1', 'Stage Area', 'Seating Gallery'],
		'Amphitheatre 2': ['Amphitheatre 2', 'Open Stage'],
		'Football Ground': ['Football Field', 'Gallery Seating', 'Score Board'],
		'Basketball 1': ['Basketball Court 1', 'Spectator Area'],
		'Basketball 2': ['Basketball Court 2', 'Spectator Area'],
		'Tennis Court': ['Tennis Court', 'Player Seating'],
		'Long Jump': ['Long Jump Pit', 'Runway Track'],
		Chapel: ['Main Chapel', 'Prayer Hall', 'Meditation Room'],
		'Open Auditorium': ['Open Stage', 'Seating Arena', 'Backstage'],
		'North Canteen': ['North Canteen', 'Food Counter', 'Seating Area'],
		'MBA Canteen': ['MBA Canteen', 'Quick Bites', 'Indoor Seating'],
		'Pond 1': ['Pond 1 Viewing Deck'],
		'Pond 2': ['Pond 2 Walking Path'],
		'Pond 3': ['Pond 3 Garden Area'],
		'Pond 4': ['Pond 4 Sitting Area'],
		'Pond 5': ['Pond 5 Fountain View'],
		'Pond 6': ['Pond 6 Relaxation Zone'],
		'Pond 7': ['Pond 7 Bench Area'],
		'Pond 8': ['Pond 8 Lotus Garden'],
		Laundry: ['Laundry Service', 'Ironing Station'],
		'Juice World': ['Juice Counter', 'Smoothie Bar', 'Seating']
	};

	const VenueEntrances = MAIN_ENTRANCES;

	// let showWhatsNew = false;
	let useClassicMode =
		typeof window !== 'undefined' ? localStorage.getItem('cn_classic_mode') === 'true' : false;

	// function openWhatsNew() {
	// 	showWhatsNew = true;
	// }

	// function closeWhatsNew() {
	// 	showWhatsNew = false;
	// 	if (typeof window !== 'undefined') {
	// 		localStorage.setItem('cn_version_seen', '1.2.0');
	// 	}
	// }

	function handleClassicModeToggle() {
		if (typeof window !== 'undefined') {
			localStorage.setItem('cn_classic_mode', useClassicMode ? 'true' : 'false');
			window.location.reload();
		}
	}

	function getSubVenues(blockName) {
		return SubVenues[blockName];
	}

	function handleNavigation(coords, locationName) {
		if (mapComponent && coords) {
			// Default pin; Map.navigateTo picks Block 4 door (Block-3-side vs main-road) from live GPS
			const resolved = resolveMainEntrance(locationName, coords) || coords;
			console.log('Navigating to:', locationName, resolved);
			currentDestinationName = locationName;
			mapComponent.navigateTo(resolved, locationName);
		}
	}

	function handleNavigationStart(event) {
		isNavigating = true;
		closeSubVenuePopup();
		showFeedbackPrompt = false;
		sidebarMinimized = true; // clear Campus Hub so the map / trip sheet stays usable
		if (event.detail && event.detail.name) {
			currentDestinationName = event.detail.name;
		}
		updateUrlParams({ destination: currentDestinationName, explore: '' });
	}

	function handleNavigationEnd() {
		isNavigating = false;
		currentDestinationName = '';
		updateUrlParams({ destination: '' });
	}

	function handleArrival(e) {
		arrivalInfo = { name: e.detail.destinationName };
	}

	function handleStopNavigation() {
		if (mapComponent) mapComponent.stopNavigation();
	}

	function handleRecenter() {
		if (mapComponent) mapComponent.handleRecenter();
	}

	function handleGpsError(e) {
		alert(e.detail.message);
	}

	function updateUrlParams(paramsObj) {
		if (typeof window === 'undefined') return;
		const url = new URL(window.location.href);
		Object.entries(paramsObj).forEach(([key, val]) => {
			if (val === null || val === undefined || val === '') {
				url.searchParams.delete(key);
			} else {
				url.searchParams.set(key, val);
			}
		});
		window.history.replaceState({}, '', url.toString());
	}

	function parseUrlParams() {
		if (typeof window === 'undefined' || !searchableItems.length) return;
		const params = new URLSearchParams(window.location.search);
		const destName = params.get('destination');
		const exploreBlock = params.get('explore');

		if (exploreBlock) {
			const item = searchableItems.find(
				(i) => i.name.toLowerCase() === exploreBlock.toLowerCase() && i.type === 'building'
			);
			if (item) {
				handleBlockSelection({ detail: { name: item.name } });
			}
		}

		if (destName) {
			const item = searchableItems.find((i) => i.name.toLowerCase() === destName.toLowerCase());
			if (item && item.coordinates) {
				closeSubVenuePopup();
				sidebarMinimized = true;
				handleNavigation(item.coordinates, item.name);
			}
		}
	}

	onMount(async () => {
		// Desktop can show Campus Hub open; phones keep the map clear on load
		if (typeof window !== 'undefined' && window.innerWidth > 768) {
			sidebarMinimized = false;
		}

		const stopAnalytics = startAnalyticsTracking({
			onMaybeAskFeedback: () => {
				showFeedbackPrompt = true;
			}
		});

		try {
			const [geoRes, eventsRes] = await Promise.all([
				fetch('/map_main.geojson'),
				fetch('/api/events').catch(() => null)
			]);
			const data = await geoRes.json();

			// Extract places from geojson
			const geojsonItems = data.features
				.filter((f) => f.properties && f.properties.name)
				.map((f) => {
					let geometryFallback = null;
					if (f.geometry?.type === 'Point') {
						geometryFallback = f.geometry.coordinates;
					} else if (f.geometry?.type === 'Polygon') {
						const coordinates = f.geometry.coordinates[0];
						const firstCoord = coordinates[0];
						geometryFallback = Array.isArray(firstCoord) ? firstCoord.slice(0, 2) : firstCoord;
					}

					const coords = resolveFeatureDestination(
						f.properties.name,
						f.properties.destination,
						geometryFallback
					);

					return {
						name: f.properties.name,
						type: 'building',
						coordinates: coords,
						properties: f.properties
					};
				})
				.filter((item) => item.coordinates !== null);

			// Create sub-venues items
			const subVenueItems = [];
			Object.entries(SubVenues).forEach(([blockName, venues]) => {
				const parentBlock = geojsonItems.find(
					(item) => item.name.toLowerCase() === blockName.toLowerCase()
				);
				const parentCoords = parentBlock ? parentBlock.coordinates : null;

				venues.forEach((venueName) => {
					const coords = resolveVenueEntrance(venueName, blockName, parentCoords) || parentCoords;

					subVenueItems.push({
						name: venueName,
						type: 'subvenue',
						parentBlock: blockName,
						coordinates: coords
					});
				});
			});

			let eventItems = [];
			if (eventsRes && eventsRes.ok) {
				try {
					const eventsList = await eventsRes.json();
					eventItems = (Array.isArray(eventsList) ? eventsList : [])
						.filter((event) => !isPastEvent(event))
						.map((event) => {
							const coordinates = getEventCoords(event);
							if (!coordinates) return null;
							return {
								name: event.title || 'Event',
								type: 'event',
								parentBlock: getEventVenueName(event),
								coordinates,
								event
							};
						})
						.filter(Boolean);
				} catch (err) {
					console.warn('Could not parse events for search:', err);
				}
			}

			searchableItems = [
				{
					name: 'Main Gate',
					type: 'building',
					coordinates: MAIN_ENTRANCES['Main Gate'],
					parentBlock: null
				},
				...geojsonItems,
				...subVenueItems,
				...eventItems
			];
			setTimeout(parseUrlParams, 300);
			if (typeof window !== 'undefined') {
				const versionSeen = localStorage.getItem('cn_version_seen');
				if (versionSeen !== '1.2.0') {
					setTimeout(() => {
						showWhatsNew = true;
					}, 1000);
				}
			}
		} catch (err) {
			console.error('Error loading geojson for search:', err);
		}

		return stopAnalytics;
	});

	function handleSearchSubmit(event) {
		const query = String(event.detail || '').trim();
		if (!query || !searchableItems.length) return;
		const q = query.toLowerCase();
		const match = searchableItems.find((item) => {
			if (item.type === 'event') {
				return eventMatchesQuery(item.event, query);
			}
			return (
				item.name.toLowerCase().includes(q) ||
				(item.parentBlock && item.parentBlock.toLowerCase().includes(q))
			);
		});
		if (match) handleSelectItem({ detail: match });
	}

	function handleSelectItem(event) {
		const item = event.detail;
		if (!item || !item.coordinates) return;

		console.log('Selected item from search:', item);

		if (item.type === 'event') {
			const venueName = item.parentBlock || getEventVenueName(item.event) || item.name;
			handleSelectEvent({
				detail: {
					coordinates: item.coordinates,
					venue: venueName,
					title: item.event?.title || item.name
				}
			});
			return;
		}

		// Focus the map on coordinates
		if (mapComponent && mapComponent.focusOnLocation) {
			mapComponent.focusOnLocation(item.coordinates, item.name);
		} else if (mapComponent && mapComponent.navigateTo) {
			mapComponent.navigateTo(item.coordinates, item.name);
		}

		// Handle sub-venue and popup display
		if (item.type === 'subvenue') {
			openSubVenuePopup(item.parentBlock, getSubVenues(item.parentBlock), item.name);
		} else {
			// It's a building
			const isAllowed = allowedBlocks.some((b) => b.toLowerCase() === item.name.toLowerCase());
			if (isAllowed) {
				openSubVenuePopup(item.name, getSubVenues(item.name));
			} else {
				showSubVenuePopup = false;
				highlightedVenue = '';
			}
		}
	}

	function handleBlockSelection(event) {
		const { name } = event.detail;

		// Checking if the location is in the allowed list for idsplaying sub venue pop up
		const isAllowed = allowedBlocks.some((b) => b.toLowerCase() === name.toLowerCase());

		if (isAllowed) {
			openSubVenuePopup(name, getSubVenues(name));
			updateUrlParams({ explore: name });
		} else {
			showSubVenuePopup = false;
			updateUrlParams({ explore: '' });
		}
	}

	function openSubVenuePopup(blockName, venues, highlight = '') {
		if (isNavigating) return;
		selectedBlockName = blockName;
		currentSubVenues = venues || [];
		highlightedVenue = highlight;
		showSubVenuePopup = true;
		searchCloseTrigger += 1; // close the search dropdown
		sidebarMinimized = true; // collapse Campus Hub
	}

	function closeSubVenuePopup() {
		showSubVenuePopup = false;
		highlightedVenue = ''; // Clear highlight
		updateUrlParams({ explore: '' });
	}

	function handleSelectVenue(venueName) {
		const entranceCoords = resolveVenueEntrance(
			venueName,
			selectedBlockName,
			VenueEntrances[selectedBlockName] || null
		);

		if (entranceCoords) {
			handleNavigation(entranceCoords, venueName);
			highlightedVenue = venueName;
			return;
		}

		const parentBlock = searchableItems.find(
			(item) =>
				item.name.toLowerCase() === selectedBlockName.toLowerCase() && item.type === 'building'
		);
		const coords = parentBlock ? parentBlock.coordinates : null;

		if (coords) {
			handleNavigation(coords, venueName);
			highlightedVenue = venueName;
		}
	}

	function handleSelectEvent(eventOrPayload) {
		const payload = eventOrPayload?.detail ?? eventOrPayload;
		const { coordinates, venue, title } = payload || {};
		if (!mapComponent || !coordinates) return;
		const label = title || venue || 'Event';
		currentDestinationName = label;
		// Prefer the event pin; fall back to the building's main entrance if needed
		const resolved =
			(Array.isArray(coordinates) && coordinates.length >= 2 ? coordinates : null) ||
			resolveMainEntrance(venue) ||
			resolveMainEntrance(selectedBlockName);
		if (!resolved) return;
		closeSubVenuePopup();
		mapComponent.navigateTo(resolved, label);
	}
</script>

<svelte:head>
	<title>CAPS Campus Navigator</title>
	<meta name="description" content="Navigate the campus with CAPS support" />
</svelte:head>

<div class="app-container">
	<header class="brand-bar" aria-label="CAPS branding">
		<img src="/caps-logo.png" alt="CAPS - Centre for Academic and Professional Support" />
		<div class="brand-copy">
			<strong>Campus Navigator</strong>
			<!--<span>Centre for Academic and Professional Support</span>-->
		</div>
	</header>

	{#if !isNavigating && gpsAccuracy != null}
		<div class="live-chip" aria-live="polite">
			<span class="live-chip-dot" aria-hidden="true"></span>
			<span class="live-chip-label">Live</span>
			<span class="live-chip-sep" aria-hidden="true">·</span>
			<span class="live-chip-acc">±{Math.round(gpsAccuracy)} m</span>
		</div>
	{/if}

	<SearchBar
		{sidebarMinimized}
		{sidebarHovered}
		{searchableItems}
		{isNavigating}
		on:selectItem={handleSelectItem}
		on:search={(e) => console.log('Search:', e.detail)}
		onCollapseSidebar={() => (sidebarMinimized = true)}
		externalBlurToken={searchCloseTrigger}
	/>
	<Map
		bind:this={mapComponent}
		bind:isNavigating
		bind:isManualLocation
		bind:distanceRemaining
		bind:etaMinutes
		bind:nextInstruction
		bind:gpsAccuracy
		bind:showNavOverlay
		bind:routeBlockNotice
		bind:campusBlockSummaries
		bind:routePickerOpen
		on:selectBuilding={handleBlockSelection}
		on:selectEvent={handleSelectEvent}
		on:navigationStart={handleNavigationStart}
		on:navigationEnd={handleNavigationEnd}
		on:arrival={handleArrival}
		on:gps-error={handleGpsError}
	/>
	<EventsSidebar
		onNavigate={handleNavigation}
		{isNavigating}
		{routePickerOpen}
		{distanceRemaining}
		{etaMinutes}
		{nextInstruction}
		{gpsAccuracy}
		{routeBlockNotice}
		{campusBlockSummaries}
		onRecenter={handleRecenter}
		destinationName={currentDestinationName}
		bind:arrivalInfo
		bind:isMinimized={sidebarMinimized}
		bind:isHovered={sidebarHovered}
		onStopNavigation={handleStopNavigation}
		on:selectEvent={handleSelectEvent}
		onOpen={() => {
			searchCloseTrigger += 1;
			closeSubVenuePopup();
		}}
	/>
	<SubVenuePopup
		visible={showSubVenuePopup && !isNavigating}
		blockName={selectedBlockName}
		subVenues={currentSubVenues}
		{highlightedVenue}
		onClose={closeSubVenuePopup}
		onSelectEvent={handleSelectEvent}
		on:selectVenue={(e) => handleSelectVenue(e.detail)}
		on:selectEvent={handleSelectEvent}
		on:exploreIndoors={(e) => {
			const building = e.detail.building;
			closeSubVenuePopup();
			if (mapComponent && mapComponent.enterIndoorMode) {
				mapComponent.enterIndoorMode(building);
			}
		}}
	/>

	<FeedbackPrompt
		open={showFeedbackPrompt && !isNavigating}
		on:close={() => (showFeedbackPrompt = false)}
	/>

	<!-- Floating What's New Button -->
	<!-- <button class="whats-new-trigger" on:click={openWhatsNew} title="What's New in this version">
		🎁 <span class="whats-new-trigger-label">Updates</span>
	</button> -->

	<!-- What's New Announcement Modal -->
	<!-- {#if showWhatsNew}
		<div class="whats-new-backdrop" on:click={closeWhatsNew}>
			<div class="whats-new-modal" on:click|stopPropagation>
				<button class="whats-new-close" on:click={closeWhatsNew}>×</button>
				<div class="whats-new-header">
					<span class="whats-new-icon">✨</span>
					<h2>What's New in v1.2</h2>
					<span class="whats-new-tag">Latest Update</span>
				</div>

				<div class="whats-new-body">
					<div class="new-feature-item">
						<div class="feature-bullet">🗺️</div>
						<div class="feature-text">
							<h4>Google Maps-Style Navigation</h4>
							<p>
								Thick blue route lines covering the road width, location triangle chevrons, and
								automatic 2D maps perspective while walking.
							</p>
						</div>
					</div>

					<div class="new-feature-item">
						<div class="feature-bullet">⚡</div>
						<div class="feature-text">
							<h4>Offline Image Caching</h4>
							<p>
								Event posters are pre-cached in local Cache Storage for instant offline loading and
								sidebar event list previews.
							</p>
						</div>
					</div>

					<div class="new-feature-item">
						<div class="feature-bullet">📦</div>
						<div class="feature-text">
							<h4>Event Banner Clustering</h4>
							<p>
								Banners on the map are consolidated to show "Event + X more" to prevent cluttering
								when multiple events are in the same block.
							</p>
						</div>
					</div>
				</div>

				<div class="legacy-toggle-container">
					<span class="legacy-toggle-label">Use Production Mode (Classic Style)</span>
					<label class="switch-toggle">
						<input
							type="checkbox"
							bind:checked={useClassicMode}
							on:change={handleClassicModeToggle}
						/>
						<span class="slider-round"></span>
					</label>
				</div>

				<button class="whats-new-cta" on:click={closeWhatsNew}>Let's Go!</button>
			</div>
		</div>
	{/if} -->
</div>

<style>
	:global(body) {
		margin: 0;
		padding: 0;
		overflow: hidden;
	}

	.app-container {
		position: relative;
		width: 100vw;
		height: 100vh;
		height: 100dvh;
		overflow: hidden;
		padding-bottom: env(safe-area-inset-bottom, 0px);
		box-sizing: border-box;
	}

	.brand-bar {
		position: fixed;
		top: 20px;
		left: 20px;
		z-index: 1300;
		display: flex;
		align-items: center;
		gap: 12px;
		width: auto;
		max-width: min(440px, calc(100vw - 460px));
		min-width: fit-content;
		box-sizing: border-box;
		padding: 10px 14px;
		border: 1px solid rgba(255, 255, 255, 0.34);
		border-radius: 12px;
		background: rgba(255, 255, 255, 0.94);
		box-shadow: 0 12px 35px rgba(0, 0, 0, 0.15);
		backdrop-filter: blur(18px);
		-webkit-backdrop-filter: blur(18px);
		color: #073a60;
		transition: all 0.3s ease;
	}

	.brand-bar img {
		height: 32px; /* Set height instead of width to prevent stretching */
		width: auto;
		object-fit: contain;
		display: block;
	}

	.brand-copy {
		display: flex;
		flex-direction: column;
		gap: 0px;
		min-width: 0;
		border-left: 1px solid rgba(7, 58, 96, 0.15);
		padding-left: 12px;
		flex-shrink: 1;
	}

	.brand-copy strong {
		font-size: 17px;
		line-height: 1.15;
		color: #073a60;
	}

	.brand-copy span {
		font-size: 12px;
		line-height: 1.25;
		color: #476a9d;
		font-weight: 700;
	}

	@media (max-width: 900px) {
		.brand-bar {
			max-width: calc(100vw - 80px); /* Leave space for map controls */
			min-width: 0;
		}
	}

	@media (max-width: 768px) {
		.brand-bar {
			top: 12px;
			left: 12px;
			max-width: calc(100vw - 70px);
			padding: 6px 10px; /* Reduced padding for compact mobile height */
			gap: 8px;
		}

		.brand-bar img {
			height: 22px; /* Prevent stretched logos on mobile */
			width: auto;
		}

		.brand-copy {
			padding-left: 8px;
		}

		.brand-copy strong {
			font-size: 13px; /* Slightly reduced font size for Campus Navigator heading */
		}

		.brand-copy span {
			font-size: 8px;
		}
	}

	/* Live GPS chip — shows the map is tracking in realtime, hidden during nav
	   because the trip sheet has its own Live indicator. */
	.live-chip {
		position: fixed;
		top: 22px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 1250;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 7px 14px;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.9);
		backdrop-filter: blur(16px);
		-webkit-backdrop-filter: blur(16px);
		border: 1px solid rgba(0, 0, 0, 0.04);
		color: #16a34a;
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.3px;
		box-shadow: 0 8px 22px rgba(0, 0, 0, 0.12);
		pointer-events: none;
	}

	.live-chip-dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: #22c55e;
		box-shadow: 0 0 0 rgba(34, 197, 94, 0.55);
		animation: liveChipPulse 1.6s ease-out infinite;
	}

	.live-chip-sep,
	.live-chip-acc {
		color: #64748b;
		font-weight: 600;
	}

	@keyframes liveChipPulse {
		0% {
			box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.55);
		}
		70% {
			box-shadow: 0 0 0 8px rgba(34, 197, 94, 0);
		}
		100% {
			box-shadow: 0 0 0 0 rgba(34, 197, 94, 0);
		}
	}

	@media (max-width: 768px) {
		.live-chip {
			top: 56px; /* Below the brand bar (12 + ~34 + 10 gap) */
			left: 12px;
			right: auto;
			transform: none;
			padding: 5px 10px;
			font-size: 10px;
			gap: 6px;
		}

		.live-chip-dot {
			width: 7px;
			height: 7px;
		}
	}

	/* Floating What's New Trigger Button */
	.whats-new-trigger {
		position: fixed;
		top: 20px;
		right: 20px;
		z-index: 1500;
		background: #ffffff;
		border: 1px solid rgba(0, 0, 0, 0.08);
		border-radius: 30px;
		padding: 8px 16px;
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		font-weight: 700;
		color: #1e293b;
		cursor: pointer;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.06);
		transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
		font-family: inherit;
	}

	.whats-new-trigger:hover {
		transform: translateY(-2px);
		box-shadow: 0 6px 18px rgba(0, 0, 0, 0.1);
		background: #f8fafc;
	}

	/* Modal Backdrop & Overlay */
	.whats-new-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100vw;
		height: 100vh;
		background: rgba(15, 23, 42, 0.7);
		backdrop-filter: blur(8px);
		-webkit-backdrop-filter: blur(8px);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 9999;
		padding: 20px;
		box-sizing: border-box;
		overflow-y: auto;
	}

	.whats-new-modal {
		position: relative;
		background: #ffffff;
		border-radius: 20px;
		max-width: 480px;
		width: 100%;
		padding: 28px;
		box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
		display: flex;
		flex-direction: column;
		text-align: left;
		box-sizing: border-box;
		max-height: 90vh;
		overflow-y: auto;
		animation: modalOpen 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	@keyframes modalOpen {
		from {
			transform: scale(0.9) translateY(10px);
			opacity: 0;
		}
		to {
			transform: scale(1) translateY(0);
			opacity: 1;
		}
	}

	.whats-new-close {
		position: absolute;
		top: 16px;
		right: 16px;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		background: #f1f5f9;
		color: #475569;
		border: none;
		font-size: 18px;
		font-weight: bold;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		transition: background 0.15s ease;
	}

	.whats-new-close:hover {
		background: #e2e8f0;
		color: #0f172a;
	}

	.whats-new-header {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
		margin-bottom: 24px;
	}

	.whats-new-icon {
		font-size: 28px;
		line-height: 1;
	}

	.whats-new-header h2 {
		margin: 4px 0 0 0;
		font-size: 22px;
		font-weight: 800;
		color: #0f172a;
	}

	.whats-new-tag {
		font-size: 10px;
		font-weight: 700;
		text-transform: uppercase;
		color: #2563eb;
		background: #dbeafe;
		padding: 4px 10px;
		border-radius: 12px;
		letter-spacing: 0.5px;
	}

	.whats-new-body {
		display: flex;
		flex-direction: column;
		gap: 20px;
		margin-bottom: 28px;
		max-height: 45vh;
		overflow-y: auto;
		padding-right: 4px;
	}

	.new-feature-item {
		display: flex;
		align-items: flex-start;
		gap: 16px;
	}

	.feature-bullet {
		font-size: 22px;
		padding: 8px;
		background: #f8fafc;
		border-radius: 12px;
		line-height: 1;
		flex-shrink: 0;
	}

	.feature-text h4 {
		margin: 0 0 4px 0;
		font-size: 15px;
		font-weight: 700;
		color: #1e293b;
	}

	.feature-text p {
		margin: 0;
		font-size: 13px;
		color: #64748b;
		line-height: 1.5;
	}

	.whats-new-cta {
		background: #2563eb;
		color: #ffffff;
		border: none;
		border-radius: 12px;
		padding: 14px;
		font-size: 14px;
		font-weight: 700;
		cursor: pointer;
		transition:
			background 0.15s ease,
			transform 0.1s ease;
		box-shadow: 0 4px 12px rgba(37, 99, 235, 0.2);
	}

	.whats-new-cta:hover {
		background: #1d4ed8;
	}

	.whats-new-cta:active {
		transform: scale(0.98);
	}

	.legacy-toggle-container {
		display: flex;
		align-items: center;
		justify-content: space-between;
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 12px;
		padding: 12px 16px;
		margin-bottom: 20px;
	}

	.legacy-toggle-label {
		font-size: 13px;
		font-weight: 700;
		color: #334155;
	}

	.switch-toggle {
		position: relative;
		display: inline-block;
		width: 44px;
		height: 24px;
	}

	.switch-toggle input {
		opacity: 0;
		width: 0;
		height: 0;
	}

	.slider-round {
		position: absolute;
		cursor: pointer;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		background-color: #cbd5e1;
		transition: 0.2s;
		border-radius: 24px;
	}

	.slider-round:before {
		position: absolute;
		content: '';
		height: 18px;
		width: 18px;
		left: 3px;
		bottom: 3px;
		background-color: white;
		transition: 0.2s;
		border-radius: 50%;
	}

	.switch-toggle input:checked + .slider-round {
		background-color: #2563eb;
	}

	.switch-toggle input:checked + .slider-round:before {
		transform: translateX(20px);
	}

	@media (max-width: 768px) {
		.whats-new-trigger {
			top: auto;
			bottom: 120px;
			right: 16px;
			padding: 8px 12px;
		}
		.whats-new-trigger-label {
			display: none;
		}
		.whats-new-modal {
			padding: 20px;
			max-width: 90%;
		}
	}
</style>
