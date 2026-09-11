import { env } from '$env/dynamic/private';
import { MongoClient } from 'mongodb';
import { createClient } from 'redis';
import crypto from 'crypto';
import { FULL_ACCESS_PERMISSIONS, normalizePermissions, resolveUserPermissions } from './permissions.js';
import { createLogger } from './logger.js';

const log = createLogger('db');

const COLLECTION_NAME = 'events';
const EVENTS_CACHE_KEY = 'events';
const EVENT_CACHE_PREFIX = 'event:';
const USER_CACHE_PREFIX = 'user:';
const EVENTS_CACHE_TTL = 300;

const SEED_EVENTS = [
	{
		id: 'evt_street_play',
		title: 'STREET PLAY',
		domain: '🎭',
		date: '2026-09-05',
		venue: 'Devdan Block Audi',
		locationId: 1,
		latitude: 12.860406581107178,
		longitude: 77.43944299818281,
		pocName: 'Rahul K',
		pocPhone: '+91 98765 43210'
	},
	{
		id: 'evt_mime',
		title: 'MIME',
		domain: '🎭',
		date: '2026-09-12',
		venue: 'Block 4 Audi',
		locationId: 4,
		latitude: 12.862144807509239,
		longitude: 77.43909279950724,
		pocName: 'Ananya S',
		pocPhone: '+91 91234 56789'
	},
	{
		id: 'evt_photography',
		title: 'PHOTOGRAPHY',
		domain: '📷',
		date: '2026-09-20',
		venue: 'Block 4 Audi',
		locationId: 4,
		latitude: 12.862144807509239,
		longitude: 77.43909279950724,
		pocName: 'Vikram P',
		pocPhone: '+91 99887 76655'
	},
	{
		id: 'evt_spot_choreo',
		title: 'Spot Choreo',
		domain: '💃',
		date: '2026-09-02',
		venue: 'Block 1 Audi',
		locationId: 8,
		latitude: 12.8627,
		longitude: 77.43794,
		pocName: 'Meera D',
		pocPhone: '+91 90123 45678'
	},
	{
		id: 'evt_mono_acting',
		title: 'Mono Acting',
		domain: '🎭',
		date: '2026-09-08',
		venue: 'Block 1 Audi',
		locationId: 8,
		latitude: 12.8627,
		longitude: 77.43794,
		pocName: 'Arjun N',
		pocPhone: '+91 93456 78901'
	},
	{
		id: 'evt_script_interpretation',
		title: 'Script Interpretation',
		domain: '📖',
		date: '2026-09-15',
		venue: 'Block 3 Audi',
		locationId: 27,
		latitude: 12.862155,
		longitude: 77.438869,
		pocName: 'Priya M',
		pocPhone: '+91 97654 32109'
	},
	{
		id: 'evt_amphi_workshop',
		title: 'Amphitheatre Workshop',
		domain: '🎤',
		date: '2026-09-18',
		venue: 'Amphitheatre 1',
		locationId: 0,
		latitude: 12.8617,
		longitude: 77.43805,
		pocName: 'Karthik R',
		pocPhone: '+91 98800 11223'
	}
];

// ─── Connection Pool Singletons ──────────────────────────────────────────────
let globalMongoClient = null;
let globalMongoDb = null;
let mongoConnectingPromise = null;

let globalRedisClient = null;
let redisConnectingPromise = null;
let redisAvailable = null; // null = unknown, true = connected, false = failed
let lastRedisErrorLog = 0;

let mongoHeartbeatInterval = null;
let redisHeartbeatInterval = null;

function maskConnectionUrl(url) {
	try {
		const parsed = new URL(url);
		if (parsed.password) {
			parsed.password = '*****';
		}
		return parsed.toString();
	} catch {
		return url;
	}
}

function getMongoUri() {
	return env.MONGODB_URI || process.env.MONGODB_URI || process.env.MONGO_URI || null;
}

