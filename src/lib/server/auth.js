import crypto from 'crypto';
import { verifyAdminFromDB, getRedisClient } from './db.js';

// Session storage fallback
const sessions = new Map();

/**
 * Generate a secure session token
 */
function generateSessionToken() {
    return crypto.randomBytes(32).toString('hex');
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
export async function createSession(username) {
    const token = generateSessionToken();
    const session = {
        username,
        createdAt: Date.now(),
        expiresAt: Date.now() + 24 * 60 * 60 * 1000 // 24 hours
    };
    
    try {
        const redis = await getRedisClient();
        if (redis) {
            await redis.set(`session:${token}`, JSON.stringify(session), { EX: 24 * 60 * 60 });
        } else {
            sessions.set(token, session);
        }
    } catch (error) {
        console.error('Failed to save session to Redis, falling back to memory:', error);
        sessions.set(token, session);
    }
    
    return token;
}

/**
 * Validate session token
 */
export async function validateSession(token) {
    if (!token) return false;

    try {
        const redis = await getRedisClient();
        if (redis) {
            const sessionData = await redis.get(`session:${token}`);
            if (sessionData) {
                return true;
            }
        }
    } catch (error) {
        console.error('Failed to validate session from Redis, checking memory:', error);
    }

    const session = sessions.get(token);
    if (!session) return false;

    // Check if session has expired
    if (Date.now() > session.expiresAt) {
        sessions.delete(token);
        return false;
    }

    return true;
}

/**
 * Get session data
 */
export async function getSession(token) {
    if (!token) return null;

    try {
        const redis = await getRedisClient();
        if (redis) {
            const sessionData = await redis.get(`session:${token}`);
            if (sessionData) {
                return JSON.parse(sessionData);
            }
        }
    } catch (error) {
        console.error('Failed to get session from Redis, checking memory:', error);
    }

    if (!await validateSession(token)) return null;
    return sessions.get(token);
}

/**
 * Delete session
 */
export async function deleteSession(token) {
    if (!token) return false;
    
    let deletedFromRedis = false;
    try {
        const redis = await getRedisClient();
        if (redis) {
            const count = await redis.del(`session:${token}`);
            deletedFromRedis = count > 0;
        }
    } catch (error) {
        console.error('Failed to delete session from Redis:', error);
    }
    
    const deletedFromMemory = sessions.delete(token);
    return deletedFromRedis || deletedFromMemory;
}

/**
 * Extract session token from cookies
 */
export function getSessionFromCookies(cookies) {
    return cookies.get('session');
}

/**
 * Check if user is authenticated from request
 */
export async function isAuthenticated(cookies) {
    const token = getSessionFromCookies(cookies);
    return await validateSession(token);
}
