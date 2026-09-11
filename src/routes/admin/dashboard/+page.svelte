<script>
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import RouteBlockPreview from '$lib/components/RouteBlockPreview.svelte';
	import { getBlockPreview } from '$lib/route-blocks-catalog.js';
	import { userCanCreateEvents, userCanEditEvent, userCanManageRoutes } from '$lib/permissions.js';

	export let data;
	const currentUser = data?.user || {
		username: '',
		role: 'viewer',
		permissions: { manageRoutes: false, eventIds: [] }
	};

	$: canCreateEvents = userCanCreateEvents(currentUser);
	$: canManageRoutes = userCanManageRoutes(currentUser);
	$: canSeeEventsTab =
		currentUser.role === 'admin' || currentUser.role === 'editor' || currentUser.role === 'viewer';
	$: canSeeRoutesTab = canManageRoutes;

	let activeTab = 'events'; // 'events' | 'users' | 'routes'
	let events = [];
	let loading = true;
	let showAddForm = false;
	let editingEvent = null;
	let useCustomLocation = false;

	// Route blocks
	let routeBlocks = [];
	let blockableRoads = [];
	let blockableEntrances = [];
	let blockablePlaces = [];
	let loadingBlocks = false;
	let showBlockForm = false;
	let listPreviewBlockId = '';
	let blockForm = {
		type: 'road',
		targetId: '',
		reason: '',
		until: '',
		active: true
	};

	// Users State
	let users = [];
	let loadingUsers = false;
	let showAddUserForm = false;
	let editingUser = null;
	let userForm = {
		username: '',
		password: '',
		role: 'viewer',
		isActive: true,
		permissions: {
			manageRoutes: false,
			eventIds: []
		}
	};

	function canEditEventUi(event) {
		return userCanEditEvent(currentUser, event.id);
	}

	function toggleUserEventPermission(eventId, checked) {
		const ids = new Set(userForm.permissions.eventIds || []);
		if (checked) ids.add(eventId);
		else ids.delete(eventId);
		userForm.permissions.eventIds = [...ids];
	}

	// Predefined campus locations loaded dynamically
	let predefinedLocations = [];

	async function loadCampusLocations() {
		try {
			const res = await fetch('/map_main.geojson');
			if (res.ok) {
				const data = await res.json();
				const list = data.features
					.filter((f) => f.properties && f.properties.name)
					.map((f) => {
						let coords = null;
						const dest = f.properties.destination;
						if (dest) {
							try {
								const parsedDest = typeof dest === 'string' ? JSON.parse(dest) : dest;
								if (Array.isArray(parsedDest) && parsedDest.length >= 2) {
									coords = [Number(parsedDest[0]), Number(parsedDest[1])];
								}
							} catch (err) {}
						}
						if (!coords && f.geometry) {
							if (f.geometry.type === 'Point') {
								coords = f.geometry.coordinates;
							} else if (f.geometry.type === 'Polygon') {
								coords = f.geometry.coordinates[0][0].slice(0, 2);
							}
						}
						return {
							name: f.properties.name.trim(),
							coords: coords
						};
					})
					.filter((item) => item.coords !== null)
					.filter(
						(v, i, a) => a.findIndex((t) => t.name.toLowerCase() === v.name.toLowerCase()) === i
					)
					.sort((a, b) => a.name.localeCompare(b.name));

				predefinedLocations = list;
				filteredLocations = list;
			}
		} catch (err) {
			console.error('Error loading locations in dashboard:', err);
		}
	}

	let locationSearchQuery = '';
	let showDropdown = false;
	let filteredLocations = [];

	function filterLocations() {
		showDropdown = true;
		if (!locationSearchQuery) {
			filteredLocations = predefinedLocations;
		} else {
			const query = locationSearchQuery.toLowerCase();
			filteredLocations = predefinedLocations.filter((loc) =>
				loc.name.toLowerCase().includes(query)
			);
		}
	}

	// Form fields for events
	let formData = {
		title: '',
		description: '',
		date: '',
		time: '',
		locationName: '',
		coordinates: [],
		poster: '',
		facultyPocName: '',
		facultyPocPhone: '',
		studentPocName1: '',
		studentPocPhone1: '',
		studentPocName2: '',
		studentPocPhone2: ''
	};

	onMount(async () => {
		const tasks = [loadCampusLocations(), loadEvents()];
		if (canManageRoutes) tasks.push(loadRouteBlocks());
		if (currentUser.role === 'admin') tasks.push(loadUsers());
		await Promise.all(tasks);
		if (!canSeeEventsTab && canSeeRoutesTab) activeTab = 'routes';
	});

	async function loadRouteBlocks() {
		loadingBlocks = true;
		try {
			const res = await fetch('/api/route-blocks?catalog=1');
			if (res.ok) {
				const data = await res.json();
				routeBlocks = data.blocks || [];
				blockableRoads = data.roads || [];
				blockableEntrances = data.entrances || [];
				blockablePlaces = data.places || [];
			}
		} catch (err) {
			console.error('Error loading route blocks:', err);
		} finally {
			loadingBlocks = false;
		}
	}

	function showAddBlock() {
		blockForm = { type: 'road', targetId: '', reason: '', until: '', active: true };
		showBlockForm = true;
	}

	function resetBlockForm() {
		showBlockForm = false;
		blockForm = { type: 'road', targetId: '', reason: '', until: '', active: true };
	}

	$: blockTargetOptions =
		blockForm.type === 'road'
			? blockableRoads.map((r) => ({
					id: r.id,
					label: `${r.group}: ${r.label}`,
					group: r.group,
					rawLabel: r.label
				}))
			: blockForm.type === 'place'
				? blockablePlaces.map((p) => ({
						id: p.id,
						label: `${p.group}: ${p.label}`,
						group: p.group,
						rawLabel: p.label
					}))
				: blockableEntrances.map((e) => ({
						id: e.id,
						label: e.label,
						group: e.place || 'Entrances',
						rawLabel: e.label
					}));

	$: roadGroups = (() => {
		const map = new Map();
		for (const r of blockableRoads) {
			if (!map.has(r.group)) map.set(r.group, []);
			map.get(r.group).push(r);
		}
		return [...map.entries()];
	})();

	$: placeGroups = (() => {
		const map = new Map();
		for (const p of blockablePlaces) {
			if (!map.has(p.group)) map.set(p.group, []);
			map.get(p.group).push(p);
		}
		return [...map.entries()];
	})();

	$: listPreviewBlock = routeBlocks.find((b) => b.id === listPreviewBlockId) || null;
	$: listPreviewPayload = listPreviewBlock
		? getBlockPreview(listPreviewBlock.type, listPreviewBlock.targetId)
		: null;
	$: selectedPreview = getBlockPreview(blockForm.type, blockForm.targetId);

	function selectBlockTarget(type, targetId) {
		blockForm.type = type;
		blockForm.targetId = targetId;
	}

	async function handleBlockSubmit(e) {
		e.preventDefault();
		if (!blockForm.targetId) {
			alert('Select a road, entrance, or building to block');
			return;
		}
		const selected = blockTargetOptions.find((o) => o.id === blockForm.targetId);
		try {
			const res = await fetch('/api/route-blocks', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					type: blockForm.type,
					targetId: blockForm.targetId,
					label: selected?.label || blockForm.targetId,
					reason: blockForm.reason,
					until: blockForm.until || null,
					active: blockForm.active
				})
			});
			if (res.ok) {
				await loadRouteBlocks();
				resetBlockForm();
			} else {
				const err = await res.json();
				alert(err.error || 'Failed to create block');
			}
		} catch (err) {
			console.error(err);
			alert('Failed to create block');
		}
	}

	async function toggleBlockActive(block) {
		try {
			const res = await fetch(`/api/route-blocks/${block.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ active: !block.active })
			});
			if (res.ok) await loadRouteBlocks();
			else alert('Failed to update block');
		} catch (err) {
			console.error(err);
		}
	}

	async function deleteBlock(id) {
		if (!confirm('Remove this route block? Navigation will use this path again.')) return;
		try {
			const res = await fetch(`/api/route-blocks/${id}`, { method: 'DELETE' });
			if (res.ok) await loadRouteBlocks();
			else alert('Failed to delete block');
		} catch (err) {
			console.error(err);
		}
	}

	async function loadEvents() {
		loading = true;
		try {
			const res = await fetch('/api/events');
			if (res.ok) {
				events = await res.json();
			}
		} catch (error) {
			console.error('Error loading events:', error);
		} finally {
			loading = false;
		}
	}

	async function loadUsers() {
		if (currentUser.role !== 'admin') return;
		loadingUsers = true;
		try {
			const res = await fetch('/api/users');
			if (res.ok) {
				users = await res.json();
			}
		} catch (error) {
			console.error('Error loading users:', error);
		} finally {
			loadingUsers = false;
		}
	}

	async function handleLogout() {
		await fetch('/api/auth/logout', { method: 'POST' });
		goto('/admin');
	}

	function showAdd() {
		if (!canCreateEvents) return;
		resetForm();
		showAddForm = true;
		editingEvent = null;
	}

	function showEdit(event) {
		if (!canEditEventUi(event)) return;
		formData = {
			title: event.title,
			description: event.description || '',
			date: event.date || '',
			time: event.time || '',
			locationName: event.location?.name || event.venue || '',
			coordinates: event.location?.coordinates || [],
			poster: event.poster || '',
			facultyPocName: event.facultyPocName || '',
			facultyPocPhone: event.facultyPocPhone || '',
			studentPocName1: event.studentPocName1 || '',
			studentPocPhone1: event.studentPocPhone1 || '',
			studentPocName2: event.studentPocName2 || '',
			studentPocPhone2: event.studentPocPhone2 || ''
		};
		locationSearchQuery = event.location?.name || event.venue || '';
		editingEvent = event;
		showAddForm = true;
	}

	function resetForm() {
		formData = {
			title: '',
			description: '',
			date: '',
			time: '',
			locationName: '',
			coordinates: [],
			poster: '',
			facultyPocName: '',
			facultyPocPhone: '',
			studentPocName1: '',
			studentPocPhone1: '',
			studentPocName2: '',
			studentPocPhone2: ''
		};
		locationSearchQuery = '';
		useCustomLocation = false;
		showAddForm = false;
		editingEvent = null;
	}

	async function handleSubmit(e) {
		e.preventDefault();
		if (editingEvent && !canEditEventUi(editingEvent)) return;
		if (!editingEvent && !canCreateEvents) return;

		const eventData = {
			title: formData.title,
			description: formData.description,
			date: formData.date,
			time: formData.time,
			location: {
				name: formData.locationName,
				coordinates:
					formData.coordinates.length === 2
						? formData.coordinates
						: parseCoordinates(formData.coordinates)
			},
			poster: formData.poster || undefined,
			facultyPocName: formData.facultyPocName || undefined,
			facultyPocPhone: formData.facultyPocPhone || undefined,
			studentPocName1: formData.studentPocName1 || undefined,
			studentPocPhone1: formData.studentPocPhone1 || undefined,
			studentPocName2: formData.studentPocName2 || undefined,
			studentPocPhone2: formData.studentPocPhone2 || undefined
		};

		try {
			let res;
			if (editingEvent) {
				res = await fetch(`/api/events/${editingEvent.id}`, {
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(eventData)
				});
			} else {
				res = await fetch('/api/events', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(eventData)
				});
			}

			if (res.ok) {
				await loadEvents();
				resetForm();
			} else {
				const error = await res.json();
				alert(error.error || 'Failed to save event');
			}
		} catch (error) {
			console.error('Error saving event:', error);
			alert('Failed to save event');
		}
	}

	async function handleDelete(eventId) {
		if (currentUser.role === 'viewer') return;
		if (!confirm('Are you sure you want to delete this event?')) return;

		try {
			const res = await fetch(`/api/events/${eventId}`, {
				method: 'DELETE'
			});

			if (res.ok) {
				await loadEvents();
			} else {
				alert('Failed to delete event');
			}
		} catch (error) {
			console.error('Error deleting event:', error);
			alert('Failed to delete event');
		}
	}

	// User Actions
	function showAddUser() {
		resetUserForm();
		showAddUserForm = true;
	}

	function showEditUser(user) {
		userForm = {
			username: user.username,
			password: '',
			role: user.role,
			isActive: user.isActive,
			permissions: {
				manageRoutes: user.permissions?.manageRoutes === true,
				eventIds: [...(user.permissions?.eventIds || [])]
			}
		};
		editingUser = user;
		showAddUserForm = true;
	}

	function resetUserForm() {
		userForm = {
			username: '',
			password: '',
			role: 'viewer',
			isActive: true,
			permissions: {
				manageRoutes: false,
				eventIds: []
			}
		};
		showAddUserForm = false;
		editingUser = null;
	}

	async function handleUserSubmit(e) {
		e.preventDefault();
		try {
			let res;
			if (editingUser) {
				res = await fetch(`/api/users/${editingUser.username}`, {
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						role: userForm.role,
						isActive: userForm.isActive,
						password: userForm.password || undefined,
						permissions: userForm.permissions
					})
				});
			} else {
				res = await fetch('/api/users', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(userForm)
				});
			}

			if (res.ok) {
				await loadUsers();
				resetUserForm();
			} else {
				const err = await res.json();
				alert(err.error || 'Failed to save user');
			}
		} catch (err) {
			console.error('Error saving user:', err);
			alert('Failed to save user');
		}
	}

	async function handleUserDelete(username) {
		if (username === currentUser.username) {
			alert('Cannot delete yourself.');
			return;
		}
		if (!confirm(`Delete user "${username}"?`)) return;

		try {
			const res = await fetch(`/api/users/${username}`, { method: 'DELETE' });
			if (res.ok) {
				await loadUsers();
			} else {
				const err = await res.json();
				alert(err.error || 'Failed to delete user');
			}
		} catch (err) {
			console.error('Error deleting user:', err);
		}
	}

	function parseCoordinates(input) {
		if (Array.isArray(input)) return input;
		const parts = String(input)
			.split(',')
			.map((s) => parseFloat(s.trim()));
		return parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1]) ? parts : [];
	}

	function coordsToString(coords) {
		return Array.isArray(coords) && coords.length === 2 ? `${coords[0]}, ${coords[1]}` : '';
	}

	function selectLocation(location) {
		formData.locationName = location.name;
		formData.coordinates = location.coords;
		locationSearchQuery = location.name;
		useCustomLocation = false;
		showDropdown = false;
	}
</script>

<svelte:head>
	<title>Admin Dashboard - Christ Map Navigator</title>
</svelte:head>

<div class="dashboard">
	<header class="header">
		<div class="header-content">
			<h1>Dashboard ({currentUser.role === 'admin' ? 'Super Admin' : currentUser.role})</h1>
			<div class="header-actions">
				<a href="/" class="btn btn-secondary">View Map</a>
				<button on:click={handleLogout} class="btn btn-secondary">Logout</button>
			</div>
		</div>
	</header>

	<main class="main-content">
		{#if canSeeEventsTab || canSeeRoutesTab || currentUser.role === 'admin'}
			<div class="tab-navigation">
				{#if canSeeEventsTab}
					<button
						class="tab-btn"
						class:active={activeTab === 'events'}
						on:click={() => (activeTab = 'events')}
					>
						📅 Events
					</button>
				{/if}
				{#if canSeeRoutesTab}
					<button
						class="tab-btn"
						class:active={activeTab === 'routes'}
						on:click={() => {
							activeTab = 'routes';
							loadRouteBlocks();
						}}
					>
						🚧 Route Blocks
					</button>
				{/if}
				{#if currentUser.role === 'admin'}
					<button
						class="tab-btn"
						class:active={activeTab === 'users'}
						on:click={() => {
							activeTab = 'users';
							loadUsers();
						}}
					>
						👥 User Management
					</button>
				{/if}
			</div>
		{/if}

		{#if activeTab === 'events' && canSeeEventsTab}
			<div class="tab-pane">
				<div class="controls">
					{#if canCreateEvents}
						<button on:click={showAdd} class="btn btn-primary">+ Add Event</button>
					{/if}
				</div>

				{#if loading}
					<div class="loading">Loading events...</div>
				{:else if showAddForm && (canCreateEvents || editingEvent)}
					<div class="form-card">
						<h2>{editingEvent ? 'Edit Event' : 'Add New Event'}</h2>
						<form on:submit={handleSubmit}>
							<div class="form-row">
								<div class="form-group">
									<label for="title">Event Title *</label>
									<input
										id="title"
										type="text"
										bind:value={formData.title}
										placeholder="e.g., Nexus Event"
										required
									/>
								</div>
							</div>

							<div class="form-row">
								<div class="form-group">
									<label for="description">Description</label>
									<textarea
										id="description"
										bind:value={formData.description}
										placeholder="Event description..."
										rows="3"
									></textarea>
								</div>
							</div>

							<div class="form-row">
								<div class="form-group">
									<label for="date">Date</label>
									<input id="date" type="date" bind:value={formData.date} />
								</div>

								<div class="form-group">
									<label for="time">Time</label>
									<input id="time" type="time" bind:value={formData.time} />
								</div>
							</div>

							<div class="form-row">
								<div class="form-group full-width">
									<label for="locationSearch">Location *</label>
									<div class="autocomplete-container">
										<input
											id="locationSearch"
											type="text"
											bind:value={locationSearchQuery}
											placeholder="Search location (e.g. Block 1, Chapel...)"
											on:focus={() => (showDropdown = true)}
											on:blur={() => setTimeout(() => (showDropdown = false), 200)}
											on:input={filterLocations}
											required={!useCustomLocation}
											disabled={useCustomLocation}
										/>

										{#if showDropdown && filteredLocations.length > 0 && !useCustomLocation}
											<ul class="autocomplete-dropdown">
												{#each filteredLocations as location}
													<li on:click={() => selectLocation(location)}>
														📍 {location.name}
													</li>
												{/each}
											</ul>
										{/if}
									</div>

									<div style="margin-top: 10px;">
										<label
											style="display: flex; align-items: center; gap: 8px; font-weight: normal; cursor: pointer; font-size: 13px; color: #4a5568;"
										>
											<input
												type="checkbox"
												bind:checked={useCustomLocation}
												on:change={() => {
													if (useCustomLocation) {
														formData.locationName = '';
														formData.coordinates = [];
														locationSearchQuery = '';
													} else {
														formData.locationName = '';
														formData.coordinates = [];
													}
												}}
											/>
											Use Custom Coordinates
										</label>
									</div>

									{#if useCustomLocation}
										<div class="custom-location-inputs" style="margin-top: 10px;">
											<div class="form-group">
												<label for="customLocationName">Custom Location Name *</label>
												<input
													id="customLocationName"
													type="text"
													bind:value={formData.locationName}
													placeholder="e.g., Special Event Hall"
													required={useCustomLocation}
												/>
											</div>
											<div class="form-group" style="margin-top: 10px;">
												<label for="customCoordinates">Coordinates (longitude, latitude) *</label>
												<input
													id="customCoordinates"
													type="text"
													value={coordsToString(formData.coordinates)}
													on:input={(e) => (formData.coordinates = e.target.value)}
													placeholder="e.g., 77.43716, 12.86190"
													required={useCustomLocation}
												/>
											</div>
										</div>
									{/if}

									{#if formData.locationName && !useCustomLocation}
										<div
											class="selected-location"
											style="margin-top: 10px; color: #38a169; font-weight: 600;"
										>
											✅ Selected: <strong>{formData.locationName}</strong>
										</div>
									{/if}
								</div>
							</div>

							<div class="form-row">
								<div class="form-group full-width">
									<label for="poster">Poster Image URL (optional)</label>
									<input
										id="poster"
										type="text"
										bind:value={formData.poster}
										placeholder="https://example.com/poster.jpg"
									/>
									<small>Leave empty to auto-generate a poster from event details</small>
								</div>
							</div>

							<div class="form-row">
								<div class="form-group">
									<label for="facultyPocName">Faculty POC Name</label>
									<input
										id="facultyPocName"
										type="text"
										bind:value={formData.facultyPocName}
										placeholder="Faculty contact name"
									/>
								</div>
								<div class="form-group">
									<label for="facultyPocPhone">Faculty POC Phone</label>
									<input
										id="facultyPocPhone"
										type="tel"
										bind:value={formData.facultyPocPhone}
										placeholder="+91 98765 43210"
									/>
								</div>
							</div>

							<div class="form-row">
								<div class="form-group">
									<label for="studentPocName1">Student POC 1 Name</label>
									<input
										id="studentPocName1"
										type="text"
										bind:value={formData.studentPocName1}
										placeholder="Student contact name"
									/>
								</div>
								<div class="form-group">
									<label for="studentPocPhone1">Student POC 1 Phone</label>
									<input
										id="studentPocPhone1"
										type="tel"
										bind:value={formData.studentPocPhone1}
										placeholder="+91 98765 43210"
									/>
								</div>
							</div>

							<div class="form-row">
								<div class="form-group">
									<label for="studentPocName2">Student POC 2 Name</label>
									<input
										id="studentPocName2"
										type="text"
										bind:value={formData.studentPocName2}
										placeholder="Student contact name"
									/>
								</div>
								<div class="form-group">
									<label for="studentPocPhone2">Student POC 2 Phone</label>
									<input
										id="studentPocPhone2"
										type="tel"
										bind:value={formData.studentPocPhone2}
										placeholder="+91 98765 43210"
									/>
								</div>
							</div>

							<div class="form-actions">
								<button type="button" on:click={resetForm} class="btn btn-secondary">Cancel</button>
								<button type="submit" class="btn btn-primary">
									{editingEvent ? 'Update Event' : 'Create Event'}
								</button>
							</div>
						</form>
					</div>
				{/if}

				<div class="events-list">
					<h2>All Events ({events.length})</h2>

					{#if events.length === 0}
						<div class="empty-state">
							<p>No events found. Create your first event!</p>
						</div>
					{:else}
						<div class="events-grid">
							{#each events as event}
								<div class="event-card">
									<div class="event-header">
										<h3>{event.title}</h3>
										{#if canEditEventUi(event) || canCreateEvents}
											<div class="event-actions">
												{#if canEditEventUi(event)}
													<button on:click={() => showEdit(event)} class="icon-btn" title="Edit">
														✏️
													</button>
												{/if}
												{#if canCreateEvents}
													<button
														on:click={() => handleDelete(event.id)}
														class="icon-btn"
														title="Delete"
													>
														🗑️
													</button>
												{/if}
											</div>
										{/if}
									</div>

									{#if event.description}
										<p class="event-description">{event.description}</p>
									{/if}

									<div class="event-meta">
										{#if event.date}
											<div class="meta-item">📅 {event.date}</div>
										{/if}
										{#if event.time}
											<div class="meta-item">🕐 {event.time}</div>
										{/if}
										{#if event.location?.name || event.venue}
											<div class="meta-item">📍 {event.location?.name || event.venue}</div>
										{/if}
										{#if event.pocName || event.pocPhone}
											<div class="meta-item">
												📞 {event.pocName || 'POC'}{event.pocPhone ? ` · ${event.pocPhone}` : ''}
											</div>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</div>
		{:else if activeTab === 'routes' && canSeeRoutesTab}
			<div class="tab-pane">
				<div class="controls">
					{#if canManageRoutes}
						<button on:click={showAddBlock} class="btn btn-primary"
							>+ Block Road / Entrance / Building</button
						>
					{/if}
				</div>

				<p class="routes-hint">
					Blocked roads are removed from outdoor walking routes. Blocked entrances force the other
					door (e.g. Block 4 main-road vs Block-3-side). Blocked buildings disable navigation to
					that block and its rooms. Changes apply to the map within ~30 seconds.
				</p>

				{#if showBlockForm}
					<div class="form-card block-form-card">
						<h2>Block a route</h2>
						<p class="block-form-lead">
							Pick what to close, then confirm on the map preview — red is what walkers will avoid.
						</p>

						<div class="block-form-layout">
							<form class="block-form-fields" on:submit={handleBlockSubmit}>
								<div class="form-group">
									<label>Type</label>
									<div class="type-toggle">
										<button
											type="button"
											class="type-chip"
											class:active={blockForm.type === 'road'}
											on:click={() => {
												blockForm.type = 'road';
												blockForm.targetId = '';
											}}
										>
											🛣 Road / walkway
										</button>
										<button
											type="button"
											class="type-chip"
											class:active={blockForm.type === 'entrance'}
											on:click={() => {
												blockForm.type = 'entrance';
												blockForm.targetId = '';
											}}
										>
											🚪 Entrance
										</button>
										<button
											type="button"
											class="type-chip"
											class:active={blockForm.type === 'place'}
											on:click={() => {
												blockForm.type = 'place';
												blockForm.targetId = '';
											}}
										>
											🏢 Building / block
										</button>
									</div>
								</div>

								{#if blockForm.type === 'road'}
									<div class="form-group">
										<label>Choose a road</label>
										<div class="target-picker">
											{#each roadGroups as [group, roads]}
												<div class="picker-group">
													<div class="picker-group-title">{group}</div>
													{#each roads as road}
														<button
															type="button"
															class="picker-item"
															class:selected={blockForm.targetId === road.id}
															on:click={() => selectBlockTarget('road', road.id)}
														>
															<span class="picker-item-label">{road.label}</span>
															{#if blockForm.targetId === road.id}
																<span class="picker-check">Shown on map →</span>
															{/if}
														</button>
													{/each}
												</div>
											{/each}
										</div>
									</div>
								{:else if blockForm.type === 'place'}
									<div class="form-group">
										<label>Choose a building / block</label>
										<div class="target-picker">
											{#each placeGroups as [group, places]}
												<div class="picker-group">
													<div class="picker-group-title">{group}</div>
													{#each places as place}
														<button
															type="button"
															class="picker-item"
															class:selected={blockForm.targetId === place.id}
															on:click={() => selectBlockTarget('place', place.id)}
														>
															<span class="picker-item-label">{place.label}</span>
															{#if blockForm.targetId === place.id}
																<span class="picker-check">Shown on map →</span>
															{/if}
														</button>
													{/each}
												</div>
											{/each}
										</div>
										{#if blockForm.targetId}
											<p class="picker-hint">
												Navigation to this block and its rooms will be disabled.
											</p>
										{/if}
									</div>
								{:else}
									<div class="form-group">
										<label for="blockTargetEntrance">Choose an entrance</label>
										<select
											id="blockTargetEntrance"
											class="select-field"
											bind:value={blockForm.targetId}
											required
										>
											<option value="">Select entrance…</option>
											{#each blockableEntrances as ent}
												<option value={ent.id}>{ent.label}</option>
											{/each}
										</select>
										{#if blockForm.targetId}
											<p class="picker-hint">
												Map highlights the door in red. Green markers = still open.
											</p>
										{/if}
									</div>
								{/if}

								<div class="form-row">
									<div class="form-group">
										<label for="blockReason">Reason</label>
										<input
											id="blockReason"
											type="text"
											bind:value={blockForm.reason}
											placeholder="e.g. Construction / event cordon"
										/>
									</div>
									<div class="form-group">
										<label for="blockUntil">Until (optional)</label>
										<input id="blockUntil" type="date" bind:value={blockForm.until} />
									</div>
								</div>

								{#if selectedPreview}
									<div class="selection-summary" role="status">
										<strong>You are blocking:</strong>
										<span>{selectedPreview.label}</span>
										<small>{selectedPreview.description}</small>
									</div>
								{/if}

								<div class="form-actions">
									<button type="button" class="btn btn-secondary" on:click={resetBlockForm}
										>Cancel</button
									>
									<button type="submit" class="btn btn-primary" disabled={!blockForm.targetId}>
										Save block
									</button>
								</div>
							</form>

							<div class="block-preview-pane">
								<RouteBlockPreview type={blockForm.type} targetId={blockForm.targetId} />
							</div>
						</div>
					</div>
				{/if}

				{#if loadingBlocks}
					<div class="loading">Loading route blocks...</div>
				{:else}
					<div class="events-list">
						<h2>Active & scheduled blocks ({routeBlocks.length})</h2>
						{#if routeBlocks.length === 0}
							<div class="empty-state">
								<p>No roads, entrances, or buildings blocked. All outdoor paths are open.</p>
							</div>
						{:else}
							<div class="blocks-with-preview">
								<div class="events-grid blocks-grid">
									{#each routeBlocks as block}
										{@const cardPreview = getBlockPreview(block.type, block.targetId)}
										<div
											class="event-card block-card"
											class:block-inactive={block.active === false}
											class:selected={listPreviewBlockId === block.id}
											role="button"
											tabindex="0"
											on:click={() =>
												(listPreviewBlockId = listPreviewBlockId === block.id ? '' : block.id)}
											on:keydown={(e) => {
												if (e.key === 'Enter' || e.key === ' ') {
													e.preventDefault();
													listPreviewBlockId = listPreviewBlockId === block.id ? '' : block.id;
												}
											}}
										>
											<div class="event-header">
												<h3>
													{block.type === 'road' ? '🛣' : block.type === 'place' ? '🏢' : '🚪'}
													{block.label || block.targetId}
												</h3>
												<div class="event-actions">
													<button
														type="button"
														class="icon-btn"
														title={block.active === false ? 'Enable' : 'Disable'}
														on:click|stopPropagation={() => toggleBlockActive(block)}
													>
														{block.active === false ? '▶️' : '⏸'}
													</button>
													<button
														type="button"
														class="icon-btn"
														title="Delete"
														on:click|stopPropagation={() => deleteBlock(block.id)}
													>
														🗑️
													</button>
												</div>
											</div>
											{#if cardPreview}
												<p class="block-card-desc">{cardPreview.description}</p>
												<span class="view-map-hint">
													{listPreviewBlockId === block.id ? 'Hide map' : 'Click to show on map'}
												</span>
											{/if}
											<div class="event-meta">
												<div class="meta-item">
													<span class="status-pill" class:on={block.active !== false}>
														{block.active === false ? 'Disabled' : 'Active'}
													</span>
												</div>
												{#if block.reason}
													<div class="meta-item">📝 {block.reason}</div>
												{/if}
												{#if block.until}
													<div class="meta-item">📅 until {block.until}</div>
												{/if}
											</div>
										</div>
									{/each}
								</div>
								{#if listPreviewBlock && listPreviewPayload}
									<div class="list-preview-pane">
										<RouteBlockPreview
											type={listPreviewBlock.type}
											targetId={listPreviewBlock.targetId}
										/>
									</div>
								{/if}
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{:else if activeTab === 'users' && currentUser.role === 'admin'}
			<div class="tab-pane">
				<div class="controls">
					<button on:click={showAddUser} class="btn btn-primary">+ Add Account</button>
				</div>

				{#if showAddUserForm}
					<div class="form-card">
						<h2>{editingUser ? 'Edit User' : 'Create New User'}</h2>
						<form on:submit={handleUserSubmit}>
							<div class="form-row">
								<div class="form-group">
									<label for="username">Username *</label>
									<input
										id="username"
										type="text"
										bind:value={userForm.username}
										placeholder="username"
										disabled={!!editingUser}
										required
									/>
								</div>

								<div class="form-group">
									<label for="password"
										>Password {editingUser ? '(leave blank to keep current)' : '*'}</label
									>
									<input
										id="password"
										type="password"
										bind:value={userForm.password}
										placeholder="••••••••"
										required={!editingUser}
									/>
								</div>
							</div>

							<div class="form-row">
								<div class="form-group">
									<label for="role">Role *</label>
									<select id="role" bind:value={userForm.role} class="select-field">
										<option value="admin">Admin (Full Control)</option>
										<option value="editor">Editor (Edit Events)</option>
										<option value="viewer">Viewer (Read-Only)</option>
									</select>
								</div>

								<div class="form-group checkbox-group">
									<label for="isActive">
										<input id="isActive" type="checkbox" bind:checked={userForm.isActive} />
										Active Account (Allow sign-in)
									</label>
								</div>
							</div>

							{#if userForm.role === 'editor'}
								<div class="form-group checkbox-group">
									<label for="manageRoutes">
										<input
											id="manageRoutes"
											type="checkbox"
											bind:checked={userForm.permissions.manageRoutes}
										/>
										Can block / open campus routes
									</label>
								</div>

								<div class="form-group">
									<label>Allowed events to edit</label>
									<div class="event-permission-picker">
										{#each events as event}
											<label class="permission-event-item">
												<input
													type="checkbox"
													checked={userForm.permissions.eventIds.includes(event.id)}
													on:change={(e) =>
														toggleUserEventPermission(event.id, e.currentTarget.checked)}
												/>
												<span>{event.title}</span>
											</label>
										{:else}
											<p class="picker-hint">Create events first, then assign edit access.</p>
										{/each}
									</div>
								</div>
							{/if}

							<div class="form-actions">
								<button type="button" on:click={resetUserForm} class="btn btn-secondary"
									>Cancel</button
								>
								<button type="submit" class="btn btn-primary">
									{editingUser ? 'Update User' : 'Create User'}
								</button>
							</div>
						</form>
					</div>
				{/if}

				<div class="users-list">
					<h2>System Users ({users.length})</h2>

					{#if loadingUsers}
						<div class="loading">Loading accounts...</div>
					{:else}
						<div class="table-container users-table-wrap">
							<table class="users-table">
								<thead>
									<tr>
										<th>Username</th>
										<th>Role</th>
										<th>Status</th>
										<th>Created At</th>
										<th>Actions</th>
									</tr>
								</thead>
								<tbody>
									{#each users as user}
										<tr>
											<td><strong>{user.username}</strong></td>
											<td>
												<span class="role-badge role-{user.role}">{user.role}</span>
											</td>
											<td>
												<span class="status-badge" class:active={user.isActive}>
													{user.isActive ? 'Active' : 'Inactive'}
												</span>
											</td>
											<td
												>{user.createdAt
													? new Date(user.createdAt).toLocaleDateString()
													: 'N/A'}</td
											>
											<td>
												<div class="user-row-actions">
													<button on:click={() => showEditUser(user)} class="icon-btn" title="Edit">
														✏️
													</button>
													{#if user.username !== currentUser.username}
														<button
															on:click={() => handleUserDelete(user.username)}
															class="icon-btn"
															title="Delete"
														>
															🗑️
														</button>
													{/if}
												</div>
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>

						<div class="users-mobile-cards">
							{#each users as user}
								<div class="user-mobile-card">
									<div class="user-mobile-top">
										<strong>{user.username}</strong>
										<span class="role-badge role-{user.role}">{user.role}</span>
									</div>
									<div class="user-mobile-meta">
										<span class="status-badge" class:active={user.isActive}>
											{user.isActive ? 'Active' : 'Inactive'}
										</span>
										<span
											>{user.createdAt
												? new Date(user.createdAt).toLocaleDateString()
												: 'N/A'}</span
										>
									</div>
									<div class="user-row-actions">
										<button on:click={() => showEditUser(user)} class="icon-btn" title="Edit">
											✏️
										</button>
										{#if user.username !== currentUser.username}
											<button
												on:click={() => handleUserDelete(user.username)}
												class="icon-btn"
												title="Delete"
											>
												🗑️
											</button>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</div>
		{/if}
	</main>
</div>

<style>
	:global(body) {
		margin: 0;
		background: #f7fafc;
		font-family:
			-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
		overflow-x: hidden;
	}

	.dashboard {
		min-height: 100vh;
		min-height: 100dvh;
		overflow-x: hidden;
	}

	.header {
		background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
		color: white;
		padding: 20px 24px;
		padding-top: calc(20px + env(safe-area-inset-top, 0px));
		box-shadow: 0 4px 15px rgba(102, 126, 234, 0.2);
	}

	.header-content {
		max-width: 1200px;
		margin: 0 auto;
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.header h1 {
		margin: 0;
		font-size: 24px;
		font-weight: 700;
	}

	.header-actions {
		display: flex;
		gap: 12px;
	}

	.main-content {
		max-width: 1200px;
		margin: 0 auto;
		padding: 24px;
		padding-bottom: calc(24px + env(safe-area-inset-bottom, 0px));
		box-sizing: border-box;
	}

	.tab-navigation {
		display: flex;
		gap: 12px;
		margin-bottom: 24px;
		border-bottom: 2px solid #e2e8f0;
		padding-bottom: 12px;
	}

	.tab-btn {
		background: transparent;
		border: none;
		font-size: 16px;
		font-weight: 600;
		color: #718096;
		padding: 8px 16px;
		cursor: pointer;
		border-radius: 8px;
		transition: all 0.2s;
	}

	.tab-btn.active,
	.tab-btn:hover {
		color: #667eea;
		background: rgba(102, 126, 234, 0.1);
	}

	.controls {
		margin-bottom: 24px;
	}

	.btn {
		padding: 10px 20px;
		border: none;
		border-radius: 8px;
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.2s;
		text-decoration: none;
		display: inline-block;
	}

	.btn-primary {
		background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
		color: white;
		box-shadow: 0 4px 12px rgba(102, 126, 234, 0.3);
	}

	.btn-primary:hover {
		transform: translateY(-2px);
		box-shadow: 0 6px 20px rgba(102, 126, 234, 0.4);
	}

	.btn-secondary {
		background: white;
		color: #667eea;
		border: 2px solid #667eea;
	}

	.btn-secondary:hover {
		background: #f7fafc;
	}

	.form-card {
		background: white;
		border-radius: 12px;
		padding: 24px;
		box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05);
		margin-bottom: 32px;
		border: 1px solid #e2e8f0;
	}

	.form-card h2 {
		margin: 0 0 20px 0;
		font-size: 20px;
		color: #1a202c;
	}

	.form-row {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
		gap: 16px;
		margin-bottom: 16px;
	}

	.form-group {
		display: flex;
		flex-direction: column;
	}

	.form-group label {
		font-size: 13px;
		font-weight: 600;
		color: #4a5568;
		margin-bottom: 8px;
	}

	.form-group input,
	.form-group textarea,
	.select-field {
		padding: 10px 14px;
		border: 2px solid #e2e8f0;
		border-radius: 8px;
		font-size: 14px;
		transition: all 0.2s;
		font-family: inherit;
		box-sizing: border-box;
	}

	.form-group input:focus,
	.form-group textarea:focus,
	.select-field:focus {
		outline: none;
		border-color: #667eea;
		box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.1);
	}

	.checkbox-group label {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 14px;
		cursor: pointer;
		margin-top: 24px;
	}

	.form-actions {
		display: flex;
		justify-content: flex-end;
		gap: 12px;
		margin-top: 24px;
	}

	.routes-hint {
		color: #64748b;
		font-size: 14px;
		margin: 0 0 16px;
		line-height: 1.45;
		max-width: 720px;
	}

	.block-form-card {
		max-width: none;
	}

	.block-form-lead {
		margin: -4px 0 18px;
		color: #64748b;
		font-size: 14px;
	}

	.block-form-layout {
		display: grid;
		grid-template-columns: minmax(280px, 1fr) minmax(320px, 1.1fr);
		gap: 20px;
		align-items: start;
	}

	@media (max-width: 960px) {
		.block-form-layout {
			grid-template-columns: 1fr;
		}
	}

	.block-preview-pane {
		position: sticky;
		top: 16px;
	}

	.type-toggle {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.type-chip {
		border: 2px solid #e2e8f0;
		background: #fff;
		border-radius: 999px;
		padding: 8px 14px;
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
		color: #475569;
	}

	.type-chip.active {
		border-color: #c2410c;
		background: #fff7ed;
		color: #9a3412;
	}

	.target-picker {
		max-height: 280px;
		overflow: auto;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		background: #f8fafc;
	}

	.picker-group + .picker-group {
		border-top: 1px solid #e2e8f0;
	}

	.picker-group-title {
		font-size: 11px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #64748b;
		padding: 10px 12px 4px;
	}

	.picker-item {
		width: 100%;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		text-align: left;
		border: none;
		background: transparent;
		padding: 10px 12px;
		cursor: pointer;
		font-size: 13px;
		color: #1e293b;
	}

	.picker-item:hover {
		background: #fff;
	}

	.picker-item.selected {
		background: #fff7ed;
		box-shadow: inset 3px 0 0 #ea580c;
		font-weight: 600;
	}

	.picker-check {
		font-size: 11px;
		color: #c2410c;
		white-space: nowrap;
	}

	.picker-hint {
		margin: 8px 0 0;
		font-size: 12px;
		color: #64748b;
	}

	.event-permission-picker {
		max-height: 220px;
		overflow: auto;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		background: #f8fafc;
		padding: 8px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.permission-event-item {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border-radius: 8px;
		font-size: 13px;
		color: #1e293b;
		cursor: pointer;
	}

	.permission-event-item:hover {
		background: #fff;
	}

	.selection-summary {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 12px 14px;
		border-radius: 10px;
		background: #fef2f2;
		border: 1px solid #fecaca;
		margin-top: 8px;
		color: #7f1d1d;
		font-size: 14px;
	}

	.selection-summary small {
		color: #9f1239;
		font-size: 12px;
	}

	.blocks-grid {
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
	}

	.blocks-with-preview {
		display: grid;
		grid-template-columns: 1fr minmax(300px, 380px);
		gap: 20px;
		align-items: start;
	}

	@media (max-width: 960px) {
		.blocks-with-preview {
			grid-template-columns: 1fr;
		}
	}

	.list-preview-pane {
		position: sticky;
		top: 16px;
	}

	.block-card {
		cursor: pointer;
		text-align: left;
		font: inherit;
		width: 100%;
	}

	.block-card.selected {
		border-color: #fb923c;
		box-shadow: 0 0 0 2px rgba(234, 88, 12, 0.2);
	}

	.block-card-desc {
		margin: 0 0 8px;
		font-size: 13px;
		color: #64748b;
		line-height: 1.4;
	}

	.view-map-hint {
		display: block;
		font-size: 12px;
		font-weight: 600;
		color: #ea580c;
		margin-bottom: 10px;
	}

	.block-inactive {
		opacity: 0.55;
	}

	.status-pill {
		display: inline-block;
		padding: 2px 10px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 700;
		background: #fee2e2;
		color: #b91c1c;
	}

	.status-pill.on {
		background: #dcfce7;
		color: #15803d;
	}

	.events-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
		gap: 20px;
		margin-top: 20px;
	}

	.event-card {
		background: white;
		border-radius: 12px;
		padding: 20px;
		box-shadow: 0 4px 15px rgba(0, 0, 0, 0.03);
		border: 1px solid #e2e8f0;
		transition: all 0.2s;
	}

	.event-card:hover {
		transform: translateY(-4px);
		box-shadow: 0 8px 25px rgba(0, 0, 0, 0.06);
	}

	.event-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		margin-bottom: 12px;
	}

	.event-header h3 {
		margin: 0;
		font-size: 18px;
		color: #1a202c;
		font-weight: 700;
	}

	.event-actions,
	.user-row-actions {
		display: flex;
		gap: 6px;
	}

	.icon-btn {
		background: #f7fafc;
		border: 1px solid #e2e8f0;
		border-radius: 6px;
		width: 32px;
		height: 32px;
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: all 0.2s;
	}

	.icon-btn:hover {
		background: #e2e8f0;
	}

	.event-description {
		color: #4a5568;
		font-size: 14px;
		line-height: 1.5;
		margin: 0 0 16px 0;
	}

	.event-meta {
		display: flex;
		flex-direction: column;
		gap: 8px;
		border-top: 1px solid #edf2f7;
		padding-top: 12px;
	}

	.meta-item {
		font-size: 13px;
		color: #718096;
		font-weight: 500;
	}

	.table-container {
		background: white;
		border-radius: 12px;
		border: 1px solid #e2e8f0;
		overflow-x: auto;
		box-shadow: 0 4px 15px rgba(0, 0, 0, 0.02);
	}

	.users-table {
		width: 100%;
		border-collapse: collapse;
		text-align: left;
	}

	.users-table th,
	.users-table td {
		padding: 16px;
		border-bottom: 1px solid #edf2f7;
		font-size: 14px;
	}

	.users-table th {
		background: #f7fafc;
		color: #4a5568;
		font-weight: 600;
	}

	.users-table td {
		color: #2d3748;
	}

	.role-badge {
		font-size: 11px;
		font-weight: 700;
		text-transform: uppercase;
		padding: 4px 8px;
		border-radius: 20px;
		letter-spacing: 0.5px;
	}

	.role-admin {
		background: #feebc8;
		color: #c05621;
	}

	.role-editor {
		background: #e2e8f0;
		color: #4a5568;
	}

	.role-viewer {
		background: #ebf8ff;
		color: #2b6cb0;
	}

	.status-badge {
		font-size: 12px;
		font-weight: 600;
		color: #e53e3e;
		background: #fed7d7;
		padding: 4px 8px;
		border-radius: 20px;
	}

	.status-badge.active {
		color: #38a169;
		background: #c6f6d5;
	}

	.loading,
	.empty-state {
		text-align: center;
		padding: 48px;
		color: #718096;
		font-weight: 500;
	}

	.autocomplete-container {
		position: relative;
		width: 100%;
	}

	.autocomplete-dropdown {
		position: absolute;
		top: 100%;
		left: 0;
		right: 0;
		background: white;
		border: 1px solid #cbd5e0;
		border-radius: 4px;
		max-height: 200px;
		overflow-y: auto;
		z-index: 1000;
		padding: 0;
		margin: 4px 0 0 0;
		list-style: none;
		box-shadow:
			0 4px 6px -1px rgba(0, 0, 0, 0.1),
			0 2px 4px -1px rgba(0, 0, 0, 0.06);
	}

	.autocomplete-dropdown li {
		padding: 8px 12px;
		cursor: pointer;
		font-size: 14px;
		color: #2d3748;
		transition: background-color 0.15s ease;
		text-align: left;
	}

	.autocomplete-dropdown li:hover {
		background-color: #ebf8ff;
		color: #2b6cb0;
	}

	.users-mobile-cards {
		display: none;
	}

	.user-mobile-card {
		background: white;
		border: 1px solid #e2e8f0;
		border-radius: 12px;
		padding: 14px;
		box-shadow: 0 4px 15px rgba(0, 0, 0, 0.03);
	}

	.user-mobile-top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		margin-bottom: 8px;
	}

	.user-mobile-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
		font-size: 13px;
		color: #718096;
		margin-bottom: 10px;
	}

	@media (max-width: 768px) {
		.header {
			padding: calc(14px + env(safe-area-inset-top, 0px)) 16px 14px;
		}

		.header-content {
			flex-direction: column;
			align-items: flex-start;
			gap: 12px;
		}

		.header h1 {
			font-size: 20px;
			line-height: 1.2;
		}

		.header-actions {
			width: 100%;
			flex-wrap: wrap;
		}

		.header-actions .btn {
			flex: 1;
			min-width: 120px;
			text-align: center;
			padding: 10px 12px;
		}

		.main-content {
			padding: 16px;
			padding-bottom: calc(20px + env(safe-area-inset-bottom, 0px));
		}

		.tab-navigation {
			overflow-x: auto;
			flex-wrap: nowrap;
			gap: 8px;
			padding-bottom: 8px;
			-webkit-overflow-scrolling: touch;
			scrollbar-width: none;
		}

		.tab-navigation::-webkit-scrollbar {
			display: none;
		}

		.tab-btn {
			flex-shrink: 0;
			font-size: 13px;
			padding: 8px 12px;
			white-space: nowrap;
		}

		.controls .btn {
			width: 100%;
		}

		.routes-hint {
			font-size: 13px;
		}

		.form-card {
			padding: 16px;
		}

		.form-card h2 {
			font-size: 18px;
		}

		.form-row {
			grid-template-columns: 1fr;
		}

		.form-group input,
		.form-group textarea,
		.form-group select,
		.select-field {
			font-size: 16px;
		}

		.form-actions {
			flex-direction: column;
		}

		.form-actions .btn {
			width: 100%;
		}

		.type-toggle {
			display: grid;
			grid-template-columns: 1fr;
			gap: 8px;
		}

		.type-chip {
			width: 100%;
			text-align: center;
			padding: 10px 12px;
			font-size: 13px;
		}

		.events-grid,
		.blocks-grid {
			grid-template-columns: 1fr;
		}

		.event-header {
			flex-direction: column;
			gap: 8px;
		}

		.event-header h3 {
			font-size: 16px;
			word-break: break-word;
		}

		.event-actions,
		.user-row-actions {
			width: 100%;
			justify-content: flex-end;
		}

		.block-preview-pane,
		.list-preview-pane {
			position: static;
		}

		.block-form-lead,
		.selection-summary,
		.meta-item {
			font-size: 13px;
		}

		.target-picker {
			max-height: 220px;
		}

		.picker-item {
			align-items: flex-start;
		}

		.picker-item-label {
			word-break: break-word;
		}

		.picker-check {
			display: none;
		}

		.blocks-with-preview {
			grid-template-columns: 1fr;
			gap: 16px;
		}

		.users-table-wrap {
			display: none;
		}

		.users-mobile-cards {
			display: flex;
			flex-direction: column;
			gap: 12px;
		}

		.table-container {
			border-radius: 10px;
		}
	}
</style>
