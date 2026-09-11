import crypto from 'crypto';
import { verifyAdminFromDB, getRedisClient, getUserByUsername } from './db.js';
import { env } from '$env/dynamic/private';
import {
	resolveUserPermissions,
	userCanManageRoutes,
	userCanProposeRoutes,
	userCanApproveRoutes,
	userCanEditEvent,
	userCanCreateEvents,
	userCanViewAnalytics,
	userCanManageSmtp
} from './permissions.js';
import { eventContactStillHasAccess } from './event-access.js';
import { createLogger } from './logger.js';

const log = createLogger('auth');

const JWT_SECRET = env.JWT_SECRET || process.env.JWT_SECRET || 'capsnavigator-super-secret-jwt-key-2026-secure';

function base64UrlEncode(str) {
    return Buffer.from(str)
        .toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
}

function base64UrlDecode(str) {
    str = str.replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) {
        str += '=';
    }
    return Buffer.from(str, 'base64').toString();
}

/**
 * Sign payload to HS256 JWT
 */
export function signJwt(payload, expiresInSeconds = 900) {
    const header = { alg: 'HS256', typ: 'JWT' };
    const cleanPayload = {
        ...payload,
        exp: Math.floor(Date.now() / 1000) + expiresInSeconds
    };

    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(cleanPayload));

    const signature = crypto
        .createHmac('sha256', JWT_SECRET)
        .update(`${encodedHeader}.${encodedPayload}`)
        .digest('base64url');

    return `${encodedHeader}.${encodedPayload}.${signature}`;
}

/**
 * Verify HS256 JWT
 */
export function verifyJwt(token) {
    try {
        if (!token) return null;
        const parts = token.split('.');
        if (parts.length !== 3) return null;

        const [header, payload, signature] = parts;
        const expectedSignature = crypto
            .createHmac('sha256', JWT_SECRET)
            .update(`${header}.${payload}`)
            .digest('base64url');

        if (signature !== expectedSignature) return null;

        const decodedPayload = JSON.parse(base64UrlDecode(payload));
        if (decodedPayload.exp && decodedPayload.exp < Math.floor(Date.now() / 1000)) {
            return null; // Expired
        }

        return decodedPayload;
    } catch {
        return null;
    }
}

/**
 * Authenticates user from cookies (with auto-refresh)
 */
export async function authenticate(cookies) {
    const accessToken = cookies.get('accessToken');
    if (accessToken) {
        const decoded = verifyJwt(accessToken);
        if (decoded) {
            return decoded;
        }
    }

    // Access token expired or missing - verify refresh token
    const refreshToken = cookies.get('refreshToken');
    if (refreshToken) {
        try {
            const redis = await getRedisClient();
            if (redis) {
                const sessionData = await redis.get(`refreshtoken:${refreshToken}`);
                if (sessionData) {
                    const session = JSON.parse(sessionData);
                    const newAccessToken = signJwt(
                        {
                            username: session.username,
                            role: session.role,
                            permissions: resolveUserPermissions(session.role, session.permissions)
                        },
                        900
                    );
                    
                    cookies.set('accessToken', newAccessToken, {
                        path: '/',
                        httpOnly: true,
                        sameSite: 'strict',
                        secure: process.env.NODE_ENV === 'production',
                        maxAge: 15 * 60 // 15 mins
                    });
                    
                    return {
                        username: session.username,
                        role: session.role,
                        permissions: resolveUserPermissions(session.role, session.permissions)
                    };
                }
            }
        } catch (error) {
            log.error('Refresh token auth failed', { err: error });
        }
    }

    return null;
}

/**
 * Verify admin credentials
 */
export async function verifyCredentials(username, password) {
    return await verifyAdminFromDB(username, password);
}

/**
 * Create a new session for admin
 */
