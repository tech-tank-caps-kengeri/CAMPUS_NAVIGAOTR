<script>
	import { onMount, createEventDispatcher } from 'svelte';
	import {
		getTodayIso,
		addDaysIso,
		isNearFutureEvent,
		matchesBlock,
		normalizeText,
		getEventCoords,
		getEventVenueName,
		NEAR_FUTURE_DAYS
	} from '$lib/event-utils.js';
	import { MAIN_ENTRANCES } from '$lib/main-entrances.js';
	import EventPocCall from '$lib/components/EventPocCall.svelte';

	export let isNavigating = false;
	/** When true, Map owns a full-bleed route picker — hide the trip sheet. */
	export let routePickerOpen = false;
	export let destinationName = '';
	export let onStopNavigation = () => {};
	export let onNavigate = () => {}; // Callback when user selects a location
	export let onRecenter = () => {};

	// Live nav telemetry from Map.svelte
	export let distanceRemaining = null; // meters
	export let etaMinutes = null;
	export let nextInstruction = '';
	export let gpsAccuracy = null;
	export let routeBlockNotice = '';
	export let campusBlockSummaries = [];

	// Formatted, live-updating labels for the trip sheet
	$: distanceLabel =
		distanceRemaining == null
			? '—'
			: distanceRemaining < 1000
				? `${distanceRemaining} m`
				: `${(distanceRemaining / 1000).toFixed(1)} km`;
	$: etaLabel = etaMinutes == null ? '—' : `${etaMinutes} min`;
	$: instructionLabel = nextInstruction || 'Getting your bearings…';
	$: instructionArrow = arrowFor(nextInstruction);

	function arrowFor(instr) {
		if (!instr) return '↑';
		if (instr.includes('right')) return instr.includes('Bear') ? '↗' : '→';
		if (instr.includes('left')) return instr.includes('Bear') ? '↖' : '←';
		if (instr === 'Turn around') return '↺';
		if (instr === 'Continue straight') return '↑';
		// Cardinal fallback ("Head NE" etc.)
		const map = { N: '↑', NE: '↗', E: '→', SE: '↘', S: '↓', SW: '↙', W: '←', NW: '↖' };
		const parts = instr.split(' ');
		return map[parts[parts.length - 1]] || '↑';
	}

	let events = [];
	let blocks = [];
	export let arrivalInfo = null; // { name: '...' } when arrived
	export let isMinimized = false; // For mobile bottom sheet
	export let isHovered = false; // Tracks if the mouse is over the sidebar
	export let onOpen = () => {}; // Notify parent when the Campus Hub sheet is expanded
	let isLoading = true;

	const dispatch = createEventDispatcher();
	const TODAY = getTodayIso();
	let showAllUpcoming = false;
	const NEAR_FUTURE_END = addDaysIso(TODAY, NEAR_FUTURE_DAYS);

	// Computed properties for events
	$: liveEvents = events.filter((e) => e.date === TODAY);
	$: upcomingEvents = events
		.filter((e) => e.date > TODAY)
		.sort((a, b) => a.date.localeCompare(b.date));
	$: visibleUpcomingEvents = showAllUpcoming ? upcomingEvents : upcomingEvents.slice(0, 5);
	$: activeBlockName = getActiveBlockName(destinationName);
	$: walkSpotlights = activeBlockName
		? events
				.filter((event) => matchesBlock(event, activeBlockName) && isNearFutureEvent(event))
				.sort((a, b) => a.date.localeCompare(b.date))
				.slice(0, 3)
		: [];

	function formatShortDate(dateStr) {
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
	}

	onMount(async () => {
		const LOAD_TIMEOUT_MS = 12000;
		const timeout = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
		try {
			await Promise.race([
				(async () => {
					await loadEvents();
					await loadBlocks();
				})(),
				timeout(LOAD_TIMEOUT_MS).then(() => {
					console.warn('Campus Hub load timed out — showing partial data');
				})
			]);
		} finally {
			isLoading = false;
		}
	});

	async function loadEvents() {
		try {
			const res = await fetch('/api/events');
			if (res.ok) {
				events = await res.json();
			}
		} catch (error) {
			console.error('Error loading events:', error);
		}
	}

	async function loadBlocks() {
		try {
			const now = new Date().getTime();
			const res = await fetch(`/map_main.geojson?t=${now}`);
			if (res.ok) {
				const geojson = await res.json();
				blocks = geojson.features
					.filter((f) => f.properties?.name && f.geometry?.type === 'Polygon')
					.map((f) => {
						let coordinates;
						const dest = f.properties.destination;

						if (dest) {
							try {
								const parsedDest = typeof dest === 'string' ? JSON.parse(dest) : dest;
								if (Array.isArray(parsedDest) && parsedDest.length >= 2) {
									coordinates = [Number(parsedDest[0]), Number(parsedDest[1])];
								}
							} catch (err) {
								console.warn('Error parsing destination:', err);
							}
						}

						if (!coordinates) {
							const firstCoord = f.geometry.coordinates[0][0];
							coordinates = firstCoord.slice(0, 2);
						}

						return {
							name: f.properties.name,
							id: f.properties.id,
							coordinates: coordinates
						};
					})
					.sort((a, b) => a.name.localeCompare(b.name));

				const mainGate = MAIN_ENTRANCES['Main Gate'];
				if (mainGate) {
					blocks = [
						{
							name: 'Main Gate',
							id: 'main-gate',
							coordinates: [...mainGate],
							isExit: true
						},
						...blocks
					];
				}
			}
		} catch (error) {
			console.error('Error loading blocks:', error);
		}
	}

	function handleEventClick(event) {
		const coords = getEventCoords(event);
		const name = getEventVenueName(event);
		if (!Array.isArray(coords) || coords.length < 2) {
			console.warn('Event has no coordinates, cannot navigate:', event);
			return;
		}
		dispatch('selectEvent', {
			coordinates: coords,
			venue: name,
			title: event.title
		});
	}

	function handleBlockClick(block) {
		if (block.coordinates) {
			onNavigate(block.coordinates, block.name);
		}
	}

	function getActiveBlockName(name) {
		const normalizedName = normalizeText(name);
		if (!normalizedName) return '';

		const directMatch = blocks.find((block) => {
			const normalizedBlock = normalizeText(block.name);
			return normalizedName.includes(normalizedBlock) || normalizedBlock.includes(normalizedName);
		});

		if (directMatch) return directMatch.name;

		return name;
	}

	function posterTone(domain = '') {
		const value = normalizeText(domain);
		if (value.includes('dance')) return 'poster-dance';
		if (value.includes('music')) return 'poster-music';
		if (value.includes('theatre') || value.includes('acting')) return 'poster-theatre';
		if (value.includes('tech') || value.includes('code')) return 'poster-tech';
		return 'poster-generic';
	}

	function toggleMinimize() {
		const wasMinimized = isMinimized;
		isMinimized = !isMinimized;
		if (wasMinimized) onOpen();
	}
