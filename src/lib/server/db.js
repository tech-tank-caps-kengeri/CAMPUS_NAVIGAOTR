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

let clientPromise;
let redisClient;
let redisClientPromise;
let lastMongoErrorMessage = '';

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

let hasLoggedMongoUri = false;

function getMongoUri() {
	const uri = env.MONGODB_URI || process.env.MONGODB_URI || process.env.MONGO_URI;
	if (!uri) {
		if (!hasLoggedMongoUri) {
			console.warn('MongoDB URI is not configured. Set MONGODB_URI or MONGO_URI to enable MongoDB.');
			console.debug('Available env keys:', Object.keys(process.env).filter((k) => k.toUpperCase().includes('MONGO') || k.toUpperCase().includes('DB')).join(', '));
			hasLoggedMongoUri = true;
		}
		return null;
	}

	if (!hasLoggedMongoUri) {
		console.info('Using MongoDB URI from environment:', maskConnectionUrl(uri));
		hasLoggedMongoUri = true;
	}
	return uri;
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

export async function getRedisClient() {
	if (redisClient) return redisClient;

	if (!redisClientPromise) {
		redisClientPromise = (async () => {
			const url = env.REDIS_URL
				? env.REDIS_URL
				: env.REDIS_HOST
					? env.REDIS_PASSWORD
						? `redis://:${env.REDIS_PASSWORD}@${env.REDIS_HOST}:${env.REDIS_PORT || 6379}`
						: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT || 6379}`
				: 'redis://localhost:6379';

			if (!env.REDIS_URL && !env.REDIS_HOST) {
				console.warn('Redis connection settings not provided. Falling back to default localhost:6379.');
				console.warn('process.env.REDIS_HOST:', process.env.REDIS_HOST);
				console.warn('process.env.REDIS_PORT:', process.env.REDIS_PORT);
				console.warn('process.env.REDIS_PASSWORD:', process.env.REDIS_PASSWORD);
			} else {
				console.info('Connecting to Redis at', maskConnectionUrl(url));
			}

			const client = createClient({ url });
			client.on('error', (err) => console.error('Redis Client Error', err));
			client.on('connect', () => console.info('Redis client connected successfully'));
			
			try {
				await client.connect();
				redisClient = client;
				return client;
			} catch (error) {
				console.error('Redis connection failed:', error, 'Connection URL:', maskConnectionUrl(url));
				redisClientPromise = null;
				throw error;
			}
		})();
	}
	return redisClientPromise;
}

async function getEventsCollection() {
	const uri = getMongoUri();
	if (!uri) {
		console.warn('Skipping MongoDB events collection because MONGODB_URI is missing.');
		return null;
	}

	if (!clientPromise) {
		console.info('Connecting to MongoDB using', maskConnectionUrl(uri));
		const client = new MongoClient(uri, {
			directConnection: env.MONGODB_DIRECT_CONNECTION !== 'false',
			tls: env.MONGODB_TLS === 'true',
			maxPoolSize: 5,
			connectTimeoutMS: 5000,
			serverSelectionTimeoutMS: 5000
		});
		clientPromise = client.connect().catch((error) => {
			clientPromise = null;
			console.error('MongoDB connection failed:', error);
			throw error;
		});
	}

	const client = await clientPromise;
	return client.db(getDatabaseName(uri)).collection(COLLECTION_NAME);
}

async function getAdminsCollection() {
	const uri = getMongoUri();
	if (!uri) {
		console.warn('Skipping MongoDB admins collection because MONGODB_URI is missing.');
		return null;
	}

	if (!clientPromise) {
		console.info('Connecting to MongoDB using', maskConnectionUrl(uri));
		const client = new MongoClient(uri, {
			directConnection: env.MONGODB_DIRECT_CONNECTION !== 'false',
			tls: env.MONGODB_TLS === 'true',
			maxPoolSize: 5,
			connectTimeoutMS: 5000,
			serverSelectionTimeoutMS: 5000
		});
		clientPromise = client.connect().catch((error) => {
			clientPromise = null;
			console.error('MongoDB connection failed:', error);
			throw error;
		});
	}

	const client = await clientPromise;
	return client.db(getDatabaseName(uri)).collection('admins');
}

function logMongoFallback(operation, error) {
	const message = error?.message ?? String(error);
	if (message === lastMongoErrorMessage) return;

	lastMongoErrorMessage = message;
	console.error(`${operation}; using Redis cache: ${message}`);
}

function normalizeEvent(event) {
	if (!event) return null;
	const { _id, ...rest } = event;
	return rest;
}

export async function getEvents() {
	try {
		const redis = await getRedisClient();
		if (redis) {
			const cached = await redis.get(EVENTS_CACHE_KEY);
			if (cached) {
				return JSON.parse(cached);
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

		if (redis) {
			await redis.set(EVENTS_CACHE_KEY, JSON.stringify(list), { EX: 3600 });
		}
		return list;
	} catch (error) {
		logMongoFallback('Error reading events', error);
		return eventsData;
	}
}

export async function getEventById(id) {
	try {
		const redis = await getRedisClient();
		const cached = await redis.get(`${EVENT_CACHE_PREFIX}${id}`);
		if (cached) {
			return JSON.parse(cached);
		}

		const collection = await getEventsCollection();
		if (!collection) {
			return null;
		}

		const event = normalizeEvent(await collection.findOne({ id }));
		if (event) {
			await redis.set(`${EVENT_CACHE_PREFIX}${id}`, JSON.stringify(event), { EX: 3600 });
		}
		return event;
	} catch (error) {
		logMongoFallback('Error reading event', error);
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
			await redis.del(EVENTS_CACHE_KEY);
		} else {
			const cached = await redis.get(EVENTS_CACHE_KEY);
			const list = cached ? JSON.parse(cached) : [];
			list.unshift(newEvent);
			await redis.set(EVENTS_CACHE_KEY, JSON.stringify(list), { EX: 3600 });
		}

		await redis.set(`${EVENT_CACHE_PREFIX}${newEvent.id}`, JSON.stringify(newEvent), { EX: 3600 });
		return newEvent;
	} catch (error) {
		logMongoFallback('Error creating event', error);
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
			const cached = await redis.get(EVENTS_CACHE_KEY);
			const list = cached ? JSON.parse(cached) : [];
			const index = list.findIndex((event) => event.id === id);
			if (index === -1) return null;
			list[index] = update;
			await redis.set(EVENTS_CACHE_KEY, JSON.stringify(list), { EX: 3600 });
			updated = update;
		}

		await redis.set(`${EVENT_CACHE_PREFIX}${id}`, JSON.stringify(update), { EX: 3600 });
		if (collection) {
			await redis.del(EVENTS_CACHE_KEY);
		}

		return updated;
	} catch (error) {
		logMongoFallback('Error updating event', error);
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
			await redis.del(EVENTS_CACHE_KEY);
		} else {
			const cached = await redis.get(EVENTS_CACHE_KEY);
			const list = cached ? JSON.parse(cached) : [];
			const filtered = list.filter((event) => event.id !== id);
			deleted = filtered.length !== list.length;
			if (deleted) {
				await redis.set(EVENTS_CACHE_KEY, JSON.stringify(filtered), { EX: 3600 });
			}
		}

		await redis.del(`${EVENT_CACHE_PREFIX}${id}`);
		return deleted;
	} catch (error) {
		logMongoFallback('Error deleting event', error);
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
		console.error('Error getting users:', error);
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
		console.error('Error creating user:', error);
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
		console.error('Error updating user:', error);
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
		console.error('Error deleting user:', error);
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
		console.error('Error initializing admin:', error);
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
		console.error('Error verifying admin:', error);
		return null;
	}
}