export async function createSession(cookies, username, role, permissions = {}) {
    const normalizedPermissions = resolveUserPermissions(role, permissions);
    const sessionPayload = { username, role, permissions: normalizedPermissions };
    const accessToken = signJwt(sessionPayload, 900);
    const refreshToken = crypto.randomBytes(32).toString('hex');
    
    try {
        const redis = await getRedisClient();
        if (redis) {
            await redis.set(
                `refreshtoken:${refreshToken}`, 
                JSON.stringify(sessionPayload), 
                { EX: 7 * 24 * 60 * 60 }
            );
        }
    } catch (error) {
        log.error('Failed to save refresh token in Redis', { username, err: error });
    }

    // Set Access Token Cookie
    cookies.set('accessToken', accessToken, {
        path: '/',
        httpOnly: true,
        sameSite: 'strict',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 15 * 60
    });

    // Set Refresh Token Cookie
    cookies.set('refreshToken', refreshToken, {
        path: '/',
        httpOnly: true,
        sameSite: 'strict',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 7 * 24 * 60 * 60
    });

    return accessToken;
}

/**
 * Validate session token (Legacy helper wrapper)
 */
export async function validateSession(token) {
    return verifyJwt(token) !== null;
}

/**
 * Get session data (Auto-handles cookies vs token string)
 */
export async function getSession(cookies) {
    if (cookies && typeof cookies.get === 'function') {
        return await authenticate(cookies);
    }
    return verifyJwt(cookies);
}

/**
 * Delete session (revokes refresh token and deletes cookies)
 */
export async function deleteSession(cookies) {
    if (cookies && typeof cookies.get === 'function') {
        const refreshToken = cookies.get('refreshToken');
        if (refreshToken) {
            try {
                const redis = await getRedisClient();
                if (redis) {
                    await redis.del(`refreshtoken:${refreshToken}`);
                }
            } catch (error) {
                log.error('Failed to delete refresh token from Redis', { err: error });
            }
        }
        cookies.delete('accessToken', { path: '/' });
        cookies.delete('refreshToken', { path: '/' });
        return true;
    }
    return false;
}

/**
 * Legacy helper wrapper
 */
export function getSessionFromCookies(cookies) {
    return cookies.get('accessToken');
}

/**
 * Check if user is authenticated from request
 */
export async function isAuthenticated(cookies) {
    return (await authenticate(cookies)) !== null;
}

/**
 * Check if user has required roles for authorization
 */
export async function hasRole(cookies, requiredRoles = []) {
    const user = await authenticate(cookies);
    if (!user) return false;
    if (requiredRoles.length === 0) return true;
    if (requiredRoles.includes(user.role)) return true;
    // Super admins inherit admin-gated routes
    if (user.role === 'superadmin' && requiredRoles.includes('admin')) return true;
    return false;
}

export async function getAuthenticatedUser(cookies) {
    const session = await authenticate(cookies);
    if (!session) return null;

    const profile = await getUserByUsername(session.username);
    const user = profile
        ? {
                username: profile.username,
                role: profile.role,
                permissions: resolveUserPermissions(profile.role, profile.permissions),
                isActive: profile.isActive !== false
            }
        : {
                username: session.username,
                role: session.role,
                permissions: resolveUserPermissions(session.role, session.permissions),
                isActive: true
            };

    if (!(await eventContactStillHasAccess(user))) {
        return null;
    }
    return user;
}

export async function canManageRoutes(cookies) {
    const user = await getAuthenticatedUser(cookies);
    return userCanManageRoutes(user);
}

export async function canEditEvent(cookies, eventId) {
    const user = await getAuthenticatedUser(cookies);
    return userCanEditEvent(user, eventId);
}

export async function canCreateEvents(cookies) {
    const user = await getAuthenticatedUser(cookies);
    return userCanCreateEvents(user);
}

export async function canViewAnalytics(cookies) {
    const user = await getAuthenticatedUser(cookies);
    return userCanViewAnalytics(user);
}

export async function canProposeRoutes(cookies) {
    const user = await getAuthenticatedUser(cookies);
    return userCanProposeRoutes(user);
}

export async function canApproveRoutes(cookies) {
    const user = await getAuthenticatedUser(cookies);
    return userCanApproveRoutes(user);
}

export async function canManageSmtp(cookies) {
    const user = await getAuthenticatedUser(cookies);
    return userCanManageSmtp(user);
}
