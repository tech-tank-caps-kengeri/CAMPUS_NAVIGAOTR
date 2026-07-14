<script>
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';

	export let data;
	const currentUser = data?.user || { username: '', role: 'viewer' };

	let activeTab = 'events'; // 'events' | 'users'
	let events = [];
	let loading = true;
	let showAddForm = false;
	let editingEvent = null;
	let useCustomLocation = false;

	// Users State
	let users = [];
	let loadingUsers = false;
	let showAddUserForm = false;
	let editingUser = null;
	let userForm = {
		username: '',
		password: '',
		role: 'viewer',
		isActive: true
	};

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
					.filter((v, i, a) => a.findIndex(t => t.name.toLowerCase() === v.name.toLowerCase()) === i)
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
			filteredLocations = predefinedLocations.filter(loc => 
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
		poster: ''
	};

	onMount(async () => {
		await loadCampusLocations();
		await loadEvents();
		if (currentUser.role === 'admin') {
			await loadUsers();
		}
	});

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
		if (currentUser.role === 'viewer') return;
		resetForm();
		showAddForm = true;
		editingEvent = null;
	}

	function showEdit(event) {
		if (currentUser.role === 'viewer') return;
		formData = {
			title: event.title,
			description: event.description || '',
			date: event.date || '',
			time: event.time || '',
			locationName: event.location?.name || '',
			coordinates: event.location?.coordinates || [],
			poster: event.poster || ''
		};
		locationSearchQuery = event.location?.name || '';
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
			poster: ''
		};
		locationSearchQuery = '';
		useCustomLocation = false;
		showAddForm = false;
		editingEvent = null;
	}

	async function handleSubmit(e) {
		e.preventDefault();
		if (currentUser.role === 'viewer') return;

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
			poster: formData.poster || undefined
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
			isActive: user.isActive
		};
		editingUser = user;
		showAddUserForm = true;
	}

	function resetUserForm() {
		userForm = {
			username: '',
			password: '',
			role: 'viewer',
			isActive: true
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
						password: userForm.password || undefined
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
			<h1>Dashboard ({currentUser.role})</h1>
			<div class="header-actions">
				<a href="/" class="btn btn-secondary">View Map</a>
				<button on:click={handleLogout} class="btn btn-secondary">Logout</button>
			</div>
		</div>
	</header>

	<main class="main-content">
		{#if currentUser.role === 'admin'}
			<div class="tab-navigation">
				<button 
					class="tab-btn" 
					class:active={activeTab === 'events'} 
					on:click={() => activeTab = 'events'}
				>
					📅 Events
				</button>
				<button 
					class="tab-btn" 
					class:active={activeTab === 'users'} 
					on:click={() => { activeTab = 'users'; loadUsers(); }}
				>
					👥 User Management
				</button>
			</div>
		{/if}

		{#if activeTab === 'events'}
			<div class="tab-pane">
				<div class="controls">
					{#if currentUser.role !== 'viewer'}
						<button on:click={showAdd} class="btn btn-primary">+ Add Event</button>
					{/if}
				</div>

				{#if loading}
					<div class="loading">Loading events...</div>
				{:else if showAddForm}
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
											on:focus={() => showDropdown = true}
											on:blur={() => setTimeout(() => showDropdown = false, 200)}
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
										<label style="display: flex; align-items: center; gap: 8px; font-weight: normal; cursor: pointer; font-size: 13px; color: #4a5568;">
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
										<div class="selected-location" style="margin-top: 10px; color: #38a169; font-weight: 600;">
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
										{#if currentUser.role !== 'viewer'}
											<div class="event-actions">
												<button on:click={() => showEdit(event)} class="icon-btn" title="Edit">
													✏️
												</button>
												<button on:click={() => handleDelete(event.id)} class="icon-btn" title="Delete">
													🗑️
												</button>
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
										{#if event.location?.name}
											<div class="meta-item">📍 {event.location.name}</div>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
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
									<label for="password">Password {editingUser ? '(leave blank to keep current)' : '*'}</label>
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

							<div class="form-actions">
								<button type="button" on:click={resetUserForm} class="btn btn-secondary">Cancel</button>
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
						<div class="table-container">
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
											<td>{user.createdAt ? new Date(user.createdAt).toLocaleDateString() : 'N/A'}</td>
											<td>
												<div class="user-row-actions">
													<button on:click={() => showEditUser(user)} class="icon-btn" title="Edit">
														✏️
													</button>
													{#if user.username !== currentUser.username}
														<button on:click={() => handleUserDelete(user.username)} class="icon-btn" title="Delete">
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
		font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
	}

	.dashboard {
		min-height: 100vh;
	}

	.header {
		background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
		color: white;
		padding: 20px 24px;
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

	.tab-btn.active, .tab-btn:hover {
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

	.event-actions, .user-row-actions {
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

	.users-table th, .users-table td {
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

	.loading, .empty-state {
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
		box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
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
</style>
