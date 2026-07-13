import crypto from 'crypto';
import { verifyAdminFromDB, getRedisClient } from './db.js';
import { env } from '$env/dynamic/private';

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
                    const { username, role } = JSON.parse(sessionData);
                    // Re-sign new access token
                    const newAccessToken = signJwt({ username, role }, 900); // 15 mins
                    
                    cookies.set('accessToken', newAccessToken, {
                        path: '/',
                        httpOnly: true,
                        sameSite: 'strict',
                        secure: process.env.NODE_ENV === 'production',
                        maxAge: 15 * 60 // 15 mins
                    });
                    
                    return { username, role };
                }
            }
        } catch (error) {
            console.error('Refresh token auth failed:', error);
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
export async function createSession(cookies, username, role) {
    const accessToken = signJwt({ username, role }, 900); // 15 min access
    const refreshToken = crypto.randomBytes(32).toString('hex');
    
    try {
        const redis = await getRedisClient();
        if (redis) {
            await redis.set(
                `refreshtoken:${refreshToken}`, 
                JSON.stringify({ username, role }), 
                { EX: 7 * 24 * 60 * 60 } // 7 days
            );
        }
    } catch (error) {
        console.error('Failed to save refresh token in Redis:', error);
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
                console.error('Failed to delete refresh token from Redis:', error);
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
    return requiredRoles.includes(user.role);
}
