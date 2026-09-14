<script>
	import { onMount, createEventDispatcher } from 'svelte';
	import { fade, slide } from 'svelte/transition';
	import { BUILDING_FLOORS } from '$lib/indoor-data.js';
	import { isNearFutureEvent, getEventCoords, getEventVenueName } from '$lib/event-utils.js';
	import { resolveMainEntrance } from '$lib/main-entrances.js';
	import EventPocCall from '$lib/components/EventPocCall.svelte';

	const dispatch = createEventDispatcher();

	export let blockName = '';
	export let subVenues = [];
	export let visible = false;
	export let highlightedVenue = '';
	export let onClose = () => {};
	/** Direct callback (Svelte 5–friendly) — same payload as selectEvent */
	export let onSelectEvent = null;

	let events = [];
	let cachedImageUrls = {};
	let activeCarouselEvent = null;
	let showAllEvents = false;
	const EVENT_PREVIEW_LIMIT = 3;

	async function getCachedImage(src) {
		if (!src) return '';
		if (cachedImageUrls[src]) return cachedImageUrls[src];

		if (typeof window !== 'undefined' && 'caches' in window) {
			try {
				const cache = await window.caches.open('event-posters-cache');
				const cachedResponse = await cache.match(src);
				if (cachedResponse) {
					const blob = await cachedResponse.blob();
					const localUrl = URL.createObjectURL(blob);
					cachedImageUrls[src] = localUrl;
					cachedImageUrls = cachedImageUrls; // trigger reactivity
					return localUrl;
				} else {
					const response = await fetch(src);
					if (response.ok) {
						await cache.put(src, response.clone());
						const blob = await response.blob();
						const localUrl = URL.createObjectURL(blob);
						cachedImageUrls[src] = localUrl;
						cachedImageUrls = cachedImageUrls; // trigger reactivity
						return localUrl;
					}
				}
			} catch (e) {
				console.warn('Failed to cache image:', e);
			}
		}
		return src;
	}

	function openCarousel(event) {
		activeCarouselEvent = event;
	}

	function closeCarousel() {
		activeCarouselEvent = null;
	}

	function formatDate(dateStr) {
		if (!dateStr) return '';
		try {
			const [year, month, day] = dateStr.split('-').map(Number);
			const monthsShort = [
				'Jan',
				'Feb',
				'Mar',
				'Apr',
				'May',
				'Jun',
				'Jul',
				'Aug',
				'Sep',
				'Oct',
				'Nov',
				'Dec'
			];
			return `${day} ${monthsShort[month - 1]}`;
		} catch {
			return dateStr;
		}
	}

	onMount(async () => {
		try {
			const res = await fetch('/api/events');
			if (res.ok) {
				events = await res.json();
			}
		} catch (err) {
			console.error('Error fetching events in SubVenuePopup:', err);
		}
	});

	// Matching near-future events inside this block or subvenue (hide past / far-future)
	$: activeEvents = events
		.filter((event) => {
			if (!isNearFutureEvent(event)) return false;
			const venueName = event.location?.name || event.venue;
			if (!venueName) return false;

			const venueLower = venueName.toLowerCase();
			const blockLower = blockName.toLowerCase();

			if (highlightedVenue) {
				const highlightLower = highlightedVenue.toLowerCase();
				return (
					venueLower.includes(highlightLower) &&
					(venueLower.includes(blockLower) ||
						(blockLower.includes('devdan') && venueLower.includes('devdan')) ||
						(blockLower.includes('devadan') && venueLower.includes('devdan')))
				);
			}

			if (blockLower === 'devdan block' || blockLower === 'devadan block') {
				return venueLower.includes('devdan') || venueLower.includes('devadan');
			}
			return venueLower.includes(blockLower);
		})
		.sort((a, b) => String(a.date).localeCompare(String(b.date)));

	$: visibleEvents = showAllEvents
		? activeEvents
		: activeEvents.slice(0, EVENT_PREVIEW_LIMIT);
	$: hiddenEventCount = Math.max(0, activeEvents.length - EVENT_PREVIEW_LIMIT);

	$: if (blockName || highlightedVenue) {
		showAllEvents = false;
	}

	$: if (activeEvents) {
		activeEvents.slice(0, showAllEvents ? activeEvents.length : EVENT_PREVIEW_LIMIT).forEach((event) => {
			if (event.poster) {
				getCachedImage(event.poster);
			}
		});
	}

	const blockFloors = {
		'Block 1': {
			'Ground Floor': ['Accounts Office', 'Staff Room', 'Admin Block'],
			'First Floor': ['Conference Rooms', 'Chemistry Lab'],
			'Second Floor': ['Auditorium', 'Library'],
			'Third Floor': ['Principal Office', 'MBA Library']
		},
		'Block 2': {
			'Ground Floor': ['IT Services', 'Electronics Lab'],
			'First Floor': ['SWO Office', "Dean's Office", 'Faculty Cabins'],
			'Third Floor': ['Seminar Hall', 'Computer Science Dept'],
			'Fourth Floor': ['Seminar Hall', 'Mathematics Dept']
		},
		'Block 3': {
			'Ground Floor': ['Health Center', 'Electric Lab'],
			'First Floor': ['GD Room', 'CAPS Office', 'Sports Department', 'Placement Office'],
			'Second Floor': ['Physics Dept'],
			'Fourth Floor': ['Auditorium', 'Music Room', 'Amogha Hall']
		},
		'Block 4': {
			'Ground Floor': ['ATM', 'Stationery Shop', "Mingo's", 'Commerce Dept'],
			'First Floor': ['Lake View', "Nandhi's", 'Girls Hostel', 'Management Dept'],
			'Second Floor': ['South Canteen', 'Dance Studio'],
			'Third Floor': ['Gym', 'Sports Room'],
			'Fourth Floor': ['Library (Reference)'],
			'Fifth Floor': ['Library (Stack)']
		},
		'Block 5': {
			'Ground Floor': ['Happiness Hub', 'Incubation Cell'],
			'First Floor': ['Examination Office', 'Research Centre'],
			'Second Floor': ['LG Labs', 'Biotechnology Lab'],
			'Fourth Floor': ['Seminar Hall', 'Centre of Excellence']
		},
		'Block 6': {
			'Ground Floor': ['3D Printing Lab', 'Robotics Lab'],
			'First Floor': ['Project Lab'],
			'Second Floor': ['Physics Lab'],
			'Third Floor': ['Mech Labs', 'Civil Lab'],
			'Fifth Floor': ['Engineering Labs']
		},
		'Architecture Block': {
			'Ground Floor': ['Model Making Room', 'Crystal Block'],
			'First Floor': ['Seminar Hall', 'Architecture Library'],
			'Second Floor': ['Design Studio', 'Exhibition Hall']
		},
		'Devdan Block': {
			'Ground Floor': ['Green Room', 'Backstage Area'],
			'First Floor': ['Auditorium']
		},
		'PU College': {
			'Ground Floor': ['PU Admin', 'Staff Room'],
			'First Floor': ['PU Library', 'Computer Lab'],
			'Second Floor': ['Science Lab'],
			'Third Floor': ['PU Auditorium']
		},
		'KNS / Bandstand': {
			'Ground Floor': ['KNS Bakes & Treats', 'Bandstand Seating', 'Food Court']
		},
		CCD: {
			'Ground Floor': ['Coffee & Beverages', 'Indoor Seating'],
			'First Floor': ['Outdoor Terrace']
		}
	};

	const venueDetails = {
		'Accounts Office': { room: 'G01', info: 'Fee payments, enquiries' },
		'Conference Rooms': { room: '101, 102', info: 'Projector, AC, capacity 30' },
		'Auditorium (Block 1)': { room: '201', info: '200 seats, AC, stage' },
		'Library (Block 1)': { room: '301', info: 'Reference, digital library, Wi-Fi' },
		'Principal Office': { room: '302', info: 'Administration' },
		'Chemistry Lab': { room: '103', info: 'Equipment for 40 students' },
		'IT Services': { room: 'G02', info: 'Help desk, printing' },
		"Dean's Office": { room: '104', info: 'Academic affairs' },
		'Faculty Cabins': { room: '105-110', info: 'Faculty seating' },
		'SWO Office': { room: '106', info: 'Student welfare' },
		'Seminar Hall (Block 2)': { room: '301', info: '100 seats, AV system' },
		'Computer Science Dept': { room: '302', info: 'Faculty cabins, labs' },
		'Mathematics Dept': { room: '401', info: 'Faculty cabins' },
		'Electronics Lab': { room: 'G03', info: 'Circuit design, embedded systems' },
		'Health Center': { room: 'G01', info: 'First aid, doctor on call 9-5' },
		'CAPS Office': { room: '104', info: 'Counselling, academic support' },
		'Placement Office': { room: '105', info: 'Training & placement' },
		'GD Room': { room: '103', info: 'Group discussions, capacity 20' },
		'Sports Department': { room: '106', info: 'Sports administration' },
		'Physics Dept': { room: '201', info: 'Faculty cabins' },
		'Electric Lab': { room: 'G02', info: 'Electrical engineering lab' },
		'Music Room': { room: '402', info: 'Instruments, soundproof' },
		'Amogha Hall': { room: '403', info: 'Multi-purpose hall, 150 seats' },
		'Library (Block 4)': { room: '401, 501', info: 'Reference & stack, Wi-Fi' },
		'South Canteen': { room: '201', info: 'Vegetarian meals, snacks' },
		"Nandhi's": { room: '102', info: 'South Indian tiffin, coffee' },
		'Lake View': { room: '101', info: 'Scenic seating, snacks' },
		'Stationery Shop': { room: 'G02', info: 'Books, supplies, prints' },
		Gym: { room: '301', info: 'Cardio, weights, locker' },
		'Dance Studio': { room: '202', info: 'Mirrors, sound system' },
		'Sports Room': { room: '302', info: 'Indoor games equipment' },
		"Mingo's": { room: 'G03', info: 'Fast food, beverages' },
		'Girls Hostel': { room: 'Block 4', info: 'Residential, security' },
		ATM: { room: 'G01', info: '24/7 banking' },
		'Commerce Dept': { room: 'G04', info: 'Faculty cabins' },
		'Management Dept': { room: 'G05', info: 'Faculty cabins' },
		'Library (Reference)': { room: '401', info: 'Reference section, silent zone' },
		'Library (Stack)': { room: '501', info: 'Book stack, borrowing' },
		'Incubation Cell': { room: 'G01', info: 'Startup support, mentoring' },
		'LG Labs': { room: '201', info: 'Language lab, 40 systems' },
		'Centre of Excellence': { room: '402', info: 'Research centre' },
		'Happiness Hub': { room: 'G02', info: 'Recreation, games, lounge' },
		'Examination Office': { room: '102', info: 'Exam scheduling, results' },
		'Research Centre': { room: '103', info: 'PhD scholars, labs' },
		'Biotechnology Lab': { room: '202', info: 'Bio lab, equipment' },
		'Seminar Hall (Block 5)': { room: '401', info: '80 seats, AV' },
		'Physics Lab': { room: '201', info: 'Physics experiments, 30 stations' },
		'Mech Labs': { room: '301', info: 'Mechanical workshop' },
		'Civil Lab': { room: '302', info: 'Civil testing equipment' },
		'Engineering Labs': { room: '501', info: 'Multi-disciplinary labs' },
		'Robotics Lab': { room: 'G02', info: 'Robotics kits, drones' },
		'3D Printing Lab': { room: 'G01', info: '3D printers, scanners' },
		'Project Lab': { room: '102', info: 'Capstone project space' },
		'Design Studio': { room: '201', info: 'Drafting tables, digital tools' },
		'Model Making Room': { room: 'G01', info: 'Workshop tools, materials' },
		'Crystal Block': { room: 'G02', info: 'Exhibition space, gallery' },
		'Architecture Library': { room: '102', info: 'Architecture references' },
		'Exhibition Hall': { room: '202', info: 'Student exhibits' },
		'Green Room': { room: 'G01', info: 'Artist prep area' },
		'Backstage Area': { room: 'G02', info: 'Storage, changing rooms' },
		'PU Admin': { room: 'G01', info: 'PU administration' },
		'PU Library': { room: '101', info: 'PU reference section' },
		'Science Lab': { room: '201', info: 'Physics, chemistry, biology' },
		'Computer Lab': { room: '102', info: '40 systems, internet' },
		'PU Auditorium': { room: '301', info: '300 seats, stage' },
		'KNS Bakes & Treats': { room: 'G01', info: 'Bakery, coffee, sandwiches' },
		'Food Court': { room: 'G03', info: 'Multi-cuisine food stalls' },
		'Coffee & Beverages': { room: 'G01', info: 'Coffee, tea, cold drinks' },
		'Indoor Seating': { room: 'G02', info: 'AC seating, Wi-Fi' },
		'Outdoor Terrace': { room: '101', info: 'Open-air seating, view' }
	};

	function getVenueDetail(venueName) {
		if (venueDetails[venueName]) return venueDetails[venueName];
		const key = Object.keys(venueDetails).find((k) =>
			venueName.includes(k.replace(/\(.*\)/, '').trim())
		);
		return venueDetails[key] || null;
	}

	// Floors collapsed by default so the building popup stays compact
	let expandedFloors = {
		'Ground Floor': false,
		'First Floor': false,
		'Second Floor': false,
		'Third Floor': false,
		'Fourth Floor': false,
		'Fifth Floor': false
	};

	function toggleFloor(floor) {
		expandedFloors[floor] = !expandedFloors[floor];
		expandedFloors = { ...expandedFloors }; // Trigger reactivity
	}

	function handleSelectVenue(venue) {
		dispatch('selectVenue', venue);
	}

	function resolveEventNavCoords(event) {
		return (
			getEventCoords(event) ||
			resolveMainEntrance(getEventVenueName(event)) ||
			resolveMainEntrance(blockName)
		);
	}

	function handleEventNavigate(event) {
		const coords = resolveEventNavCoords(event);
		if (!coords) {
			console.warn('Event has no navigable coordinates:', event?.title || event);
			return;
		}
		const payload = {
			coordinates: coords,
			venue: getEventVenueName(event) || blockName,
			title: event?.title || 'Event'
		};
		dispatch('selectEvent', payload);
		if (typeof onSelectEvent === 'function') onSelectEvent(payload);
	}

	$: floors = blockFloors[blockName] || null;
	$: hasFloorPlan = BUILDING_FLOORS[blockName]?.length > 0;

	function handleExploreIndoors() {
		dispatch('exploreIndoors', { building: blockName });
	}
