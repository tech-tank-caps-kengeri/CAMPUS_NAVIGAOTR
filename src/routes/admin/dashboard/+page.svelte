<script>
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import RouteBlockPreview from '$lib/components/RouteBlockPreview.svelte';
	import { getBlockPreview } from '$lib/route-blocks-catalog.js';
	import {
		userCanCreateEvents,
		userCanEditEvent,
		userCanManageRoutes,
		userCanProposeRoutes,
		userCanApproveRoutes,
		userCanManageUsers,
		userCanViewAnalytics,
		userCanManageSmtp,
		isFullAccessRole
	} from '$lib/permissions.js';
	import { getAllEventPocs } from '$lib/event-utils.js';

	export let data;
	const currentUser = data?.user || {
		username: '',
		role: 'viewer',
		permissions: { manageRoutes: false, eventIds: [] }
	};

	$: canCreateEvents = userCanCreateEvents(currentUser);
	$: canManageRoutes = userCanManageRoutes(currentUser);
	$: canProposeRoutes = userCanProposeRoutes(currentUser);
	$: canApproveRoutes = userCanApproveRoutes(currentUser);
	$: canManageUsers = userCanManageUsers(currentUser);
	$: canViewAnalytics = userCanViewAnalytics(currentUser);
	$: canManageSmtp = userCanManageSmtp(currentUser);
	$: isEventContact = currentUser.role === 'event_contact';
	$: canSeeEventsTab =
		isFullAccessRole(currentUser.role) ||
		currentUser.role === 'editor' ||
		currentUser.role === 'viewer' ||
		isEventContact;
	$: canSeeRoutesTab = canManageRoutes || canProposeRoutes;

	let activeTab = 'events'; // 'events' | 'users' | 'routes' | 'analytics' | 'email'
	let events = [];
	let loading = true;
	let showAddForm = false;
	let editingEvent = null;
	let useCustomLocation = false;

	// Analytics
	let analyticsSummary = null;
	let loadingAnalytics = false;
	let analyticsError = '';
	let analyticsWarning = '';

	// Event list search + filters
	let eventSearchQuery = '';
	let eventFilterVisibility = 'all'; // all | visible | hidden
	let eventFilterWhen = 'all'; // all | upcoming | today | past

	function eventDateKey(event) {
		return String(event?.date || '').slice(0, 10);
	}

	function todayDateKey() {
		return new Intl.DateTimeFormat('en-CA', {
			timeZone: 'Asia/Kolkata',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).format(new Date());
	}

	$: filteredEvents = (() => {
		const q = eventSearchQuery.trim().toLowerCase();
		const today = todayDateKey();
		return events.filter((event) => {
			if (eventFilterVisibility === 'visible' && event.hidden) return false;
			if (eventFilterVisibility === 'hidden' && !event.hidden) return false;

			const d = eventDateKey(event);
			if (eventFilterWhen === 'upcoming' && (!d || d < today)) return false;
			if (eventFilterWhen === 'today' && d !== today) return false;
			if (eventFilterWhen === 'past' && (!d || d >= today)) return false;

			if (!q) return true;
			const hay = [
				event.title,
				event.description,
				event.venue,
				event.location?.name,
				event.facultyPocName,
				event.facultyPocEmail,
				event.studentPocName1,
				event.studentPocEmail1,
				event.studentPocName2,
				event.studentPocEmail2,
				event.pocName,
				event.date
			]
				.filter(Boolean)
				.join(' ')
				.toLowerCase();
			return hay.includes(q);
		});
	})();

	$: eventFiltersActive =
		eventFilterVisibility !== 'all' ||
		eventFilterWhen !== 'all' ||
		Boolean(eventSearchQuery.trim());

	function clearEventFilters() {
		eventSearchQuery = '';
		eventFilterVisibility = 'all';
		eventFilterWhen = 'all';
	}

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
		label: '',
		reason: '',
		until: '',
		active: true,
		geometry: null,
		radiusMeters: 25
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

	function openLocationDropdown() {
		if (useCustomLocation) return;
		if (!predefinedLocations.length) {
			loadCampusLocations().then(() => filterLocations());
			return;
		}
		filterLocations();
	}

	// Form fields for events
	let formData = {
		title: '',
		description: '',
		date: '',
		time: '',
		locationName: '',
		venueinfo: '',
		coordinates: [],
		poster: '',
		facultyPocName: '',
		facultyPocPhone: '',
		facultyPocEmail: '',
		studentPocName1: '',
		studentPocPhone1: '',
		studentPocEmail1: '',
		studentPocName2: '',
		studentPocPhone2: '',
		studentPocEmail2: '',
		hidden: false,
		notifyContacts: false
	};

	// SMTP settings (super admin)
	let smtpForm = {
		enabled: false,
		host: '',
		port: 587,
		secure: false,
		user: '',
		pass: '',
		fromEmail: '',
		fromName: 'CAPS Kengeri Campus Navigator',
		greeting: 'Greetings from CAPS Kengeri',
		hasPassword: false
	};
	let smtpTestTo = '';
	let loadingSmtp = false;
	let smtpMessage = '';
	let canApplyBlocksDirectly = true;

	onMount(async () => {
		const tasks = [loadCampusLocations(), loadEvents()];
		if (canManageRoutes || canProposeRoutes) tasks.push(loadRouteBlocks());
		if (canManageUsers) tasks.push(loadUsers());
		await Promise.all(tasks);
		if (!canSeeEventsTab && canSeeRoutesTab) activeTab = 'routes';
		else if (!canSeeEventsTab && canViewAnalytics) activeTab = 'analytics';
	});

	async function loadAnalytics() {
		if (!canViewAnalytics) return;
		loadingAnalytics = true;
		analyticsError = '';
		analyticsWarning = '';
		try {
			const res = await fetch('/api/analytics/summary');
			if (res.status === 403) {
				analyticsError = 'Analytics is only available to admins';
				analyticsSummary = null;
				return;
			}
			if (!res.ok) {
				analyticsError = 'Could not load analytics';
				analyticsSummary = null;
				return;
			}
			analyticsSummary = await res.json();
			analyticsWarning = analyticsSummary?.warning || '';
		} catch {
			analyticsError = 'Could not load analytics';
			analyticsSummary = null;
		} finally {
			loadingAnalytics = false;
		}
	}

	function formatHourLabel(hour) {
		const h = Number(hour);
		const suffix = h >= 12 ? 'PM' : 'AM';
		const display = h % 12 === 0 ? 12 : h % 12;
		return `${display}:00 ${suffix}`;
	}

	function relativeTime(iso) {
		if (!iso) return '';
		const diff = Date.now() - new Date(iso).getTime();
		const mins = Math.floor(diff / 60000);
		if (mins < 1) return 'just now';
		if (mins < 60) return `${mins}m ago`;
		const hrs = Math.floor(mins / 60);
		if (hrs < 24) return `${hrs}h ago`;
		const days = Math.floor(hrs / 24);
		return `${days}d ago`;
	}

	function peakBarWidth(count, maxCount) {
		if (!maxCount) return 0;
		return Math.max(4, Math.round((count / maxCount) * 100));
	}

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
				canApplyBlocksDirectly = data.canApplyDirectly !== false;
			}
		} catch (err) {
			console.error('Error loading route blocks:', err);
		} finally {
			loadingBlocks = false;
		}
	}

	async function loadSmtpSettings() {
		if (!canManageSmtp) return;
		loadingSmtp = true;
		smtpMessage = '';
		try {
			const res = await fetch('/api/settings/smtp');
			if (res.ok) {
				const data = await res.json();
				smtpForm = {
					enabled: data.enabled === true,
					host: data.host || '',
					port: data.port || 587,
					secure: data.secure === true,
					user: data.user || '',
					pass: data.pass || '',
					fromEmail: data.fromEmail || '',
					fromName: data.fromName || 'CAPS Kengeri Campus Navigator',
					greeting: data.greeting || 'Greetings from CAPS Kengeri',
					hasPassword: data.hasPassword === true
				};
			}
		} catch (err) {
			console.error('Error loading SMTP:', err);
		} finally {
			loadingSmtp = false;
		}
	}

	async function saveSmtpSettings() {
		smtpMessage = '';
		try {
			const res = await fetch('/api/settings/smtp', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(smtpForm)
			});
			const data = await res.json();
			if (!res.ok) {
				smtpMessage = data.error || 'Failed to save';
				return;
			}
			smtpForm = {
				...smtpForm,
				...data,
				pass: data.pass || '********',
				hasPassword: data.hasPassword
			};
			smtpMessage = 'SMTP settings saved.';
		} catch {
			smtpMessage = 'Failed to save SMTP settings';
		}
	}

	async function sendSmtpTest() {
		smtpMessage = '';
		try {
			const res = await fetch('/api/settings/smtp', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ to: smtpTestTo })
			});
			const data = await res.json();
			smtpMessage = res.ok ? 'Test email sent.' : data.error || 'Test failed';
		} catch {
			smtpMessage = 'Test email failed';
		}
	}

	async function approveBlock(block, status) {
		try {
			const res = await fetch(`/api/route-blocks/${block.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ status })
			});
			if (res.ok) await loadRouteBlocks();
			else {
				const err = await res.json();
				alert(err.error || 'Failed to update request');
			}
		} catch {
			alert('Failed to update request');
		}
	}

	async function toggleEventHidden(event) {
		if (!canEditEventUi(event)) return;
		try {
			const res = await fetch(`/api/events/${event.id}`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					...event,
					hidden: !event.hidden,
					location: event.location || {
						name: event.venue || event.locationName || 'Campus',
						coordinates: event.location?.coordinates || event.coordinates || [77.5, 12.9]
					}
				})
			});
			if (res.ok) await loadEvents();
			else alert('Failed to update visibility');
		} catch {
			alert('Failed to update visibility');
		}
	}

	function emptyBlockForm() {
		return {
			type: 'road',
			targetId: '',
			label: '',
			reason: '',
			until: '',
			active: true,
			geometry: null,
			radiusMeters: 25
		};
	}

	function showAddBlock() {
		blockForm = emptyBlockForm();
		showBlockForm = true;
	}

	function resetBlockForm() {
		showBlockForm = false;
		blockForm = emptyBlockForm();
	}

	function setBlockType(type) {
		blockForm = {
			...emptyBlockForm(),
			type,
			reason: blockForm.reason,
			until: blockForm.until
		};
	}

	function onPreviewGeometry(e) {
		blockForm.geometry = e.detail?.geometry || null;
		if (e.detail?.radiusMeters != null) {
			blockForm.radiusMeters = e.detail.radiusMeters;
		}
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
				: blockForm.type === 'entrance'
					? blockableEntrances.map((e) => ({
							id: e.id,
							label: e.label,
							group: e.place || 'Entrances',
							rawLabel: e.label
						}))
					: [];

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
		? getBlockPreview(listPreviewBlock.type, listPreviewBlock.targetId, {
				geometry: listPreviewBlock.geometry,
				radiusMeters: listPreviewBlock.radiusMeters,
				label: listPreviewBlock.label
			})
		: null;
	$: selectedPreview = getBlockPreview(blockForm.type, blockForm.targetId, {
		geometry: blockForm.geometry,
		radiusMeters: blockForm.radiusMeters,
		label: blockForm.label
	});

	$: blockFormReady =
		blockForm.type === 'custom'
			? !!blockForm.geometry?.coordinates
			: blockForm.type === 'area'
				? !!blockForm.geometry?.coordinates
				: !!blockForm.targetId;

	function selectBlockTarget(type, targetId) {
		blockForm.type = type;
		blockForm.targetId = targetId;
	}

	async function handleBlockSubmit(e) {
		e.preventDefault();
		if (!blockFormReady) {
			alert(
				blockForm.type === 'custom'
					? 'Click the map to place a construction pin'
					: blockForm.type === 'area'
						? 'Draw an area on the map (at least 3 corners)'
						: 'Select a road, entrance, or building to block'
			);
			return;
		}
		const selected = blockTargetOptions.find((o) => o.id === blockForm.targetId);
		const label =
			blockForm.type === 'custom' || blockForm.type === 'area'
				? blockForm.label ||
					(blockForm.type === 'area' ? 'Construction area' : 'Construction spot')
				: selected?.label || blockForm.targetId;
		try {
			const res = await fetch('/api/route-blocks', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					type: blockForm.type,
					targetId: blockForm.targetId || undefined,
					label,
					reason: blockForm.reason,
					until: blockForm.until || null,
					active: blockForm.active,
					geometry: blockForm.geometry || undefined,
					radiusMeters: blockForm.type === 'custom' ? blockForm.radiusMeters : undefined
				})
			});
			if (res.ok) {
				const block = await res.json();
				await loadRouteBlocks();
				resetBlockForm();
				if (block.status === 'pending') {
					alert('Route block request submitted. It will apply after Super Admin approval.');
				}
			} else {
				const err = await res.json();
				alert(err.errors?.join('\n') || err.error || 'Failed to create block');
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
		if (!canManageUsers) return;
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
			venueinfo: event.venueinfo || '',
			poster: event.poster || '',
			facultyPocName: event.facultyPocName || '',
			facultyPocPhone: event.facultyPocPhone || '',
			facultyPocEmail: event.facultyPocEmail || '',
			studentPocName1: event.studentPocName1 || '',
			studentPocPhone1: event.studentPocPhone1 || '',
			studentPocEmail1: event.studentPocEmail1 || '',
			studentPocName2: event.studentPocName2 || '',
			studentPocPhone2: event.studentPocPhone2 || '',
			studentPocEmail2: event.studentPocEmail2 || '',
			hidden: event.hidden === true,
			notifyContacts: false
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
			venueinfo: '',
			poster: '',
			facultyPocName: '',
			facultyPocPhone: '',
			facultyPocEmail: '',
			studentPocName1: '',
			studentPocPhone1: '',
			studentPocEmail1: '',
			studentPocName2: '',
			studentPocPhone2: '',
			studentPocEmail2: '',
			hidden: false,
			notifyContacts: false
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

		const coordinates = parseCoordinates(formData.coordinates);
		if (!formData.locationName?.trim() || coordinates.length !== 2) {
			alert('Please select a location (or enter a valid custom name and coordinates).');
			return;
		}

		const eventData = {
			title: formData.title,
			description: formData.description,
			date: formData.date,
			time: formData.time,
			location: {
				name: formData.locationName.trim(),
				coordinates
			},
			venueinfo: formData.venueinfo || undefined,
			poster: formData.poster || undefined,
			facultyPocName: formData.facultyPocName || undefined,
			facultyPocPhone: formData.facultyPocPhone || undefined,
			facultyPocEmail: formData.facultyPocEmail || undefined,
			studentPocName1: formData.studentPocName1 || undefined,
			studentPocPhone1: formData.studentPocPhone1 || undefined,
			studentPocEmail1: formData.studentPocEmail1 || undefined,
			studentPocName2: formData.studentPocName2 || undefined,
			studentPocPhone2: formData.studentPocPhone2 || undefined,
			studentPocEmail2: formData.studentPocEmail2 || undefined,
			hidden: formData.hidden === true,
			notifyContacts: canCreateEvents && formData.notifyContacts === true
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
				const saved = await res.json();
				await loadEvents();
				resetForm();
				if (saved.invite) {
					const parts = [
						`Access accounts: ${saved.invite.invited || 0}`,
						`Emails sent: ${saved.invite.emailed || 0}`
					];
					if (saved.invite.errors?.length) {
						parts.push(`Issues: ${saved.invite.errors.join('; ')}`);
					}
					alert(parts.join('\n'));
				}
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
			<h1>
				Dashboard ({isFullAccessRole(currentUser.role)
					? 'Super Admin'
					: currentUser.role === 'event_contact'
						? 'Event Contact'
						: currentUser.role})
			</h1>
			<div class="header-actions">
				<a href="/" class="btn btn-secondary">View Map</a>
				<button on:click={handleLogout} class="btn btn-secondary">Logout</button>
			</div>
		</div>
	</header>

	<main class="main-content">
		{#if canSeeEventsTab || canSeeRoutesTab || canManageUsers || canViewAnalytics || canManageSmtp}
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
				{#if canViewAnalytics}
					<button
						class="tab-btn"
						class:active={activeTab === 'analytics'}
						on:click={() => {
							activeTab = 'analytics';
							loadAnalytics();
						}}
					>
						📊 Analytics
					</button>
				{/if}
				{#if canManageUsers}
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
				{#if canManageSmtp}
					<button
						class="tab-btn"
						class:active={activeTab === 'email'}
						on:click={() => {
							activeTab = 'email';
							loadSmtpSettings();
						}}
					>
						✉️ Email / SMTP
					</button>
				{/if}
			</div>
		{/if}

		{#if activeTab === 'events' && canSeeEventsTab}
			<div class="tab-pane">
				<div class="controls controls-row event-filters-bar">
					<div class="event-search-wrap">
						<input
							type="search"
							class="event-search-input"
							bind:value={eventSearchQuery}
							placeholder="Search title, venue, POC, email, date…"
							aria-label="Search events"
						/>
						{#if eventSearchQuery.trim()}
							<button
								type="button"
								class="event-search-clear"
								on:click={() => (eventSearchQuery = '')}
								aria-label="Clear search"
							>
								×
							</button>
						{/if}
					</div>
					<select
						class="event-filter-select"
						bind:value={eventFilterWhen}
						aria-label="Filter by date"
					>
						<option value="all">All dates</option>
						<option value="upcoming">Upcoming</option>
						<option value="today">Today</option>
						<option value="past">Past</option>
					</select>
					<select
						class="event-filter-select"
						bind:value={eventFilterVisibility}
						aria-label="Filter by visibility"
					>
						<option value="all">All visibility</option>
						<option value="visible">Shown on map</option>
						<option value="hidden">Hidden</option>
					</select>
					{#if eventFiltersActive}
						<button
							type="button"
							class="btn btn-secondary event-filter-clear"
							on:click={clearEventFilters}>Clear</button
						>
					{/if}
					{#if canCreateEvents}
						<button on:click={showAdd} class="btn btn-primary">+ Add Event</button>
					{/if}
				</div>

				{#if loading}
					<div class="loading">Loading events...</div>
				{:else}
					<div class="events-list">
						<h2>
							Events ({filteredEvents.length}{eventFiltersActive ? ` of ${events.length}` : ''})
						</h2>

						{#if filteredEvents.length === 0}
							<div class="empty-state">
								<p>
									{events.length === 0
										? 'No events found. Create your first event!'
										: 'No events match your filters.'}
								</p>
							</div>
						{:else}
							<div class="events-grid">
								{#each filteredEvents as event}
									<div class="event-card" class:event-hidden={event.hidden}>
										<div class="event-header">
											<h3>
												{event.title}
												{#if event.hidden}
													<span class="status-pill">Hidden</span>
												{/if}
											</h3>
											{#if canEditEventUi(event) || canCreateEvents}
												<div class="event-actions">
													{#if canEditEventUi(event)}
														<button on:click={() => showEdit(event)} class="icon-btn" title="Edit">
															✏️
														</button>
														<button
															on:click={() => toggleEventHidden(event)}
															class="icon-btn"
															title={event.hidden ? 'Show on map' : 'Stop showing on map'}
														>
															{event.hidden ? '👁️' : '🚫'}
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
												<div class="meta-item">
													📍 {event.location?.name || event.venue}
												</div>
											{/if}
											{#if event.venueinfo}
												<div class="meta-item">
													🏠 {event.venueinfo}
												</div>
											{/if}
											{#each getAllEventPocs(event) as poc}
												<div class="meta-item">
													📞 {poc.role}{poc.name ? ` · ${poc.name}` : ''}{poc.phone
														? ` · ${poc.phone}`
														: ''}
												</div>
											{/each}
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</div>
				{/if}

				{#if showAddForm && (canCreateEvents || editingEvent)}
					<div class="event-form-backdrop" on:click|self={resetForm} role="presentation">
						<div
							class="event-form-modal"
							class:location-dropdown-open={showDropdown && !useCustomLocation}
							role="dialog"
							aria-modal="true"
							aria-labelledby="event-form-title"
						>
							<div class="event-form-modal-header">
								<h2 id="event-form-title">{editingEvent ? 'Edit Event' : 'Add New Event'}</h2>
								<button type="button" class="modal-close" on:click={resetForm} aria-label="Close"
									>×</button
								>
							</div>
							<form
								class="event-form-scroll"
								class:location-dropdown-open={showDropdown && !useCustomLocation}
								on:submit={handleSubmit}
							>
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
										<div
											class="autocomplete-container"
											class:open={showDropdown && !useCustomLocation}
										>
											<input
												id="locationSearch"
												type="text"
												bind:value={locationSearchQuery}
												placeholder="Search location (e.g. Block 1, Chapel...)"
												autocomplete="off"
												on:focus={openLocationDropdown}
												on:click={openLocationDropdown}
												on:input={filterLocations}
												on:blur={() => setTimeout(() => (showDropdown = false), 150)}
												required={!useCustomLocation}
												disabled={useCustomLocation}
											/>
											{#if showDropdown && !useCustomLocation}
												<ul class="autocomplete-dropdown" role="listbox">
													{#if filteredLocations.length === 0}
														<li class="autocomplete-empty">No locations found</li>
													{:else}
														{#each filteredLocations as location}
															<li
																role="option"
																on:mousedown|preventDefault={() => selectLocation(location)}
															>
																📍 {location.name}
															</li>
														{/each}
													{/if}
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
														formData.locationName = '';
														formData.coordinates = [];
														locationSearchQuery = '';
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
										<label for="venueinfo">Venue information</label>
										<input
											id="venueinfo"
											type="text"
											bind:value={formData.venueinfo}
											placeholder="e.g., Auditorium, Block A"
										/>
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
									<div class="form-group full-width">
										<label for="facultyPocEmail">Faculty POC Email</label>
										<input
											id="facultyPocEmail"
											type="email"
											bind:value={formData.facultyPocEmail}
											placeholder="faculty@christuniversity.in"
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
									<div class="form-group full-width">
										<label for="studentPocEmail1">Student POC 1 Email</label>
										<input
											id="studentPocEmail1"
											type="email"
											bind:value={formData.studentPocEmail1}
											placeholder="student1@email.com"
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

								<div class="form-row">
									<div class="form-group full-width">
										<label for="studentPocEmail2">Student POC 2 Email</label>
										<input
											id="studentPocEmail2"
											type="email"
											bind:value={formData.studentPocEmail2}
											placeholder="student2@email.com"
										/>
									</div>
								</div>

								<div class="form-row">
									<div class="form-group checkbox-group full-width">
										<label for="eventHidden">
											<input id="eventHidden" type="checkbox" bind:checked={formData.hidden} />
											Stop showing this event on the public map
										</label>
									</div>
								</div>

								{#if canCreateEvents}
									<div class="form-row">
										<div class="form-group checkbox-group full-width">
											<label for="notifyContacts">
												<input
													id="notifyContacts"
													type="checkbox"
													bind:checked={formData.notifyContacts}
												/>
												Email faculty / POC access
											</label>
										</div>
									</div>
								{/if}

								<div class="form-actions sticky-actions">
									<button type="button" on:click={resetForm} class="btn btn-secondary"
										>Cancel</button
									>
									<button type="submit" class="btn btn-primary">
										{editingEvent ? 'Update Event' : 'Create Event'}
									</button>
								</div>
							</form>
						</div>
					</div>
				{/if}
			</div>
		{:else if activeTab === 'routes' && canSeeRoutesTab}
			<div class="tab-pane">
				<div class="controls">
					{#if canProposeRoutes}
						<button on:click={showAddBlock} class="btn btn-primary"
							>+ {canManageRoutes ? 'Block' : 'Request block'} Road / Entrance / Building</button
						>
					{/if}
				</div>

				<p class="routes-hint">
					{#if isEventContact}
						Your route block requests stay pending until a Super Admin approves them. Approved
						blocks apply on the map within ~30 seconds.
					{:else}
						Blocked roads are removed from outdoor walking routes. Blocked entrances force the other
						door. Blocked buildings disable navigation to that block and its rooms. Use
						<strong>Custom spot</strong> or <strong>Area</strong> to fence a construction site by
						clicking the map. Event-contact requests need Super Admin approval before they apply.
					{/if}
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
											on:click={() => setBlockType('road')}
										>
											🛣 Road / walkway
										</button>
										<button
											type="button"
											class="type-chip"
											class:active={blockForm.type === 'entrance'}
											on:click={() => setBlockType('entrance')}
										>
											🚪 Entrance
										</button>
										<button
											type="button"
											class="type-chip"
											class:active={blockForm.type === 'place'}
											on:click={() => setBlockType('place')}
										>
											🏢 Building / block
										</button>
										<button
											type="button"
											class="type-chip"
											class:active={blockForm.type === 'custom'}
											on:click={() => setBlockType('custom')}
										>
											📍 Custom spot
										</button>
										<button
											type="button"
											class="type-chip"
											class:active={blockForm.type === 'area'}
											on:click={() => setBlockType('area')}
										>
											🟥 Area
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
								{:else if blockForm.type === 'entrance'}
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
								{:else if blockForm.type === 'custom'}
									<div class="form-group">
										<label for="blockCustomLabel">Label</label>
										<input
											id="blockCustomLabel"
											type="text"
											bind:value={blockForm.label}
											placeholder="e.g. Digging near Devdan north path"
										/>
										<p class="picker-hint">
											Click the preview map to drop a pin. Adjust radius to cover the worksite.
										</p>
									</div>
									<div class="form-group">
										<label for="blockRadius">Radius ({blockForm.radiusMeters} m)</label>
										<input
											id="blockRadius"
											type="range"
											min="10"
											max="80"
											step="5"
											bind:value={blockForm.radiusMeters}
										/>
									</div>
								{:else}
									<div class="form-group">
										<label for="blockAreaLabel">Label</label>
										<input
											id="blockAreaLabel"
											type="text"
											bind:value={blockForm.label}
											placeholder="e.g. Construction cordon — Block 4 plaza"
										/>
						<p class="picker-hint">
							Click the map to add corners (3+), then drag the red handles to adjust. Only the path
							sections inside the area are blocked.
						</p>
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
									<button type="submit" class="btn btn-primary" disabled={!blockFormReady}>
										Save block
									</button>
								</div>
							</form>

							<div class="block-preview-pane">
								{#key blockForm.type}
									<RouteBlockPreview
										type={blockForm.type}
										targetId={blockForm.targetId}
										geometry={blockForm.geometry}
										radiusMeters={Number(blockForm.radiusMeters) || 25}
										label={blockForm.label}
										interactiveDraw={blockForm.type === 'custom' || blockForm.type === 'area'}
										on:geometry={onPreviewGeometry}
									/>
								{/key}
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
								<p>
									No roads, entrances, buildings, custom spots, or areas blocked. All outdoor paths
									are open.
								</p>
							</div>
						{:else}
							<div class="blocks-with-preview">
								<div class="events-grid blocks-grid">
									{#each routeBlocks as block}
										{@const cardPreview = getBlockPreview(block.type, block.targetId, {
											geometry: block.geometry,
											radiusMeters: block.radiusMeters,
											label: block.label
										})}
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
													{block.type === 'road'
														? '🛣'
														: block.type === 'place'
															? '🏢'
															: block.type === 'custom'
																? '📍'
																: block.type === 'area'
																	? '🟥'
																	: '🚪'}
													{block.label || block.targetId}
													{#if block.status === 'pending'}
														<span class="status-pill">Pending approval</span>
													{:else if block.status === 'rejected'}
														<span class="status-pill">Rejected</span>
													{/if}
												</h3>
												<div class="event-actions">
													{#if canApproveRoutes && block.status === 'pending'}
														<button
															type="button"
															class="icon-btn"
															title="Approve"
															on:click|stopPropagation={() => approveBlock(block, 'approved')}
														>
															✅
														</button>
														<button
															type="button"
															class="icon-btn"
															title="Reject"
															on:click|stopPropagation={() => approveBlock(block, 'rejected')}
														>
															❌
														</button>
													{/if}
													{#if canManageRoutes}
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
													{/if}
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
													<span
														class="status-pill"
														class:on={block.active !== false && block.status !== 'pending'}
													>
														{#if block.status === 'pending'}
															Awaiting Super Admin
														{:else if block.active === false}
															Disabled
														{:else}
															Active
														{/if}
													</span>
												</div>
												{#if block.proposedBy}
													<div class="meta-item">👤 {block.proposedBy}</div>
												{/if}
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
											geometry={listPreviewBlock.geometry}
											radiusMeters={listPreviewBlock.radiusMeters || 25}
											label={listPreviewBlock.label || ''}
										/>
									</div>
								{/if}
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{:else if activeTab === 'analytics' && canViewAnalytics}
			<div class="tab-pane">
				<div class="controls">
					<button
						type="button"
						class="btn btn-secondary"
						on:click={loadAnalytics}
						disabled={loadingAnalytics}
					>
						{loadingAnalytics ? 'Refreshing…' : 'Refresh'}
					</button>
				</div>

				{#if loadingAnalytics && !analyticsSummary}
					<div class="loading">Loading analytics...</div>
				{:else if analyticsError}
					<div class="empty-state">{analyticsError}</div>
				{:else if analyticsSummary}
					{#if analyticsWarning}
						<div class="analytics-warning">{analyticsWarning}</div>
					{/if}
					{@const peakMax = Math.max(
						0,
						...(analyticsSummary.peakHours || []).map((p) => p.count || 0)
					)}
					<div class="analytics-grid">
						<div class="analytics-card">
							<span class="analytics-label">Total devices</span>
							<strong class="analytics-value">{analyticsSummary.totalDevices}</strong>
						</div>
						<div class="analytics-card">
							<span class="analytics-label">DAU</span>
							<strong class="analytics-value">{analyticsSummary.dau}</strong>
							<span class="analytics-hint">Unique devices today (IST)</span>
						</div>
						<div class="analytics-card">
							<span class="analytics-label">MAU</span>
							<strong class="analytics-value">{analyticsSummary.mau}</strong>
							<span class="analytics-hint">Last 30 days</span>
						</div>
						<div class="analytics-card">
							<span class="analytics-label">Avg session</span>
							<strong class="analytics-value">{analyticsSummary.avgSessionMinutes} min</strong>
							<span class="analytics-hint">Last 14 days</span>
						</div>
						<div class="analytics-card">
							<span class="analytics-label">Avg daily use / device</span>
							<strong class="analytics-value"
								>{analyticsSummary.avgDailyMinutesPerDevice} min</strong
							>
							<span class="analytics-hint">Last 14 days</span>
						</div>
						<div class="analytics-card">
							<span class="analytics-label">Route trips</span>
							<strong class="analytics-value">{analyticsSummary.routeTripsTotal || 0}</strong>
							<span class="analytics-hint">Last 30 days</span>
						</div>
						<div class="analytics-card">
							<span class="analytics-label">Route completion</span>
							<strong class="analytics-value"
								>{analyticsSummary.routeCompletionRate || 0}%</strong
							>
							<span class="analytics-hint"
								>{analyticsSummary.routeTripsCompleted || 0} completed · avg
								{analyticsSummary.avgRouteMeters || 0} m</span
							>
						</div>
					</div>

					<div class="analytics-panels">
						<section class="analytics-panel">
							<h2>Peak traffic hours (IST)</h2>
							<p class="analytics-panel-sub">Heartbeat activity over the last 14 days</p>
							<div class="peak-list">
								{#each (analyticsSummary.peakHours || []).slice(0, 8) as peak}
									<div class="peak-row">
										<span class="peak-hour">{formatHourLabel(peak.hour)}</span>
										<div class="peak-bar-track">
											<div
												class="peak-bar-fill"
												style="width: {peakBarWidth(peak.count, peakMax)}%"
											></div>
										</div>
										<span class="peak-count">{peak.count}</span>
									</div>
								{/each}
								{#if !(analyticsSummary.peakHours || []).some((p) => p.count > 0)}
									<p class="empty-inline">No traffic data yet — open the map on a phone to seed.</p>
								{/if}
							</div>
						</section>

						<section class="analytics-panel">
							<h2>Popular destinations</h2>
							<p class="analytics-panel-sub">Where people navigate (last 30 days)</p>
							{#if !(analyticsSummary.topDestinations || []).length}
								<p class="empty-inline">No route trips yet.</p>
							{:else}
								<ul class="feedback-list">
									{#each analyticsSummary.topDestinations as dest}
										<li class="feedback-item">
											<div class="feedback-top">
												<span class="feedback-stars">{dest.name}</span>
												<span class="feedback-time">{dest.count} trips</span>
											</div>
										</li>
									{/each}
								</ul>
							{/if}
						</section>

						<section class="analytics-panel">
							<h2>Route alternatives chosen</h2>
							<p class="analytics-panel-sub">Which Route 1/2/3 people pick</p>
							{#if !(analyticsSummary.routeAltUsage || []).length}
								<p class="empty-inline">No alternative selections yet.</p>
							{:else}
								<div class="peak-list">
									{#each analyticsSummary.routeAltUsage as alt}
										<div class="peak-row">
											<span class="peak-hour">{alt.label}</span>
											<div class="peak-bar-track">
												<div
													class="peak-bar-fill"
													style="width: {peakBarWidth(
														alt.count,
														Math.max(
															1,
															...(analyticsSummary.routeAltUsage || []).map((a) => a.count || 0)
														)
													)}%"
												></div>
											</div>
											<span class="peak-count">{alt.count}</span>
										</div>
									{/each}
								</div>
							{/if}
						</section>

						<section class="analytics-panel">
							<h2>Recent route trips</h2>
							<p class="analytics-panel-sub">For tuning main-road vs alternatives</p>
							{#if !(analyticsSummary.recentRouteTrips || []).length}
								<p class="empty-inline">No trips recorded yet.</p>
							{:else}
								<ul class="feedback-list">
									{#each analyticsSummary.recentRouteTrips as trip}
										<li class="feedback-item">
											<div class="feedback-top">
												<span class="feedback-stars">{trip.destinationName}</span>
												<span class="feedback-time">{relativeTime(trip.createdAt)}</span>
											</div>
											<p class="feedback-comment">
												{trip.status} · Route {(trip.selectedAltIndex || 0) + 1}
												{#if trip.routeLabel}
													· {trip.routeLabel}
												{/if}
												· {trip.meters} m · {trip.routeSource}
											</p>
										</li>
									{/each}
								</ul>
							{/if}
						</section>

						<section class="analytics-panel">
							<h2>Recent feedback</h2>
							<p class="analytics-panel-sub">Random in-app prompts from map visitors</p>
							{#if (analyticsSummary.recentFeedback || []).length === 0}
								<p class="empty-inline">No feedback submitted yet.</p>
							{:else}
								<ul class="feedback-list">
									{#each analyticsSummary.recentFeedback as fb}
										<li class="feedback-item">
											<div class="feedback-top">
												<span class="feedback-stars"
													>{'★'.repeat(fb.rating)}{'☆'.repeat(5 - fb.rating)}</span
												>
												<span class="feedback-time">{relativeTime(fb.createdAt)}</span>
											</div>
											{#if fb.comment}
												<p class="feedback-comment">{fb.comment}</p>
											{:else}
												<p class="feedback-comment muted">No comment</p>
											{/if}
										</li>
									{/each}
								</ul>
							{/if}
						</section>
					</div>
				{/if}
			</div>
		{:else if activeTab === 'users' && canManageUsers}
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
		{:else if activeTab === 'email' && canManageSmtp}
			<div class="tab-pane">
				<div class="form-card">
					<h2>SMTP / Email settings</h2>
					<p class="routes-hint">
						Used when “Email faculty / POC access” is checked on an event. Default greeting starts
						with “Greetings from CAPS Kengeri”.
					</p>
					{#if loadingSmtp}
						<div class="loading">Loading…</div>
					{:else}
						<form on:submit|preventDefault={saveSmtpSettings} class="smtp-form">
							<div class="form-group checkbox-group">
								<label>
									<input type="checkbox" bind:checked={smtpForm.enabled} />
									Enable SMTP sending
								</label>
							</div>
							<div class="form-row">
								<div class="form-group">
									<label for="smtpHost">SMTP host</label>
									<input
										id="smtpHost"
										type="text"
										bind:value={smtpForm.host}
										placeholder="smtp.gmail.com"
									/>
								</div>
								<div class="form-group">
									<label for="smtpPort">Port</label>
									<input id="smtpPort" type="number" bind:value={smtpForm.port} />
								</div>
							</div>
							<div class="form-group checkbox-group">
								<label>
									<input type="checkbox" bind:checked={smtpForm.secure} />
									Use TLS/SSL (usually port 465)
								</label>
							</div>
							<div class="form-row">
								<div class="form-group">
									<label for="smtpUser">SMTP username</label>
									<input id="smtpUser" type="text" bind:value={smtpForm.user} autocomplete="off" />
								</div>
								<div class="form-group">
									<label for="smtpPass">SMTP password</label>
									<input
										id="smtpPass"
										type="password"
										bind:value={smtpForm.pass}
										placeholder={smtpForm.hasPassword
											? 'Leave as •••• to keep current'
											: 'App password'}
										autocomplete="new-password"
									/>
								</div>
							</div>
							<div class="form-row">
								<div class="form-group">
									<label for="fromEmail">From email</label>
									<input id="fromEmail" type="email" bind:value={smtpForm.fromEmail} />
								</div>
								<div class="form-group">
									<label for="fromName">From name</label>
									<input id="fromName" type="text" bind:value={smtpForm.fromName} />
								</div>
							</div>
							<div class="form-group full-width">
								<label for="smtpGreeting">Email greeting</label>
								<input
									id="smtpGreeting"
									type="text"
									bind:value={smtpForm.greeting}
									placeholder="Greetings from CAPS Kengeri"
								/>
							</div>
							<div class="form-actions">
								<button type="submit" class="btn btn-primary">Save SMTP</button>
							</div>
						</form>
						<div class="form-row" style="margin-top: 16px;">
							<div class="form-group">
								<label for="smtpTestTo">Send test email to</label>
								<input
									id="smtpTestTo"
									type="email"
									bind:value={smtpTestTo}
									placeholder="you@email.com"
								/>
							</div>
							<div class="form-group" style="display:flex;align-items:flex-end;">
								<button type="button" class="btn btn-secondary" on:click={sendSmtpTest}
									>Send test</button
								>
							</div>
						</div>
						{#if smtpMessage}
							<p class="routes-hint">{smtpMessage}</p>
						{/if}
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

	.controls-row {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		align-items: center;
		justify-content: space-between;
	}

	.event-filters-bar {
		justify-content: flex-start;
		align-items: stretch;
	}

	.event-filter-select {
		min-width: 140px;
		padding: 8px 12px;
		border: 1px solid #cbd5e0;
		border-radius: 8px;
		background: white;
		font-size: 14px;
		color: #2d3748;
	}

	.event-filter-clear {
		white-space: nowrap;
	}

	.event-search-wrap {
		position: relative;
		flex: 1;
		min-width: 200px;
		max-width: 420px;
	}

	.event-search-input {
		width: 100%;
		box-sizing: border-box;
		padding: 10px 36px 10px 14px;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		font-size: 14px;
		background: white;
	}

	.event-search-input:focus {
		outline: none;
		border-color: #667eea;
		box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.15);
	}

	.event-search-clear {
		position: absolute;
		right: 8px;
		top: 50%;
		transform: translateY(-50%);
		width: 24px;
		height: 24px;
		border: none;
		border-radius: 50%;
		background: #edf2f7;
		color: #718096;
		cursor: pointer;
		font-size: 16px;
		line-height: 1;
	}

	.event-form-backdrop {
		position: fixed;
		inset: 0;
		z-index: 3000;
		background: rgba(15, 23, 42, 0.45);
		display: flex;
		align-items: flex-start;
		justify-content: center;
		padding: 24px 16px;
		overflow-y: auto;
		box-sizing: border-box;
	}

	.event-form-modal {
		width: min(640px, 100%);
		max-height: calc(100vh - 48px);
		background: white;
		border-radius: 16px;
		box-shadow: 0 24px 60px rgba(15, 23, 42, 0.28);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		margin: auto;
	}

	.event-form-modal.location-dropdown-open {
		overflow: visible;
	}

	.event-form-scroll {
		padding: 16px 18px 18px;
		overflow-y: auto;
		overflow-x: hidden;
		flex: 1;
		min-height: 0;
	}

	.event-form-scroll.location-dropdown-open {
		overflow: visible;
	}

	.event-form-modal-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 16px 18px;
		border-bottom: 1px solid #e2e8f0;
		flex-shrink: 0;
	}

	.event-form-modal-header h2 {
		margin: 0;
		font-size: 18px;
		color: #1a202c;
	}

	.modal-close {
		width: 36px;
		height: 36px;
		border: none;
		border-radius: 50%;
		background: #edf2f7;
		color: #4a5568;
		font-size: 22px;
		line-height: 1;
		cursor: pointer;
	}

	.sticky-actions {
		position: sticky;
		bottom: 0;
		background: white;
		padding-top: 12px;
		margin-top: 8px;
		border-top: 1px solid #edf2f7;
	}

	.analytics-warning {
		margin-bottom: 12px;
		padding: 10px 12px;
		border-radius: 10px;
		background: #fffbeb;
		border: 1px solid #fde68a;
		color: #92400e;
		font-size: 13px;
		font-weight: 600;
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

	.event-card.event-hidden {
		opacity: 0.72;
		border-style: dashed;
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

	.analytics-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
		gap: 12px;
		margin-bottom: 20px;
	}

	.analytics-card {
		background: white;
		border: 1px solid #e2e8f0;
		border-radius: 14px;
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
	}

	.analytics-label {
		font-size: 12px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #64748b;
	}

	.analytics-value {
		font-size: 28px;
		font-weight: 800;
		color: #0f172a;
		line-height: 1.1;
	}

	.analytics-hint {
		font-size: 11px;
		color: #94a3b8;
	}

	.analytics-panels {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 16px;
	}

	.analytics-panel {
		background: white;
		border: 1px solid #e2e8f0;
		border-radius: 14px;
		padding: 16px;
	}

	.analytics-panel h2 {
		margin: 0 0 4px;
		font-size: 16px;
		color: #0f172a;
	}

	.analytics-panel-sub {
		margin: 0 0 14px;
		font-size: 12px;
		color: #64748b;
	}

	.peak-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.peak-row {
		display: grid;
		grid-template-columns: 72px 1fr 40px;
		align-items: center;
		gap: 8px;
	}

	.peak-hour {
		font-size: 12px;
		font-weight: 700;
		color: #475569;
	}

	.peak-bar-track {
		height: 10px;
		background: #f1f5f9;
		border-radius: 999px;
		overflow: hidden;
	}

	.peak-bar-fill {
		height: 100%;
		background: linear-gradient(90deg, #6366f1, #0ea5e9);
		border-radius: 999px;
	}

	.peak-count {
		font-size: 12px;
		font-weight: 700;
		color: #334155;
		text-align: right;
	}

	.feedback-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
		max-height: 420px;
		overflow-y: auto;
	}

	.feedback-item {
		border: 1px solid #e2e8f0;
		border-radius: 12px;
		padding: 10px 12px;
		background: #f8fafc;
	}

	.feedback-top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		margin-bottom: 4px;
	}

	.feedback-stars {
		color: #f59e0b;
		font-size: 13px;
		letter-spacing: 1px;
	}

	.feedback-time {
		font-size: 11px;
		color: #94a3b8;
		font-weight: 600;
	}

	.feedback-comment {
		margin: 0;
		font-size: 13px;
		color: #1e293b;
		line-height: 1.4;
	}

	.feedback-comment.muted {
		color: #94a3b8;
		font-style: italic;
	}

	.empty-inline {
		margin: 0;
		font-size: 13px;
		color: #64748b;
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
		z-index: 1;
	}

	.autocomplete-container.open {
		z-index: 60;
	}

	.autocomplete-dropdown {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		right: 0;
		background: white;
		border: 1px solid #cbd5e0;
		border-radius: 10px;
		max-height: 240px;
		overflow-y: auto;
		z-index: 100;
		padding: 4px 0;
		margin: 0;
		list-style: none;
		box-shadow:
			0 10px 28px rgba(15, 23, 42, 0.16),
			0 2px 6px rgba(15, 23, 42, 0.08);
	}

	.autocomplete-dropdown li {
		padding: 10px 14px;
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

	.autocomplete-empty {
		cursor: default !important;
		color: #718096 !important;
		font-style: italic;
	}

	.autocomplete-empty:hover {
		background: transparent !important;
		color: #718096 !important;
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
