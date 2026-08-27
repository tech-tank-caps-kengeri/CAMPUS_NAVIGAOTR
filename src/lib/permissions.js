/** @typedef {{ manageRoutes?: boolean, eventIds?: string[] }} UserPermissions */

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
			: []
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

/** @param {{ role?: string, permissions?: UserPermissions } | null | undefined} user @param {string} eventId */
export function userCanEditEvent(user, eventId) {
	if (!user || !eventId) return false;
	if (isFullAccessRole(user.role)) return true;
	if (user.role !== 'editor') return false;
	return normalizePermissions(user.permissions).eventIds.includes(eventId);
}

/** @param {{ role?: string, permissions?: UserPermissions } | null | undefined} user */
export function userCanCreateEvents(user) {
	return isFullAccessRole(user?.role);
}

export function userCanManageUsers(user) {
	return isFullAccessRole(user?.role);
}

export function userCanViewDashboard(user) {
	if (!user) return false;
	return isFullAccessRole(user.role) || user.role === 'editor' || user.role === 'viewer';
}
