/** @typedef {{ manageRoutes?: boolean, eventIds?: string[], accessUntil?: string }} UserPermissions */

export const FULL_ACCESS_PERMISSIONS = {
	manageRoutes: true,
	eventIds: []
};

/** @param {string|undefined|null} role */
export function isFullAccessRole(role) {
	return role === 'admin' || role === 'superadmin';
}

/** @returns {Required<UserPermissions>} */
export function normalizePermissions(permissions = {}) {
	return {
		manageRoutes: permissions.manageRoutes === true,
		eventIds: Array.isArray(permissions.eventIds)
			? permissions.eventIds.filter((id) => typeof id === 'string' && id.trim())
			: [],
		accessUntil:
			typeof permissions.accessUntil === 'string' && permissions.accessUntil.trim()
				? permissions.accessUntil.trim().slice(0, 10)
				: undefined
	};
}

/** @param {string|undefined|null} role @param {UserPermissions|undefined|null} permissions */
export function resolveUserPermissions(role, permissions) {
	if (isFullAccessRole(role)) return { ...FULL_ACCESS_PERMISSIONS };
	return normalizePermissions(permissions);
}

/** @param {{ role?: string, permissions?: UserPermissions } | null | undefined} user */
export function userCanManageRoutes(user) {
	if (!user) return false;
	if (isFullAccessRole(user.role)) return true;
	return user.role === 'editor' && normalizePermissions(user.permissions).manageRoutes;
}

/** Propose route blocks (pending approval). Event contacts + anyone who can manage routes. */
export function userCanProposeRoutes(user) {
	if (!user) return false;
	if (user.role === 'event_contact') return true;
	return userCanManageRoutes(user);
}

/** Approve / reject pending route blocks — super admin / admin only. */
export function userCanApproveRoutes(user) {
	return isFullAccessRole(user?.role);
}

/** @param {{ role?: string, permissions?: UserPermissions } | null | undefined} user @param {string} eventId */
export function userCanEditEvent(user, eventId) {
	if (!user || !eventId) return false;
	if (isFullAccessRole(user.role)) return true;
	if (user.role !== 'editor' && user.role !== 'event_contact') return false;
	return normalizePermissions(user.permissions).eventIds.includes(eventId);
}

/** @param {{ role?: string, permissions?: UserPermissions } | null | undefined} user */
export function userCanCreateEvents(user) {
	return isFullAccessRole(user?.role);
}

export function userCanManageUsers(user) {
	return isFullAccessRole(user?.role);
}

export function userCanViewAnalytics(user) {
	return isFullAccessRole(user?.role);
}

export function userCanManageSmtp(user) {
	return isFullAccessRole(user?.role);
}

export function userCanViewDashboard(user) {
	if (!user) return false;
	return (
		isFullAccessRole(user.role) ||
		user.role === 'editor' ||
		user.role === 'viewer' ||
		user.role === 'event_contact'
	);
}