</script>

<div
	class="sidebar-container"
	class:navigating={isNavigating}
	class:minimized={isMinimized}
	on:mouseenter={() => (isHovered = true)}
	on:mouseleave={() => (isHovered = false)}
>
	{#if isNavigating && !routePickerOpen}
		<!-- Walking Trip Sheet — mobile-first, hero + action layout. -->
		<div class="trip-sheet" role="region" aria-label="Walking navigation">
			{#if routeBlockNotice}
				<div class="route-block-notice" role="status" aria-live="polite">
					<span class="notice-icon" aria-hidden="true">🚧</span>
					<div class="notice-copy">
						<strong>Campus closures active</strong>
						<span>{routeBlockNotice}</span>
					</div>
				</div>
			{/if}

			<div class="trip-nav-row">
				<div class="trip-hero">
					<div class="trip-arrow" aria-hidden="true">{instructionArrow}</div>
					<div class="trip-hero-text">
						<div class="trip-hero-top">
							<span class="trip-distance">{distanceLabel}</span>
							<span class="trip-eta-sep" aria-hidden="true">·</span>
							<span class="trip-eta">{etaLabel}</span>
							{#if gpsAccuracy != null}
								<span class="trip-live-badge" title="GPS accuracy">
									<span class="live-dot" aria-hidden="true"></span>
									<span class="trip-live-acc">±{Math.round(gpsAccuracy)} m</span>
								</span>
							{/if}
						</div>
						<div class="trip-hero-sub">
							<span class="trip-hero-instruction">{instructionLabel}</span>
							<span class="trip-hero-to">to {destinationName || 'destination'}</span>
						</div>
					</div>
				</div>

				<div class="trip-actions">
					<button
						class="trip-btn recenter-inline"
						on:click={onRecenter}
						aria-label="Recenter on my location"
					>
						<span class="icon" aria-hidden="true">🎯</span>
						<span class="btn-text">Recenter</span>
					</button>
					<button class="trip-btn stop-inline" on:click={onStopNavigation} aria-label="End walk">
						<span class="icon" aria-hidden="true">✕</span>
						<span class="btn-text">End walk</span>
					</button>
				</div>
			</div>

			{#if walkSpotlights.length > 0}
				<div class="trip-spotlights" aria-label="Nearby block activity">
					<div class="spotlight-heading">What’s happening in this block</div>
					<div class="spotlight-list">
						{#each walkSpotlights as event}
							<div class={`spotlight-card ${posterTone(event.domain)}`}>
								{#if event.poster}
									<img src={event.poster} alt={event.title} class="spotlight-img" />
								{:else}
									<div class="spotlight-art" aria-hidden="true">
										<span class="spotlight-domain">{event.domain || '📅'}</span>
									</div>
								{/if}
								<div class="spotlight-copy">
									<div class="spotlight-title">{event.title}</div>
									{#if event.description}
										<div class="spotlight-desc">{event.description}</div>
									{/if}
									<div class="spotlight-meta">{event.venue} · {event.date}</div>
									<EventPocCall {event} compact />
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	{/if}

	{#if arrivalInfo}
		<!-- Arrival Overlay (Celebratory) -->
		<div class="arrival-overlay">
			<div class="arrival-card">
				<div class="arrival-icon">🎉</div>
				<h2>You've Arrived!</h2>
				<p>You are now at <strong>{arrivalInfo.name}</strong></p>
				<button class="arrival-close-btn" on:click={() => (arrivalInfo = null)}> Dismiss </button>
			</div>
		</div>
	{/if}

	{#if !isNavigating}
		<!-- Modern Event List & Blocks -->
		<div class="sheet-handle" on:click={toggleMinimize}></div>

		<button class="expand-pill" on:click={toggleMinimize}>
			<span class="icon">🏢</span>
			<span class="text">Campus Hub</span>
		</button>

		<div class="content-wrapper">
			<header class="sidebar-header">
				<div class="header-main">
					<div class="header-text">
						<h2>Campus Hub</h2>
						<p>Explore events and locations</p>
					</div>
					<button class="collapse-btn" on:click={toggleMinimize} aria-label="Collapse">
						<span class="icon">✕</span>
					</button>
				</div>
			</header>

			{#if campusBlockSummaries.length > 0}
				<div class="campus-blocks-alert" role="status">
					<span class="alert-icon" aria-hidden="true">🚧</span>
					<div class="alert-copy">
						<strong>Some paths are blocked</strong>
						<ul>
							{#each campusBlockSummaries as block}
								<li>
									{block.label}
									{#if block.reason}
										<span class="block-reason"> — {block.reason}</span>
									{/if}
								</li>
							{/each}
						</ul>
					</div>
				</div>
			{/if}

			{#if isLoading}
				<div class="loading-container">
					<div class="spinner"></div>
					<p>Loading your campus...</p>
				</div>
			{:else}
				<div class="sections-scroll">
					<!-- Live Events Section -->
					<section class="ui-section">
						<div class="section-title">
							<h3>Live Events</h3>
							<span class="count-badge">{liveEvents.length}</span>
						</div>

						<div class="cards-grid">
							{#each liveEvents as event}
								<div class="card event-card" on:click={() => handleEventClick(event)}>
									<div class="card-content">
										<div class="card-title-row">
											{#if event.poster}
												<img src={event.poster} alt={event.title} class="event-card-thumb" />
											{:else}
												<span class="event-card-domain">{event.domain || '📅'}</span>
											{/if}
											<div class="card-title-stack">
												<h4>{event.title}</h4>
												<div class="card-footer card-footer-inline">
													<span>{formatShortDate(event.date)}</span>
													<span class="meta-dot" aria-hidden="true">·</span>
													<span>{event.location?.name || event.venue || 'TBD'}</span>
												</div>
											</div>
										</div>
										{#if event.description}
											<p class="event-card-desc">{event.description}</p>
										{/if}
										<EventPocCall {event} compact />
									</div>
								</div>
							{:else}
								<div class="empty-state">
									<div class="empty-icon">🗓️</div>
									<p>No events found today.</p>
									<span>Check back later for new updates!</span>
								</div>
							{/each}
						</div>
					</section>

					<!-- Upcoming Events Section -->
					<section class="ui-section">
						<div class="section-title">
							<h3>Upcoming Events</h3>
							<span class="count-badge">{upcomingEvents.length}</span>
						</div>

						<div class="cards-grid">
							{#each visibleUpcomingEvents as event}
								<div class="card event-card" on:click={() => handleEventClick(event)}>
									<div class="card-content">
										<div class="card-title-row">
											{#if event.poster}
												<img src={event.poster} alt={event.title} class="event-card-thumb" />
											{:else}
												<span class="event-card-domain">{event.domain || '📅'}</span>
											{/if}
											<div class="card-title-stack">
												<h4>{event.title}</h4>
												<div class="card-footer card-footer-inline">
													<span>{formatShortDate(event.date)}</span>
													<span class="meta-dot" aria-hidden="true">·</span>
													<span>{event.location?.name || event.venue || 'TBD'}</span>
												</div>
											</div>
										</div>
										{#if event.description}
											<p class="event-card-desc">{event.description}</p>
										{/if}
										<EventPocCall {event} compact />
									</div>
								</div>
							{:else}
								<div class="empty-state">
									<div class="empty-icon">🗓️</div>
									<p>No upcoming events found.</p>
								</div>
							{/each}
						</div>

						{#if upcomingEvents.length > 5}
							<button class="view-all-btn" on:click={() => (showAllUpcoming = !showAllUpcoming)}>
								{showAllUpcoming ? 'Show Less Events' : 'View All Events'}
							</button>
						{/if}
					</section>

					<!-- Blocks Section -->
					<section class="ui-section">
						<div class="section-title">
							<h3>Campus Blocks</h3>
						</div>

						<div class="blocks-flex">
							{#each blocks as block}
								<button
									class="block-chip"
									class:exit-chip={block.isExit}
									on:click={() => handleBlockClick(block)}
								>
									<span class="chip-icon">{block.isExit ? '🚪' : '🏢'}</span>
									{block.name}
								</button>
							{/each}
						</div>
					</section>
				</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	:root {
		--primary: #6366f1;
		--primary-dark: #4f46e5;
		--accent: #f43f5e;
		--bg-glass: rgba(255, 255, 255, 0.85);
		--border-glass: rgba(255, 255, 255, 0.3);
		--text-main: #1e293b;
		--text-muted: #64748b;
	}

	.sidebar-container {
		position: fixed;
		z-index: 1000;
		background: var(--bg-glass);
		backdrop-filter: blur(20px);
		-webkit-backdrop-filter: blur(20px);
		border: 1px solid var(--border-glass);
		box-shadow: 0 20px 50px rgba(0, 0, 0, 0.1);
		transition: all 0.5s cubic-bezier(0.4, 0, 0.2, 1);

		/* Desktop Default */
		top: 20px;
		right: 20px;
		width: 380px;
		height: calc(100vh - 40px);
		border-radius: 24px;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	/* Sidebar Container States */
	.sidebar-container.minimized {
		/* Desktop Minimized (Floating Pill) */
		width: 140px;
		height: 48px;
		border-radius: 24px;
		padding: 0;
		cursor: pointer;
		right: 60px; /* Moved left to avoid overlapping Mapbox controls */
	}

	.sidebar-container.minimized .content-wrapper {
		display: none;
	}

	.sidebar-container.minimized .expand-pill {
		display: flex;
	}

	.expand-pill {
		display: none;
		align-items: center;
		justify-content: center;
		gap: 8px;
		width: 100%;
		height: 100%;
		border: none;
		background: transparent;
		color: var(--text-main);
		font-weight: 700;
		font-size: 14px;
		cursor: pointer;
	}

	/* Navigation Mode — container becomes an invisible shell for the trip sheet. */
	.sidebar-container.navigating {
		top: auto;
		bottom: 16px;
		right: 16px;
		left: auto;
		height: auto;
		width: 420px;
		max-width: calc(100vw - 32px);
		padding: 0;
		background: transparent;
		backdrop-filter: none;
		-webkit-backdrop-filter: none;
		border: none;
		box-shadow: none;
		overflow: visible; /* Prevent clipping of trip-sheet shadow/borders */
	}

	/* Walking Trip Sheet — the actual card */
	.trip-sheet {
		box-sizing: border-box;
		background: var(--bg-glass);
		backdrop-filter: blur(24px);
		-webkit-backdrop-filter: blur(24px);
		border: 1px solid var(--border-glass);
		border-radius: 24px;
		padding: 18px 18px 16px;
		box-shadow: 0 20px 60px rgba(0, 0, 0, 0.18);
		display: flex;
		flex-direction: column;
		gap: 14px;
		pointer-events: auto;
		animation: sheetSlideUp 0.35s cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes sheetSlideUp {
		from {
			opacity: 0;
			transform: translateY(24px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	.trip-instruction {
		display: flex;
		align-items: center;
		gap: 14px;
	}

	.trip-arrow {
		flex-shrink: 0;
		width: 52px;
		height: 52px;
		border-radius: 18px;
		background: linear-gradient(135deg, var(--primary), #8b5cf6);
		color: white;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 28px;
		font-weight: 800;
		line-height: 1;
		box-shadow: 0 8px 20px rgba(99, 102, 241, 0.35);
		animation: arrowNudge 1.8s ease-in-out infinite;
	}

	@keyframes arrowNudge {
		0%,
		100% {
			transform: translateY(0);
		}
		50% {
			transform: translateY(-3px);
		}
	}

	.trip-instruction-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.trip-instruction-verb {
		font-size: 17px;
		font-weight: 800;
		color: var(--text-main);
		line-height: 1.2;
	}

	.trip-instruction-to {
		font-size: 12px;
		color: var(--text-muted);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.4px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.trip-stats {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 10px 12px;
		background: rgba(255, 255, 255, 0.55);
		border: 1px solid rgba(0, 0, 0, 0.04);
		border-radius: 16px;
	}

	.trip-stat {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		min-width: 0;
	}

	.trip-stat-value {
		font-size: 17px;
		font-weight: 800;
		color: var(--text-main);
		line-height: 1.1;
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.trip-stat-label {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.5px;
		color: var(--text-muted);
		font-weight: 700;
	}

	.trip-stat-live {
		color: #16a34a;
	}

	.live-dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: #22c55e;
		box-shadow: 0 0 0 rgba(34, 197, 94, 0.6);
		animation: liveDotPulse 1.6s ease-out infinite;
	}

	@keyframes liveDotPulse {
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

	.trip-stat-divider {
		width: 1px;
		height: 24px;
		background: rgba(0, 0, 0, 0.08);
	}

	.trip-actions {
		display: flex;
		gap: 10px;
	}

	.trip-nav-row {
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}

	.route-block-notice {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		margin: 0 0 12px;
		padding: 10px 12px;
		border-radius: 12px;
		background: #fff7ed;
		border: 1px solid #fed7aa;
		color: #9a3412;
	}

	.route-block-notice .notice-icon {
		font-size: 18px;
		line-height: 1;
		flex-shrink: 0;
	}

	.route-block-notice .notice-copy {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.route-block-notice strong {
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	.route-block-notice span:last-child {
		font-size: 13px;
		line-height: 1.35;
	}

	.campus-blocks-alert {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		margin: 0 16px 12px;
		padding: 12px 14px;
		border-radius: 12px;
		background: #fff7ed;
		border: 1px solid #fed7aa;
		color: #9a3412;
	}

	.campus-blocks-alert .alert-icon {
		font-size: 18px;
		line-height: 1;
		flex-shrink: 0;
	}

	.campus-blocks-alert .alert-copy {
		min-width: 0;
	}

	.campus-blocks-alert strong {
		display: block;
		font-size: 13px;
		margin-bottom: 6px;
	}

	.campus-blocks-alert ul {
		margin: 0;
		padding-left: 18px;
		font-size: 13px;
		line-height: 1.4;
	}

	.campus-blocks-alert .block-reason {
		color: #c2410c;
	}

	.trip-spotlights {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding-top: 6px;
	}

	.spotlight-heading {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.8px;
		font-weight: 800;
		color: var(--text-muted);
	}

	.spotlight-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.spotlight-card {
		display: flex;
		gap: 12px;
		align-items: center;
		padding: 10px;
		border-radius: 18px;
		border: 1px solid rgba(255, 255, 255, 0.55);
		background: linear-gradient(135deg, rgba(255, 255, 255, 0.96), rgba(241, 245, 249, 0.92));
		box-shadow: 0 10px 24px rgba(15, 23, 42, 0.08);
		overflow: hidden;
	}

	.spotlight-art {
		width: 54px;
		height: 54px;
		border-radius: 16px;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		background: linear-gradient(135deg, #1d4ed8, #38bdf8);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
	}

	.spotlight-img {
		width: 54px;
		height: 54px;
		border-radius: 16px;
		object-fit: cover;
		flex-shrink: 0;
	}

	.spotlight-domain {
		font-size: 22px;
		line-height: 1;
	}

	.spotlight-copy {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.spotlight-title {
		font-size: 14px;
		font-weight: 800;
		color: var(--text-main);
		line-height: 1.25;
	}

	.spotlight-meta {
		margin-top: 4px;
		font-size: 11px;
		color: var(--text-muted);
		font-weight: 600;
	}

	.poster-dance .spotlight-art {
		background: linear-gradient(135deg, #be185d, #fb7185);
	}

	.poster-music .spotlight-art {
		background: linear-gradient(135deg, #7c3aed, #22c55e);
	}

	.poster-theatre .spotlight-art {
		background: linear-gradient(135deg, #f97316, #facc15);
	}

	.poster-tech .spotlight-art {
		background: linear-gradient(135deg, #0f766e, #0ea5e9);
	}

	.poster-generic .spotlight-art {
		background: linear-gradient(135deg, #0f172a, #64748b);
	}

	.trip-btn {
		flex: 1;
		min-height: 48px; /* Big touch target */
		border: none;
		border-radius: 16px;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		font-weight: 700;
		cursor: pointer;
		transition:
			transform 0.2s ease,
			filter 0.2s ease,
			box-shadow 0.2s ease;
		font-size: 15px;
		line-height: 1;
	}

	.recenter-inline {
		background: white;
		color: var(--primary);
		border: 1px solid rgba(99, 102, 241, 0.25);
		box-shadow: 0 4px 12px rgba(99, 102, 241, 0.1);
	}

	.stop-inline {
		background: linear-gradient(135deg, var(--accent), #ff5a79);
		color: white;
		box-shadow: 0 6px 16px rgba(244, 63, 94, 0.32);
	}

	.trip-btn:active {
		transform: scale(0.97);
	}

	.trip-btn:hover {
		filter: brightness(1.08);
	}

	.trip-btn .icon {
		font-size: 16px;
		opacity: 0.95;
	}

	/* Arrival Overlay */
	.arrival-overlay {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: rgba(0, 0, 0, 0.4);
		backdrop-filter: blur(8px);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 2000;
		padding: 20px;
	}

	.arrival-card {
		background: var(--bg-glass);
		border: 1px solid var(--border-glass);
		padding: 40px 30px;
		border-radius: 32px;
		text-align: center;
		max-width: 320px;
		width: 100%;
		box-shadow: 0 20px 50px rgba(0, 0, 0, 0.3);
		animation: cardEntry 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275);
	}

	@keyframes cardEntry {
		from {
			opacity: 0;
			transform: scale(0.8) translateY(20px);
		}
		to {
			opacity: 1;
			transform: scale(1) translateY(0);
		}
	}

	.arrival-icon {
		font-size: 64px;
		margin-bottom: 20px;
	}

	.arrival-card h2 {
		margin: 0 0 10px 0;
		color: var(--text-main);
		font-size: 24px;
	}

	.arrival-card p {
		margin: 0 0 30px 0;
		color: var(--text-main);
		opacity: 0.8;
	}

	.arrival-close-btn {
		width: 100%;
		height: 54px;
		background: var(--primary);
		color: white;
		border: none;
		border-radius: 18px;
		font-weight: 700;
		font-size: 16px;
		cursor: pointer;
		transition: all 0.2s;
	}

	.arrival-close-btn:hover {
		transform: scale(1.02);
		filter: brightness(1.1);
	}

	/* Sidebar Content Styles */
	.content-wrapper {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		padding: 24px;
		box-sizing: border-box;
	}

	.sidebar-header .header-main {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		margin-bottom: 24px;
		flex-shrink: 0;
	}

	.sidebar-header h2 {
		margin: 0;
		font-size: 24px;
		font-weight: 800;
		color: var(--text-main);
		background: linear-gradient(135deg, var(--primary), #8b5cf6);
		-webkit-background-clip: text;
		background-clip: text;
		-webkit-text-fill-color: transparent;
	}

	.collapse-btn {
		width: 32px;
		height: 32px;
		border-radius: 50%;
		border: none;
		background: rgba(0, 0, 0, 0.05);
		color: var(--text-muted);
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: all 0.2s;
	}

	.collapse-btn:hover {
		background: rgba(255, 59, 48, 0.1);
		color: var(--accent);
	}

	.sidebar-header p {
		margin: 4px 0 0 0;
		color: var(--text-muted);
		font-size: 14px;
	}

	.sections-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overflow-x: hidden;
		padding-right: 4px;
		-webkit-overflow-scrolling: touch;
		overscroll-behavior: contain;
	}

	.sections-scroll::-webkit-scrollbar {
		width: 4px;
	}

	.sections-scroll::-webkit-scrollbar-thumb {
		background: rgba(0, 0, 0, 0.1);
		border-radius: 10px;
	}

	.ui-section {
		margin-bottom: 32px;
	}

	.section-title {
		display: flex;
		align-items: center;
		gap: 12px;
		margin-bottom: 16px;
	}

	.section-title h3 {
		margin: 0;
		font-size: 18px;
		font-weight: 700;
		color: var(--text-main);
	}

	.count-badge {
		background: var(--primary);
		color: white;
		padding: 2px 8px;
		border-radius: 20px;
		font-size: 11px;
		font-weight: 700;
	}

	/* Cards Grid */
	.cards-grid {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.card {
		position: relative;
		background: white;
		border-radius: 18px;
		padding: 14px 14px 12px;
		border: 1px solid rgba(0, 0, 0, 0.06);
		transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
		cursor: pointer;
		display: block;
		width: 100%;
		box-sizing: border-box;
	}

	.event-card {
		background: #ffffff;
	}

	.card:hover {
		transform: translateY(-1px);
		box-shadow: 0 12px 28px rgba(0, 0, 0, 0.08);
		border-color: rgba(99, 102, 241, 0.35);
	}

	.card-content {
		width: 100%;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.card-tag {
		font-size: 10px;
		font-weight: 700;
		text-transform: uppercase;
		color: var(--primary);
		margin-bottom: 8px;
	}

	.card-title-row {
		display: flex;
		align-items: flex-start;
		gap: 12px;
	}

	.card-title-stack {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.event-card-domain {
		font-size: 22px;
		flex-shrink: 0;
		width: 42px;
		height: 42px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgba(99, 102, 241, 0.1);
		border-radius: 12px;
	}

	.event-card-thumb {
		width: 42px;
		height: 42px;
		border-radius: 12px;
		object-fit: cover;
		flex-shrink: 0;
	}

	.card h4 {
		margin: 0;
		font-size: 16px;
		font-weight: 800;
		color: #0f172a;
		line-height: 1.25;
		overflow-wrap: anywhere;
		word-break: break-word;
	}

	.event-card-desc {
		margin: 0;
		font-size: 13px;
		color: #475569;
		line-height: 1.4;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.spotlight-desc {
		font-size: 11px;
		color: var(--text-muted);
		line-height: 1.35;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.card p {
		margin: 0;
		font-size: 13px;
		color: var(--text-muted);
		line-height: 1.5;
	}

	.card-footer {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 10px;
		font-size: 12px;
		color: #64748b;
		font-weight: 600;
		line-height: 1.3;
	}

	.card-footer-inline {
		flex-wrap: nowrap;
		align-items: center;
		min-width: 0;
	}

	.card-footer-inline span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.card-footer-inline .meta-dot {
		flex-shrink: 0;
		opacity: 0.55;
	}

	.card-actions {
		display: flex;
		flex-wrap: wrap;
		margin-top: 0;
		max-width: 100%;
	}

	.go-btn {
		width: 44px;
		height: 44px;
		border: none;
		border-radius: 14px;
		background: linear-gradient(135deg, var(--primary), var(--primary-dark));
		color: white;
		font-weight: 700;
		box-shadow: 0 4px 12px rgba(99, 102, 241, 0.3);
		cursor: pointer;
		margin-left: 16px;
	}

	/* Blocks Flex */
	.blocks-flex {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.block-chip {
		background: white;
		border: 1px solid rgba(0, 0, 0, 0.05);
		padding: 8px 16px;
		border-radius: 12px;
		font-size: 13px;
		font-weight: 600;
		color: var(--text-main);
		cursor: pointer;
		display: flex;
		align-items: center;
		gap: 6px;
		transition: all 0.2s;
	}

	.block-chip:hover {
		background: var(--primary);
		color: white;
		transform: translateY(-2px);
	}

	.block-chip.exit-chip {
		border-color: rgba(14, 165, 233, 0.35);
		background: linear-gradient(135deg, rgba(14, 165, 233, 0.12), rgba(99, 102, 241, 0.1));
	}

	.block-chip.exit-chip:hover {
		background: linear-gradient(135deg, #0ea5e9, #6366f1);
		color: white;
	}

	/* Sheet Handle (Mobile) */
	.sheet-handle {
		display: none;
	}

	/* Mobile Adaptations (Bottom Sheet) */
	@media (max-width: 768px) {
		.sidebar-container {
			top: auto;
			right: 0;
			left: 0;
			bottom: 0;
			width: 100%;
			height: min(62dvh, calc(100dvh - 96px));
			max-height: calc(100dvh - 96px);
			border-radius: 24px 24px 0 0;
			transform: translateY(0);
			padding-bottom: env(safe-area-inset-bottom, 0px);
			box-sizing: border-box;
			background: rgba(248, 250, 252, 0.97);
		}

		.sidebar-container.minimized {
			transform: none;
			bottom: calc(16px + env(safe-area-inset-bottom, 0px));
			left: 16px;
			right: auto;
			width: 140px;
			height: 40px;
			max-height: none;
			border-radius: 20px;
			background: var(--bg-glass);
			box-shadow: 0 4px 15px rgba(0, 0, 0, 0.12);
		}

		.sidebar-container.minimized .expand-pill {
			display: flex;
			font-size: 11px;
		}

		.sidebar-container.minimized .content-wrapper {
			display: none;
		}

		.sidebar-container.navigating {
			bottom: max(12px, env(safe-area-inset-bottom, 0px));
			left: 12px;
			right: 12px;
			width: auto;
			max-width: none;
			transform: none;
			height: auto;
			max-height: none;
			overflow: visible;
			background: transparent;
		}

		.trip-sheet {
			flex-direction: column;
			align-items: stretch;
			padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px));
			border-radius: 16px;
			gap: 8px;
			max-width: 100%;
			box-sizing: border-box;
		}

		.trip-nav-row {
			flex-direction: row;
			align-items: center;
			justify-content: space-between;
			gap: 10px;
		}

		.route-block-notice {
			margin: 0;
			padding: 6px 8px;
			gap: 6px;
		}

		.route-block-notice strong {
			display: none;
		}

		.route-block-notice span:last-child {
			font-size: 11px;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.trip-hero {
			flex: 1;
			display: flex;
			align-items: center;
			gap: 10px;
			min-width: 0;
		}

		.trip-arrow {
			width: 36px;
			height: 36px;
			font-size: 20px;
			border-radius: 10px;
			flex-shrink: 0;
		}

		.trip-hero-text {
			display: flex;
			flex-direction: column;
			gap: 2px;
			min-width: 0;
		}

		.trip-hero-top {
			margin-bottom: 0;
			display: flex;
			align-items: center;
			gap: 4px;
		}

		.trip-distance,
		.trip-eta {
			font-size: 13px;
			font-weight: 700;
		}

		.trip-hero-sub {
			display: flex;
			flex-direction: column;
		}

		.trip-hero-instruction {
			font-size: 12px;
			font-weight: 600;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.trip-hero-to {
			display: none;
		}

		.trip-actions {
			display: flex;
			flex-direction: row;
			gap: 6px;
			margin-top: 0;
			width: auto;
			flex-shrink: 0;
		}

		.trip-btn {
			min-height: 36px;
			padding: 0 10px;
			font-size: 12px;
			border-radius: 10px;
			width: auto;
		}

		.trip-btn .btn-text {
			display: none;
		}

		.trip-btn .icon {
			margin: 0;
			font-size: 16px;
		}

		.trip-spotlights {
			display: none !important;
		}

		.sheet-handle {
			display: none;
		}

		.campus-blocks-alert {
			margin: 0 0 12px;
			flex-shrink: 0;
		}

		.content-wrapper {
			padding: 14px 14px calc(12px + env(safe-area-inset-bottom, 0px));
			height: 100%;
			min-height: 0;
		}

		.sidebar-header .header-main {
			margin-bottom: 12px;
		}

		.sidebar-header h2 {
			font-size: 20px;
		}

		.sidebar-header p {
			font-size: 12px;
		}

		.ui-section {
			margin-bottom: 22px;
		}

		.section-title {
			margin-bottom: 10px;
		}

		.section-title h3 {
			font-size: 15px;
		}

		.cards-grid {
			gap: 10px;
		}

		.card {
			padding: 12px;
			border-radius: 16px;
			box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
		}

		.card:hover {
			transform: none;
		}

		.card h4 {
			font-size: 16px;
			line-height: 1.3;
		}

		.event-card-desc {
			font-size: 13px;
			-webkit-line-clamp: 3;
			line-clamp: 3;
			color: #334155;
		}

		.card-footer {
			font-size: 12px;
		}

		.event-card-domain,
		.event-card-thumb {
			width: 44px;
			height: 44px;
		}

		.right-arrow {
			display: none;
		}
	}

	/* Loading Spinner */
	.loading-container {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		height: 200px;
		color: var(--text-muted);
	}

	.spinner {
		width: 40px;
		height: 40px;
		border: 4px solid rgba(0, 0, 0, 0.05);
		border-top: 4px solid var(--primary);
		border-radius: 50%;
		animation: spin 1s linear infinite;
		margin-bottom: 16px;
	}

	@keyframes spin {
		0% {
			transform: rotate(0deg);
		}
		100% {
			transform: rotate(360deg);
		}
	}

	.empty-state {
		text-align: center;
		color: var(--text-muted);
		padding: 40px 0;
		font-style: italic;
	}

	.right-arrow {
		font-size: 16px;
		color: var(--primary);
		font-weight: 700;
		margin-top: 8px;
		flex-shrink: 0;
		transition: transform 0.2s ease;
	}

	.card:hover .right-arrow {
		transform: translateX(4px);
	}

	.view-all-btn {
		width: 100%;
		padding: 12px;
		border: 1px dashed var(--primary);
		border-radius: 16px;
		background: rgba(99, 102, 241, 0.05);
		color: var(--primary);
		font-weight: 700;
		font-size: 14px;
		cursor: pointer;
		transition: all 0.3s ease;
		margin-top: 8px;
		text-align: center;
	}

	.view-all-btn:hover {
		background: rgba(99, 102, 241, 0.1);
		transform: translateY(-1px);
	}
</style>