</script>

{#if visible}
	<div class="popup-container" transition:fade={{ duration: 200 }}>
		<div class="popup-header">
			<h3>{blockName}</h3>
			<div class="popup-header-actions">
				{#if hasFloorPlan}
					<button class="indoor-btn" on:click={handleExploreIndoors} title="Explore floor plan">
						<span class="indoor-icon">🏛️</span>
						<span class="indoor-label">Indoors</span>
					</button>
				{/if}
				<button class="close-btn" on:click={onClose} aria-label="Close">×</button>
			</div>
		</div>
		<div class="popup-content">
			{#if activeEvents && activeEvents.length > 0}
				<div class="event-poster-strip desktop-only-events">
					<div class="event-strip-heading">Coming up in this block</div>
					<div class="event-poster-grid">
						{#each activeEvents.slice(0, 3) as event}
							<div class="event-poster-card">
								{#if event.poster}
									<img
										src={cachedImageUrls[event.poster] || event.poster}
										alt={event.title}
										class="event-poster-card-img"
										on:click={() => openCarousel(event)}
										style="cursor: pointer;"
									/>
								{:else}
									<div class="event-poster-art">
										<span class="event-poster-domain">{event.domain || '📅'}</span>
									</div>
								{/if}
								<div class="event-poster-copy">
									<div class="event-poster-title">{event.title}</div>
									<div class="event-poster-meta">
										{event.location?.name || event.venue || ''} · {formatDate(event.date)}
										{#if event.venueinfo}
											<div class="event-poster-venueinfo">{event.venueinfo}</div>
										{/if}
									</div>
									<button
										type="button"
										class="event-poster-go"
										on:click={() => handleEventNavigate(event)}
										disabled={!resolveEventNavCoords(event)}
									>
										Get directions
									</button>
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			<h4>Sub Venues</h4>

			{#if floors}
				<div class="floors-container">
					{#each Object.entries(floors) as [floorName, venues]}
						<div class="floor-section">
							<button class="floor-header" on:click={() => toggleFloor(floorName)}>
								<span>{floorName}</span>
								<span class="arrow">{expandedFloors[floorName] ? '▼' : '►'}</span>
							</button>
							{#if expandedFloors[floorName]}
								<ul transition:slide={{ duration: 200 }} class="floor-list">
									{#each venues as venue}
										{@const detail = getVenueDetail(venue)}
										<li
											class="navigable-venue"
											class:highlighted={venue.toLowerCase() === highlightedVenue.toLowerCase()}
											on:click={() => handleSelectVenue(venue)}
										>
											<div class="venue-info">
												<span class="nav-icon">📍</span>
												<div class="venue-text">
													<span class="venue-name">{venue}</span>
													{#if detail}
														<span class="venue-detail"
															>{detail.room}{detail.info ? ` · ${detail.info}` : ''}</span
														>
													{/if}
												</div>
											</div>
											{#if venue.toLowerCase() === highlightedVenue.toLowerCase()}
												<span class="highlight-badge">Selected</span>
											{/if}
										</li>
									{/each}
								</ul>
							{/if}
						</div>
					{/each}
				</div>
			{:else if subVenues.length === 0}
				<p class="empty">No sub-venues listed.</p>
			{:else}
				<ul class="flat-list">
					{#each subVenues as venue}
						{@const detail = getVenueDetail(venue)}
						<li
							class="navigable-venue"
							class:highlighted={venue.toLowerCase() === highlightedVenue.toLowerCase()}
							on:click={() => handleSelectVenue(venue)}
						>
							<div class="venue-info">
								<span class="nav-icon">📍</span>
								<div class="venue-text">
									<span class="venue-name">{venue}</span>
									{#if detail}
										<span class="venue-detail"
											>{detail.room}{detail.info ? ` · ${detail.info}` : ''}</span
										>
									{/if}
								</div>
							</div>
							{#if venue.toLowerCase() === highlightedVenue.toLowerCase()}
								<span class="highlight-badge">Selected</span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}

			{#if activeEvents && activeEvents.length > 0}
				<div class="events-section">
					<div class="events-header-row">
						<h4>Events Here</h4>
						<span class="events-count">{activeEvents.length}</span>
					</div>
					<ul class="events-list">
						{#each visibleEvents as event}
							<li class="event-item event-item-nav">
								<div class="event-row">
									{#if event.poster}
										<button
											type="button"
											class="event-thumb-btn"
											on:click={() => openCarousel(event)}
											aria-label={`View poster for ${event.title}`}
										>
											<img
												src={cachedImageUrls[event.poster] || event.poster}
												alt=""
												class="event-item-thumbnail"
											/>
										</button>
									{:else}
										<span class="event-icon">{event.domain || '📅'}</span>
									{/if}
									<button
										type="button"
										class="event-row-btn"
										on:click={() => handleEventNavigate(event)}
										disabled={!resolveEventNavCoords(event)}
									>
										<div class="event-details">
											<div class="event-title">{event.title}</div>
											<div class="event-meta">
												{formatDate(event.date)}
												{#if event.location?.name || event.venue}
													· {event.location?.name || event.venue}
												{/if}
											</div>
											<span class="event-go-hint">Get directions →</span>
										</div>
									</button>
								</div>
								<EventPocCall {event} compact />
							</li>
						{/each}
					</ul>
					{#if hiddenEventCount > 0 || showAllEvents}
						<button
							type="button"
							class="events-toggle"
							on:click={() => (showAllEvents = !showAllEvents)}
						>
							{showAllEvents ? 'Show fewer events' : `Show ${hiddenEventCount} more events`}
						</button>
					{/if}
				</div>
			{/if}
		</div>
	</div>

	{#if activeCarouselEvent}
		<div class="image-modal-backdrop" on:click={closeCarousel} transition:fade={{ duration: 150 }}>
			<div class="image-modal-content" on:click|stopPropagation>
				<button class="image-modal-close" on:click={closeCarousel}>×</button>
				<img
					src={cachedImageUrls[activeCarouselEvent.poster] || activeCarouselEvent.poster}
					alt={activeCarouselEvent.title}
					class="image-modal-img"
				/>
				<div class="image-modal-details">
					<h3>{activeCarouselEvent.title}</h3>
					<p>{activeCarouselEvent.description || 'No description available.'}</p>
					<span class="image-modal-meta"
						>📍 {activeCarouselEvent.location?.name || activeCarouselEvent.venue} · 📅 {formatDate(
							activeCarouselEvent.date
						)}</span
					>
				</div>
			</div>
		</div>
	{/if}
{/if}

<style>
	.popup-container {
		position: fixed;
		top: 20px;
		left: 480px;
		width: 300px;
		max-height: calc(100vh - 40px);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		background-color: rgba(255, 255, 255, 0.96);
		backdrop-filter: blur(12px);
		-webkit-backdrop-filter: blur(12px);
		border: 1px solid rgba(255, 255, 255, 0.6);
		border-radius: 16px;
		padding: 0;
		z-index: 2000;
		box-shadow: 0 12px 35px rgba(0, 0, 0, 0.15);
		color: #0f172a;
		box-sizing: border-box;
	}

	.popup-content {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overflow-x: hidden;
		padding: 12px 16px 16px;
		-webkit-overflow-scrolling: touch;
		overscroll-behavior: contain;
	}

	.popup-container::-webkit-scrollbar,
	.popup-content::-webkit-scrollbar {
		width: 4px;
	}

	.popup-container::-webkit-scrollbar-thumb,
	.popup-content::-webkit-scrollbar-thumb {
		background: rgba(0, 0, 0, 0.12);
		border-radius: 10px;
	}

	@media (max-width: 900px) {
		.popup-container {
			top: 72px;
			left: 12px;
			right: auto;
			width: min(340px, calc(100vw - 24px));
			max-height: calc(100dvh - 96px);
		}
	}

	@media (max-width: 768px) {
		.popup-container {
			top: auto;
			bottom: calc(64px + env(safe-area-inset-bottom, 0px));
			left: 12px;
			right: 12px;
			transform: none;
			width: auto;
			max-width: none;
			height: auto;
			max-height: min(38dvh, 320px);
			border-radius: 18px;
			background-color: #ffffff;
			backdrop-filter: blur(16px);
			-webkit-backdrop-filter: blur(16px);
			box-shadow: 0 10px 32px rgba(15, 23, 42, 0.2);
			border: 1px solid rgba(15, 23, 42, 0.08);
			padding: 0;
			padding-bottom: 0;
			z-index: 2200;
		}

		.popup-content {
			padding: 8px 12px 12px;
		}

		.popup-header {
			padding: 10px 12px 8px;
			margin-bottom: 0;
		}

		.popup-header h3 {
			font-size: 15px;
			line-height: 1.25;
		}

		.popup-content > h4 {
			font-size: 11px;
			margin: 2px 0 8px;
		}

		.desktop-only-events {
			display: none !important;
		}

		.floors-container {
			gap: 6px;
		}

		.floor-header {
			padding: 10px 12px;
			font-size: 13px;
		}

		.navigable-venue {
			padding: 10px 12px;
			font-size: 14px;
			min-height: 40px;
		}

		.venue-name {
			font-size: 14px;
			font-weight: 600;
			color: #0f172a;
		}

		.venue-detail {
			font-size: 11px;
		}

		.event-title {
			font-size: 13px !important;
		}

		.event-item-desc {
			font-size: 12px !important;
			-webkit-line-clamp: 1;
			line-clamp: 1;
		}

		.event-meta {
			font-size: 11px !important;
		}

		.event-item {
			align-items: flex-start;
			gap: 8px;
			padding: 8px;
		}

		.close-btn {
			width: 32px;
			height: 32px;
			font-size: 1.4rem;
			background: rgba(15, 23, 42, 0.05);
		}

		.indoor-btn {
			padding: 6px 10px;
			font-size: 11px;
		}

		.indoor-label {
			font-size: 10px;
		}
	}

	.popup-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 0;
		border-bottom: 1px solid rgba(0, 0, 0, 0.08);
		padding: 14px 16px 12px;
		gap: 8px;
		flex-shrink: 0;
		background: rgba(255, 255, 255, 0.98);
	}

	.popup-header-actions {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
	}

	.indoor-btn {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 4px 10px;
		border: 1px solid rgba(7, 58, 96, 0.2);
		border-radius: 8px;
		background: rgba(7, 58, 96, 0.06);
		color: #073a60;
		font-size: 11px;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.2s ease;
	}

	.indoor-btn:hover {
		background: #073a60;
		color: white;
		border-color: #073a60;
	}

	.indoor-icon {
		font-size: 12px;
	}

	.indoor-label {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.3px;
	}

	h3 {
		margin: 0;
		font-size: 1.1rem;
		font-weight: 700;
		color: #073a60;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	h4 {
		margin: 0 0 10px 0;
		font-size: 0.8rem;
		color: #64748b;
		text-transform: uppercase;
		letter-spacing: 0.8px;
		font-weight: 700;
	}

	.close-btn {
		background: none;
		border: none;
		font-size: 1.5rem;
		line-height: 1;
		cursor: pointer;
		padding: 0;
		color: #64748b;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		transition: all 0.2s ease;
	}

	.close-btn:hover {
		color: #ef4444;
		background: rgba(239, 68, 68, 0.1);
	}

	.floors-container {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.floor-section {
		border: 1px solid rgba(7, 58, 96, 0.08);
		border-radius: 8px;
		overflow: hidden;
		background: rgba(255, 255, 255, 0.4);
	}

	.floor-header {
		width: 100%;
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 8px 10px;
		background: rgba(7, 58, 96, 0.04);
		border: none;
		cursor: pointer;
		font-weight: 700;
		font-size: 0.85rem;
		color: #073a60;
		text-align: left;
		transition: all 0.2s ease;
	}

	.floor-header:hover {
		background: rgba(7, 58, 96, 0.08);
	}

	.floor-header .arrow {
		font-size: 0.7rem;
		opacity: 0.6;
	}

	ul {
		list-style-type: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
	}

	.floor-list {
		background: rgba(255, 255, 255, 0.8);
	}

	.flat-list {
		gap: 4px;
	}

	.navigable-venue {
		padding: 8px 10px;
		border-bottom: 1px solid rgba(0, 0, 0, 0.03);
		font-size: 0.9rem;
		color: #334155;
		font-weight: 500;
		cursor: pointer;
		transition: all 0.2s ease;
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.navigable-venue:last-child {
		border-bottom: none;
	}

	.navigable-venue:hover {
		background: rgba(7, 58, 96, 0.05);
		color: #073a60;
		padding-left: 12px;
	}

	.venue-info {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		flex: 1;
	}

	.nav-icon {
		font-size: 0.95rem;
		opacity: 0.6;
		transition: transform 0.2s ease;
	}

	.navigable-venue:hover .nav-icon {
		transform: scale(1.2) translateY(-1px);
		opacity: 1;
	}

	.venue-name {
		transition: color 0.2s ease;
	}

	.venue-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.venue-detail {
		font-size: 10px;
		color: #64748b;
		font-weight: 400;
		line-height: 1.2;
	}

	li.highlighted {
		background: rgba(7, 58, 96, 0.08);
		border-left: 3px solid #073a60;
		font-weight: 700;
		color: #073a60;
		padding-left: 10px;
		margin: 2px 0;
		border-radius: 2px;
		animation: pulseGlow 2s infinite ease-in-out;
	}

	li.highlighted .venue-name {
		color: #073a60;
		font-weight: 700;
	}

	@keyframes pulseGlow {
		0%,
		100% {
			background: rgba(7, 58, 96, 0.08);
		}
		50% {
			background: rgba(7, 58, 96, 0.16);
		}
	}

	.highlight-badge {
		font-size: 9px;
		background-color: #073a60;
		color: #ffffff;
		padding: 1px 5px;
		border-radius: 8px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.5px;
	}

	.empty {
		font-size: 0.9rem;
		color: #64748b;
		font-style: italic;
	}

	.event-poster-strip {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.event-strip-heading {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.8px;
		font-weight: 800;
		color: #64748b;
	}

	.event-poster-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 10px;
	}

	.event-poster-card {
		display: flex;
		gap: 10px;
		align-items: center;
		padding: 10px;
		border-radius: 16px;
		border: 1px solid rgba(7, 58, 96, 0.08);
		background: linear-gradient(135deg, rgba(255, 255, 255, 0.96), rgba(241, 245, 249, 0.94));
		box-shadow: 0 10px 24px rgba(15, 23, 42, 0.06);
	}

	.event-poster-art {
		width: 50px;
		height: 50px;
		border-radius: 14px;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		background: linear-gradient(135deg, #0f766e, #60a5fa);
	}

	.event-poster-card-img {
		width: 50px;
		height: 50px;
		border-radius: 14px;
		object-fit: cover;
		flex-shrink: 0;
	}

	.event-poster-domain {
		font-size: 20px;
		line-height: 1;
	}

	.event-poster-copy {
		min-width: 0;
	}

	.event-poster-title {
		font-size: 14px;
		font-weight: 800;
		color: #073a60;
		line-height: 1.25;
		overflow: hidden;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		word-break: break-word;
	}

	.event-poster-desc {
		margin-top: 4px;
		font-size: 11px;
		color: #64748b;
		line-height: 1.35;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.event-poster-meta {
		margin-top: 4px;
		font-size: 11px;
		color: #64748b;
		font-weight: 600;
	}

	.event-poster-venueinfo {
		margin-top: 2px;
		font-size: 10px;
		color: #94a3b8;
		font-weight: 500;
	}

	/* Events Styling */
	.events-section {
		margin-top: 16px;
		border-top: 1px dashed rgba(0, 0, 0, 0.12);
		padding-top: 14px;
	}

	.events-header-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 8px;
	}

	.events-header-row h4 {
		margin: 0;
	}

	.events-count {
		font-size: 11px;
		background: #6366f1;
		color: white;
		padding: 2px 6px;
		border-radius: 10px;
		font-weight: 700;
	}

	.events-toggle {
		width: 100%;
		margin-top: 8px;
		padding: 8px 10px;
		border: 1px dashed rgba(99, 102, 241, 0.45);
		border-radius: 10px;
		background: rgba(99, 102, 241, 0.06);
		color: #4338ca;
		font-size: 12px;
		font-weight: 700;
		cursor: pointer;
	}

	.events-toggle:active {
		background: rgba(99, 102, 241, 0.12);
	}

	.events-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.event-item {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		background: rgba(255, 255, 255, 0.85);
		border: 1px solid rgba(15, 23, 42, 0.08);
		border-radius: 12px;
		padding: 10px 12px;
		transition: all 0.22s cubic-bezier(0.4, 0, 0.2, 1);
	}

	.event-item:hover {
		background: #ffffff;
		border-color: rgba(99, 102, 241, 0.35);
		box-shadow: 0 6px 16px rgba(15, 23, 42, 0.06);
	}

	.event-item-nav {
		align-items: stretch;
		flex-direction: column;
		gap: 6px;
	}

	.event-row {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		width: 100%;
	}

	.event-thumb-btn {
		border: none;
		background: transparent;
		padding: 0;
		cursor: pointer;
		flex-shrink: 0;
		border-radius: 8px;
		overflow: hidden;
		line-height: 0;
	}

	.event-row-btn {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		flex: 1;
		min-width: 0;
		border: none;
		background: transparent;
		padding: 0;
		text-align: left;
		cursor: pointer;
		color: inherit;
		font: inherit;
	}

	.event-row-btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.event-go-hint {
		display: inline-block;
		margin-top: 2px;
		font-size: 11px;
		font-weight: 700;
		color: #4f46e5;
	}

	.event-poster-go {
		margin-top: 6px;
		border: none;
		border-radius: 8px;
		padding: 5px 8px;
		font-size: 11px;
		font-weight: 700;
		color: #fff;
		background: #4f46e5;
		cursor: pointer;
	}

	.event-poster-go:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.event-icon {
		font-size: 1.2rem;
		background: rgba(255, 255, 255, 0.9);
		padding: 4px;
		border-radius: 8px;
		box-shadow: 0 2px 5px rgba(0, 0, 0, 0.05);
		display: flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		flex-shrink: 0;
	}

	.event-details {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.event-title {
		font-size: 0.95rem;
		font-weight: 700;
		color: #0f172a;
		line-height: 1.3;
		margin-bottom: 0;
		text-align: left;
		overflow-wrap: anywhere;
	}

	.event-item-desc {
		font-size: 0.8rem;
		color: #475569;
		line-height: 1.35;
		margin-bottom: 0;
		text-align: left;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.event-meta {
		font-size: 0.75rem;
		color: #64748b;
		font-weight: 600;
		text-align: left;
	}

	.image-modal-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100vw;
		height: 100vh;
		background: rgba(15, 23, 42, 0.85);
		backdrop-filter: blur(8px);
		-webkit-backdrop-filter: blur(8px);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 9999;
		padding: 20px;
	}

	.image-modal-content {
		position: relative;
		background: white;
		border-radius: 16px;
		max-width: 500px;
		width: 100%;
		overflow: hidden;
		box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
		display: flex;
		flex-direction: column;
		animation: modalScale 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	@keyframes modalScale {
		from {
			transform: scale(0.9);
			opacity: 0;
		}
		to {
			transform: scale(1);
			opacity: 1;
		}
	}

	.image-modal-close {
		position: absolute;
		top: 12px;
		right: 12px;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		background: rgba(0, 0, 0, 0.5);
		color: white;
		border: none;
		font-size: 20px;
		font-weight: bold;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 10;
		transition: background 0.15s ease;
	}

	.image-modal-close:hover {
		background: rgba(0, 0, 0, 0.8);
	}

	.image-modal-img {
		width: 100%;
		max-height: 380px;
		object-fit: contain;
		background: #0f172a;
	}

	.image-modal-details {
		padding: 20px;
		text-align: left;
	}

	.image-modal-details h3 {
		margin: 0 0 8px 0;
		font-size: 18px;
		font-weight: 700;
		color: #0f172a;
	}

	.image-modal-details p {
		margin: 0 0 12px 0;
		font-size: 14px;
		color: #475569;
		line-height: 1.5;
	}

	.image-modal-meta {
		font-size: 12px;
		font-weight: 600;
		color: #64748b;
	}

	.event-item-thumbnail {
		width: 44px;
		height: 44px;
		border-radius: 8px;
		object-fit: cover;
		background: #f1f5f9;
		border: 1px solid #e2e8f0;
		margin-right: 12px;
		flex-shrink: 0;
		box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
		transition: transform 0.15s ease;
	}

	.event-item-thumbnail:hover {
		transform: scale(1.05);
	}
</style>