function getDatabaseName(uri) {
	try {
		const parsed = new URL(uri);
		const dbName = parsed.pathname.replace(/^\//, '');
		return dbName || 'capsnavigator';
	} catch {
		return 'capsnavigator';
	}
}

// ─── MongoDB Pool Manager with Persistent Keep-Alive ─────────────────────────
export async function getMongoDb() {
	if (globalMongoDb && globalMongoClient) {
		return globalMongoDb;
	}

	const uri = getMongoUri();
	if (!uri) {
		return null;
	}

	if (mongoConnectingPromise) {
		return mongoConnectingPromise;
	}

	mongoConnectingPromise = (async () => {
		try {
			log.info('MongoDB connection pool initializing', { uri: maskConnectionUrl(uri) });

			const client = new MongoClient(uri, {
				directConnection: env.MONGODB_DIRECT_CONNECTION !== 'false',
				tls: env.MONGODB_TLS === 'true',
				// Connection Pool Configuration
				minPoolSize: 2,          // Keep at least 2 connections always alive and hot
				maxPoolSize: 20,         // Scale up to 20 concurrent connections on high load
				maxIdleTimeMS: 60000,    // Recycle idle connections after 60s
				serverSelectionTimeoutMS: 5000,
				connectTimeoutMS: 10000,
				socketTimeoutMS: 45000,
				heartbeatFrequencyMS: 10000, // MongoDB driver pings server every 10s
				retryWrites: true,
				retryReads: true
			});

			await client.connect();

			const dbName = getDatabaseName(uri);
			const db = client.db(dbName);

			globalMongoClient = client;
			globalMongoDb = db;
			log.info('MongoDB connected', { database: dbName });

			// Setup keep-alive ping interval to prevent cloud NAT / firewall drops during zero load
			if (!mongoHeartbeatInterval) {
				mongoHeartbeatInterval = setInterval(async () => {
					if (globalMongoClient && globalMongoDb) {
						try {
							await globalMongoDb.command({ ping: 1 });
						} catch (err) {
							log.warn('MongoDB keepalive ping failed; resetting pool', { err });
							globalMongoDb = null;
							globalMongoClient = null;
						}
					}
				}, 45000); // Ping every 45 seconds
				if (typeof mongoHeartbeatInterval.unref === 'function') {
					mongoHeartbeatInterval.unref();
				}
			}

			return db;
		} catch (error) {
			log.error('MongoDB connection pool initialization failed', { err: error });
			globalMongoClient = null;
			globalMongoDb = null;
			return null;
		} finally {
			mongoConnectingPromise = null;
		}
	})();

	return mongoConnectingPromise;
}

async function getEventsCollection() {
	const db = await getMongoDb();
	return db ? db.collection(COLLECTION_NAME) : null;
}

export async function getAdminsCollection() {
	const db = await getMongoDb();
	return db ? db.collection('admins') : null;
}

// ─── Redis Pool Manager with Persistent Keep-Alive & Circuit Breaker ─────────
export async function getRedisClient() {
	if (globalRedisClient && globalRedisClient.isOpen) {
		return globalRedisClient;
	}

	// If recently failed, avoid blocking incoming requests and retry smoothly
	if (redisAvailable === false && Date.now() - lastRedisErrorLog < 10000) {
		return null;
	}

	if (redisConnectingPromise) {
		return redisConnectingPromise;
	}

	redisConnectingPromise = (async () => {
		const url = env.REDIS_URL
			? env.REDIS_URL
			: env.REDIS_HOST
				? env.REDIS_PASSWORD
					? `redis://:${env.REDIS_PASSWORD}@${env.REDIS_HOST}:${env.REDIS_PORT || 6379}`
					: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT || 6379}`
			: 'redis://localhost:6379';

		const client = createClient({
			url,
			socket: {
				connectTimeout: 4000,
				keepAlive: 15000, // TCP Keep-Alive every 15s to keep connections alive across days
				noDelay: true,
				reconnectStrategy: (retries) => {
					// Exponential backoff capped at 5 seconds; never stop reconnecting
					return Math.min(retries * 500, 5000);
				}
			}
		});

		client.on('error', (err) => {
			const now = Date.now();
			if (now - lastRedisErrorLog > 30000) {
				log.warn('Redis connection warning; using fallback', { err });
				lastRedisErrorLog = now;
			}
			redisAvailable = false;
		});

		client.on('connect', () => {
			log.info('Redis connected');
			redisAvailable = true;
		});

		client.on('reconnecting', () => {
			// Quietly reconnecting in background
		});

		try {
			await client.connect();
			globalRedisClient = client;
			redisAvailable = true;

			// Setup keep-alive ping interval to prevent idle timeouts over days
			if (!redisHeartbeatInterval) {
				redisHeartbeatInterval = setInterval(async () => {
					if (globalRedisClient && globalRedisClient.isOpen) {
						try {
							await globalRedisClient.ping();
						} catch (pingErr) {
							log.warn('Redis keepalive ping failed', { err: pingErr });
						}
					}
				}, 30000); // Ping every 30 seconds
				if (typeof redisHeartbeatInterval.unref === 'function') {
					redisHeartbeatInterval.unref();
				}
			}

			return client;
		} catch (error) {
			const now = Date.now();
			if (now - lastRedisErrorLog > 30000) {
				log.warn('Redis unavailable; falling back to database/direct storage', { err: error });
				lastRedisErrorLog = now;
			}
			redisAvailable = false;
			globalRedisClient = null;
			return null;
		} finally {
			redisConnectingPromise = null;
		}
	})();

	return redisConnectingPromise;
}

// ─── Data Access & Helpers ───────────────────────────────────────────────────
function normalizeEvent(event) {
	if (!event) return null;
	const { _id, ...rest } = event;
	return rest;
}

export async function getEvents() {
	try {
		const redis = await getRedisClient();
		if (redis && redis.isOpen) {
			try {
				const cached = await redis.get(EVENTS_CACHE_KEY);
				if (cached) {
					return JSON.parse(cached);
				}
			} catch {
				/* continue to MongoDB */
			}
		}

		const collection = await getEventsCollection();
		if (!collection) return [];

		const events = await collection.find({}).sort({ date: 1, createdAt: -1 }).toArray();
		const list = events.map(normalizeEvent);

		if (redis && redis.isOpen && list.length) {
			try {
				await redis.set(EVENTS_CACHE_KEY, JSON.stringify(list), { EX: EVENTS_CACHE_TTL });
			} catch {
				/* non-fatal */
			}
		}
		return list;
	} catch (error) {
		log.warn('Failed to read events', { err: error });
		return [];
	}
}

export async function getEventById(id) {
	try {
		const redis = await getRedisClient();
		if (redis && redis.isOpen) {
			try {
				const cached = await redis.get(`${EVENT_CACHE_PREFIX}${id}`);
				if (cached) {
					return JSON.parse(cached);
				}
			} catch (e) {}
		}

		const collection = await getEventsCollection();
		if (!collection) {
			return null;
		}

		const event = normalizeEvent(await collection.findOne({ id }));
		if (event && redis && redis.isOpen) {
			try {
				await redis.set(`${EVENT_CACHE_PREFIX}${id}`, JSON.stringify(event), { EX: 3600 });
			} catch (e) {}
		}
		return event;
	} catch (error) {
		log.warn('Failed to read event by id', { eventId: id, err: error });
		return null;
	}
}

export async function createEvent(eventData) {
	const newEvent = {
		id: `evt_${Date.now()}`,
		...eventData,
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString()
	};

	try {
		const redis = await getRedisClient();
		const collection = await getEventsCollection();

		if (!collection) {
			log.error('Cannot create event: MongoDB unavailable');
			return null;
		}

		await collection.insertOne(newEvent);
		if (redis && redis.isOpen) {
			try {
				await redis.del(EVENTS_CACHE_KEY);
			} catch {
				/* ignore */
			}
		}

		if (redis && redis.isOpen) {
			try {
				await redis.set(`${EVENT_CACHE_PREFIX}${newEvent.id}`, JSON.stringify(newEvent), { EX: 3600 });
			} catch (e) {}
		}
		return newEvent;
	} catch (error) {
		log.error('Failed to create event', { err: error });
		return null;
	}
}

export async function updateEvent(id, eventData) {
	const update = {
		...eventData,
		id,
		updatedAt: new Date().toISOString()
	};

	try {
		const redis = await getRedisClient();
		const collection = await getEventsCollection();
		let updated = null;

		if (!collection) {
			log.error('Cannot update event: MongoDB unavailable');
			return null;
		}

		const result = await collection.findOneAndUpdate(
			{ id },
			{ $set: update },
			{ returnDocument: 'after' }
		);
		const doc = result && (result.value !== undefined ? result.value : result);
		if (!doc) return null;
		updated = normalizeEvent(doc);

		if (redis && redis.isOpen) {
			try {
				await redis.set(`${EVENT_CACHE_PREFIX}${id}`, JSON.stringify(update), { EX: 3600 });
				if (collection) {
					await redis.del(EVENTS_CACHE_KEY);
				}
			} catch (e) {}
		}

		return updated;
	} catch (error) {
		log.error('Failed to update event', { eventId: id, err: error });
		return null;
	}
}

export async function deleteEvent(id) {
	try {
		const redis = await getRedisClient();
		const collection = await getEventsCollection();
		let deleted = false;

		if (!collection) {
			log.error('Cannot delete event: MongoDB unavailable');
			return false;
		}

		const result = await collection.deleteOne({ id });
		deleted = result.deletedCount > 0;
		if (redis && redis.isOpen) {
			try {
				await redis.del(EVENTS_CACHE_KEY);
			} catch {
				/* ignore */
			}
		}

		if (redis && redis.isOpen) {
			try { await redis.del(`${EVENT_CACHE_PREFIX}${id}`); } catch (e) {}
		}
		return deleted;
	} catch (error) {
		log.error('Failed to delete event', { eventId: id, err: error });
		return false;
	}
}

export function validateEvent(data) {
	const errors = [];

	if (!data.title || typeof data.title !== 'string' || data.title.trim().length === 0) {
		errors.push('Title is required');
	}

	if (data.location && typeof data.location === 'object') {
		if (!data.location.name || typeof data.location.name !== 'string') {
			errors.push('Location name is required');
		}
		if (!Array.isArray(data.location.coordinates) || data.location.coordinates.length !== 2) {
			errors.push('Location coordinates must be an array of [longitude, latitude]');
		}
	}

	if (data.poster && typeof data.poster !== 'string') {
		errors.push('Poster URL must be a string');
	}

	if (data.pocName != null && typeof data.pocName !== 'string') {
		errors.push('POC name must be a string');
	}

	if (data.pocPhone != null && data.pocPhone !== '') {
		if (typeof data.pocPhone !== 'string') {
			errors.push('POC phone must be a string');
		} else if (!/^[\d+\-\s().]{6,20}$/.test(data.pocPhone.trim())) {
			errors.push('POC phone must be a valid phone number');
		}
	}

	return errors;
}

export function hashPassword(password) {
	const salt = crypto.randomBytes(16).toString('hex');
	const hash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
	return `${salt}:${hash}`;
}

export function verifyPassword(password, storedHash) {
	if (!storedHash) return false;
	if (!storedHash.includes(':')) {
		return password === storedHash;
	}
	const [salt, originalHash] = storedHash.split(':');
	const hash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
	return hash === originalHash;
}

function normalizeUserRecord(user) {
	if (!user) return null;
	const { _id, password, ...rest } = user;
	const role = rest.role || 'viewer';
	return {
		...rest,
		role,
		permissions: resolveUserPermissions(role, rest.permissions)
	};
}

async function invalidateUserCache(username) {
	try {
		const redis = await getRedisClient();
		if (redis?.isOpen) await redis.del(`${USER_CACHE_PREFIX}${username}`);
	} catch {
		/* non-fatal */
	}
}

export async function invalidateUserCacheByUsername(username) {
	await invalidateUserCache(username);
}

export async function getUserByUsername(username) {
	if (!username) return null;
	try {
		const redis = await getRedisClient();
		if (redis?.isOpen) {
			try {
				const cached = await redis.get(`${USER_CACHE_PREFIX}${username}`);
				if (cached) return JSON.parse(cached);
			} catch {
				/* continue */
			}
		}

		const collection = await getAdminsCollection();
		if (!collection) return null;

		const user = await collection.findOne({ username }, { projection: { password: 0 } });
		const normalized = normalizeUserRecord(user);
		if (normalized && redis?.isOpen) {
			try {
				await redis.set(`${USER_CACHE_PREFIX}${username}`, JSON.stringify(normalized), { EX: 120 });
			} catch {
				/* non-fatal */
			}
		}
		return normalized;
	} catch (error) {
		log.error('Failed to get user', { username, err: error });
		return null;
	}
}

export async function getUsers() {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return [];
		const users = await collection.find({}).project({ password: 0 }).toArray();
		return users.map((user) => normalizeUserRecord(user));
	} catch (error) {
		log.error('Failed to list users', { err: error });
		return [];
	}
}

export async function createUser(userData) {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return null;

		const existingUser = await collection.findOne({ username: userData.username });
		if (existingUser) throw new Error('User already exists');

		const role = userData.role || 'viewer';
		const newUser = {
			username: userData.username,
			password: hashPassword(userData.password),
			role,
			isActive: userData.isActive !== false,
			permissions: resolveUserPermissions(role, userData.permissions),
			createdAt: new Date().toISOString(),
			updatedAt: new Date().toISOString()
		};

		await collection.insertOne(newUser);
		const { password, ...userWithoutPassword } = newUser;
		return userWithoutPassword;
	} catch (error) {
		log.error('Failed to create user', { username: userData.username, err: error });
		throw error;
	}
}

export async function updateUser(username, userData) {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return null;

		const role = userData.role;
		const updateData = {
			role,
			isActive: userData.isActive,
			permissions: resolveUserPermissions(role, userData.permissions),
			updatedAt: new Date().toISOString()
		};

		if (userData.password) {
			updateData.password = hashPassword(userData.password);
		}

		await collection.updateOne({ username }, { $set: updateData });
		await invalidateUserCache(username);
		return {
			username,
			role: userData.role,
			isActive: userData.isActive,
			permissions: updateData.permissions
		};
	} catch (error) {
		log.error('Failed to update user', { username, err: error });
		throw error;
	}
}

export async function deleteUser(username) {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return false;

		const result = await collection.deleteOne({ username });
		return result.deletedCount > 0;
	} catch (error) {
		log.error('Failed to delete user', { username, err: error });
		throw error;
	}
}

export async function initializeAdmin() {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return;

		const username = env.ADMIN_USERNAME || 'admin';
		const password = env.ADMIN_PASSWORD || 'adminProd1313$$';
		const now = new Date().toISOString();
		const superAdminDoc = {
			role: 'admin',
			isActive: true,
			permissions: FULL_ACCESS_PERMISSIONS,
			updatedAt: now
		};

		const adminExists = await collection.findOne({ username });
		if (!adminExists) {
			await collection.insertOne({
				username,
				password: hashPassword(password),
				...superAdminDoc,
				createdAt: now
			});
			log.info('Super admin account created', { username });
		} else {
			await collection.updateOne({ username }, { $set: superAdminDoc });
			await invalidateUserCache(username);
			log.info('Super admin access ensured', { username });
		}
	} catch (error) {
		log.error('Failed to initialize admin', { err: error });
	}
}

export async function seedEventsIfEmpty() {
	try {
		const collection = await getEventsCollection();
		if (!collection) return;

		const count = await collection.countDocuments();
		if (count > 0) return;

		const now = new Date().toISOString();
		const docs = SEED_EVENTS.map((event) => ({
			...event,
			createdAt: now,
			updatedAt: now
		}));
		await collection.insertMany(docs);
		log.info('Seeded default events', { count: docs.length });
	} catch (error) {
		log.error('Failed to seed events', { err: error });
	}
}

export async function verifyAdminFromDB(username, password) {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return null;

		const user = await collection.findOne({ username });
		if (user && user.isActive && verifyPassword(password, user.password)) {
			if (!user.password.includes(':')) {
				await collection.updateOne({ username }, { $set: { password: hashPassword(password) } });
			}
			const role = user.role || 'admin';
			return {
				username: user.username,
				role,
				permissions: resolveUserPermissions(role, user.permissions)
			};
		}
		return null;
	} catch (error) {
		log.error('Failed to verify admin credentials', { username, err: error });
		return null;
	}
}
