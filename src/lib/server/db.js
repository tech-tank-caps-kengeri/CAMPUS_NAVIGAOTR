import { env } from '$env/dynamic/private';
import { MongoClient } from 'mongodb';
import { createClient } from 'redis';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import eventsData from './data/events.json';

const EVENTS_FILE = path.resolve('src/lib/server/data/events.json');

const COLLECTION_NAME = 'events';
const EVENTS_CACHE_KEY = 'events';
const EVENT_CACHE_PREFIX = 'event:';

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
async function getMongoDb() {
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
			console.info('[MongoDB] Initializing persistent connection pool:', maskConnectionUrl(uri));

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
			console.info(`[MongoDB] Connected successfully to database: "${dbName}"`);

			// Setup keep-alive ping interval to prevent cloud NAT / firewall drops during zero load
			if (!mongoHeartbeatInterval) {
				mongoHeartbeatInterval = setInterval(async () => {
					if (globalMongoClient && globalMongoDb) {
						try {
							await globalMongoDb.command({ ping: 1 });
						} catch (err) {
							console.warn('[MongoDB KeepAlive] Ping failed, attempting pool self-heal:', err?.message || err);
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
			console.error('[MongoDB] Connection pool initialization failed:', error?.message || error);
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

async function getAdminsCollection() {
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
				console.warn('[Redis] Connection warning (using fallback):', err?.message || err);
				lastRedisErrorLog = now;
			}
			redisAvailable = false;
		});

		client.on('connect', () => {
			console.info('[Redis] Connected successfully');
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
							console.warn('[Redis KeepAlive] Heartbeat ping failed:', pingErr?.message || pingErr);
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
				console.warn('[Redis] Not available, falling back to database/direct storage.');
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
			} catch (e) {
				// Redis read error; proceed to MongoDB
			}
		}

		const collection = await getEventsCollection();
		let list = [];
		if (collection) {
			const events = await collection.find({}).sort({ createdAt: -1 }).toArray();
			list = events.map(normalizeEvent);
		} else {
			list = eventsData;
		}

		if (redis && redis.isOpen) {
			try {
				await redis.set(EVENTS_CACHE_KEY, JSON.stringify(list), { EX: 3600 });
			} catch (e) {
				// Non-fatal cache write failure
			}
		}
		return list;
	} catch (error) {
		console.warn('Error reading events:', error?.message || error);
		return eventsData;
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
		console.warn('Error reading event by id:', error?.message || error);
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

		if (collection) {
			await collection.insertOne(newEvent);
			if (redis && redis.isOpen) {
				try { await redis.del(EVENTS_CACHE_KEY); } catch (e) {}
			}
		} else {
			if (redis && redis.isOpen) {
				try {
					const cached = await redis.get(EVENTS_CACHE_KEY);
					const list = cached ? JSON.parse(cached) : [];
					list.unshift(newEvent);
					await redis.set(EVENTS_CACHE_KEY, JSON.stringify(list), { EX: 3600 });
				} catch (e) {}
			}
		}

		if (redis && redis.isOpen) {
			try {
				await redis.set(`${EVENT_CACHE_PREFIX}${newEvent.id}`, JSON.stringify(newEvent), { EX: 3600 });
			} catch (e) {}
		}
		return newEvent;
	} catch (error) {
		console.error('Error creating event:', error?.message || error);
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

		if (collection) {
			const result = await collection.findOneAndUpdate(
				{ id },
				{ $set: update },
				{ returnDocument: 'after' }
			);
			const doc = result && (result.value !== undefined ? result.value : result);
			if (!doc) return null;
			updated = normalizeEvent(doc);
		} else {
			if (redis && redis.isOpen) {
				try {
					const cached = await redis.get(EVENTS_CACHE_KEY);
					const list = cached ? JSON.parse(cached) : [];
					const index = list.findIndex((event) => event.id === id);
					if (index === -1) return null;
					list[index] = update;
					await redis.set(EVENTS_CACHE_KEY, JSON.stringify(list), { EX: 3600 });
				} catch (e) {}
			}
			updated = update;
		}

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
		console.error('Error updating event:', error?.message || error);
		return null;
	}
}

export async function deleteEvent(id) {
	try {
		const redis = await getRedisClient();
		const collection = await getEventsCollection();
		let deleted = false;

		if (collection) {
			const result = await collection.deleteOne({ id });
			deleted = result.deletedCount > 0;
			if (redis && redis.isOpen) {
				try { await redis.del(EVENTS_CACHE_KEY); } catch (e) {}
			}
		} else {
			if (redis && redis.isOpen) {
				try {
					const cached = await redis.get(EVENTS_CACHE_KEY);
					const list = cached ? JSON.parse(cached) : [];
					const filtered = list.filter((event) => event.id !== id);
					deleted = filtered.length !== list.length;
					if (deleted) {
						await redis.set(EVENTS_CACHE_KEY, JSON.stringify(filtered), { EX: 3600 });
					}
				} catch (e) {}
			}
		}

		if (redis && redis.isOpen) {
			try { await redis.del(`${EVENT_CACHE_PREFIX}${id}`); } catch (e) {}
		}
		return deleted;
	} catch (error) {
		console.error('Error deleting event:', error?.message || error);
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

export async function getUsers() {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return [];
		const users = await collection.find({}).project({ password: 0 }).toArray();
		return users.map(user => {
			const { _id, ...rest } = user;
			return rest;
		});
	} catch (error) {
		console.error('Error getting users:', error?.message || error);
		return [];
	}
}

export async function createUser(userData) {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return null;
		
		const existingUser = await collection.findOne({ username: userData.username });
		if (existingUser) throw new Error('User already exists');

		const newUser = {
			username: userData.username,
			password: hashPassword(userData.password),
			role: userData.role || 'viewer',
			isActive: userData.isActive !== false,
			createdAt: new Date().toISOString(),
			updatedAt: new Date().toISOString()
		};

		await collection.insertOne(newUser);
		const { password, ...userWithoutPassword } = newUser;
		return userWithoutPassword;
	} catch (error) {
		console.error('Error creating user:', error?.message || error);
		throw error;
	}
}

export async function updateUser(username, userData) {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return null;

		const updateData = {
			role: userData.role,
			isActive: userData.isActive,
			updatedAt: new Date().toISOString()
		};

		if (userData.password) {
			updateData.password = hashPassword(userData.password);
		}

		await collection.updateOne({ username }, { $set: updateData });
		return { username, role: userData.role, isActive: userData.isActive };
	} catch (error) {
		console.error('Error updating user:', error?.message || error);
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
		console.error('Error deleting user:', error?.message || error);
		throw error;
	}
}

export async function initializeAdmin() {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return;

		const username = env.ADMIN_USERNAME || 'admin';
		const password = env.ADMIN_PASSWORD || 'adminProd1313$$';

		const adminExists = await collection.findOne({ username });
		if (!adminExists) {
			await collection.insertOne({
				username,
				password: hashPassword(password),
				role: 'admin',
				isActive: true,
				createdAt: new Date().toISOString()
			});
			console.log('Default admin user created.');
		}
	} catch (error) {
		console.error('Error initializing admin:', error?.message || error);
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
			return {
				username: user.username,
				role: user.role || 'admin'
			};
		}
		return null;
	} catch (error) {
		console.error('Error verifying admin:', error?.message || error);
		return null;
	}
}
