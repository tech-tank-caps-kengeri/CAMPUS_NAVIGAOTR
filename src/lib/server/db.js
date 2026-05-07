import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from '$env/dynamic/private';
import { MongoClient } from 'mongodb';
import { createClient } from 'redis';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EVENTS_FILE = path.join(__dirname, 'data', 'events.json');
const COLLECTION_NAME = 'events';
const EVENTS_CACHE_KEY = 'events';
const EVENT_CACHE_PREFIX = 'event:';

let clientPromise;
let redisClient;
let lastMongoErrorMessage = '';

function getMongoUri() {
	return env.MONGODB_URI;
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

async function getRedisClient() {
	if (!redisClient) {
		const redisConfig = {
			host: env.REDIS_HOST || 'localhost',
			port: parseInt(env.REDIS_PORT) || 6379,
		};

		if (env.REDIS_PASSWORD) {
			redisConfig.password = env.REDIS_PASSWORD;
		}

		redisClient = createClient(redisConfig);

		redisClient.on('error', (err) => console.error('Redis Client Error', err));

		await redisClient.connect();
	}
	return redisClient;
}

async function getEventsCollection() {
	const uri = getMongoUri();
	if (!uri) return null;

	if (!clientPromise) {
		const client = new MongoClient(uri, {
			directConnection: env.MONGODB_DIRECT_CONNECTION !== 'false',
			tls: env.MONGODB_TLS === 'true',
			maxPoolSize: 5,
			connectTimeoutMS: 5000,
			serverSelectionTimeoutMS: 5000
		});
		clientPromise = client.connect().catch((error) => {
			clientPromise = null;
			throw error;
		});
	}

	const client = await clientPromise;
	return client.db(getDatabaseName(uri)).collection(COLLECTION_NAME);
}

async function getAdminsCollection() {
	const uri = getMongoUri();
	if (!uri) return null;

	if (!clientPromise) {
		const client = new MongoClient(uri, {
			directConnection: env.MONGODB_DIRECT_CONNECTION !== 'false',
			tls: env.MONGODB_TLS === 'true',
			maxPoolSize: 5,
			connectTimeoutMS: 5000,
			serverSelectionTimeoutMS: 5000
		});
		clientPromise = client.connect().catch((error) => {
			clientPromise = null;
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

async function migrateEventsToRedis() {
	try {
		const redis = await getRedisClient();
		const cached = await redis.get(EVENTS_CACHE_KEY);
		if (cached) return; // Already migrated

		// Load from JSON file
		let events = [];
		try {
			const data = fs.readFileSync(EVENTS_FILE, 'utf-8');
			events = JSON.parse(data);
		} catch (error) {
			console.log('No local events file found, starting fresh');
		}

		// Store in Redis
		await redis.set(EVENTS_CACHE_KEY, JSON.stringify(events), { EX: 3600 }); // Cache for 1 hour

		// Store individual events
		for (const event of events) {
			await redis.set(`${EVENT_CACHE_PREFIX}${event.id}`, JSON.stringify(event), { EX: 3600 });
		}

		console.log(`Migrated ${events.length} events to Redis`);
	} catch (error) {
		console.error('Error migrating events to Redis:', error);
	}
}

function normalizeEvent(event) {
	if (!event) return null;
	const { _id, ...rest } = event;
	return rest;
}

export async function getEvents() {
	try {
		await migrateEventsToRedis();
		const redis = await getRedisClient();
		const cached = await redis.get(EVENTS_CACHE_KEY);
		if (cached) {
			return JSON.parse(cached);
		}

		// Fallback to MongoDB if no cache
		const collection = await getEventsCollection();
		if (!collection) {
			return [];
		}

		const events = await collection.find({}).sort({ createdAt: -1 }).toArray();
		const normalizedEvents = events.map(normalizeEvent);

		// Cache the result
		await redis.set(EVENTS_CACHE_KEY, JSON.stringify(normalizedEvents), { EX: 3600 });
		return normalizedEvents;
	} catch (error) {
		logMongoFallback('Error reading events', error);
		return [];
	}
}

export async function getEventById(id) {
	try {
		await migrateEventsToRedis();
		const redis = await getRedisClient();
		const cached = await redis.get(`${EVENT_CACHE_PREFIX}${id}`);
		if (cached) {
			return JSON.parse(cached);
		}

		// Fallback to MongoDB
		const collection = await getEventsCollection();
		if (!collection) {
			return null;
		}

		const event = normalizeEvent(await collection.findOne({ id }));

		// Cache the result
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
		await migrateEventsToRedis();
		const redis = await getRedisClient();

		// Save to MongoDB first
		const collection = await getEventsCollection();
		if (collection) {
			await collection.insertOne(newEvent);
		}

		// Cache the new event
		await redis.set(`${EVENT_CACHE_PREFIX}${newEvent.id}`, JSON.stringify(newEvent), { EX: 3600 });

		// Invalidate events list cache
		await redis.del(EVENTS_CACHE_KEY);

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
		await migrateEventsToRedis();
		const redis = await getRedisClient();

		// Update in MongoDB
		const collection = await getEventsCollection();
		if (collection) {
			const result = await collection.findOneAndUpdate(
				{ id },
				{ $set: update },
				{ returnDocument: 'after' }
			);
			if (!result) return null;
		}

		// Update cache
		await redis.set(`${EVENT_CACHE_PREFIX}${id}`, JSON.stringify(update), { EX: 3600 });

		// Invalidate events list cache
		await redis.del(EVENTS_CACHE_KEY);

		return update;
	} catch (error) {
		logMongoFallback('Error updating event', error);
		return null;
	}
}

export async function deleteEvent(id) {
	try {
		await migrateEventsToRedis();
		const redis = await getRedisClient();

		// Delete from MongoDB
		const collection = await getEventsCollection();
		let deleted = false;
		if (collection) {
			const result = await collection.deleteOne({ id });
			deleted = result.deletedCount > 0;
		}

		// Remove from cache
		await redis.del(`${EVENT_CACHE_PREFIX}${id}`);
		await redis.del(EVENTS_CACHE_KEY);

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

	return errors;
}

export async function initializeAdmin() {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return;

		const adminExists = await collection.findOne({ username: 'admin' });
		if (!adminExists) {
			await collection.insertOne({
				username: 'admin',
				password: 'adminProd1313$$', // In production this should be hashed
				isActive: false, // Flag must be turned on in DB to allow login
				createdAt: new Date().toISOString()
			});
			console.log('Dummy admin created in DB. Please set isActive: true to allow login.');
		}
	} catch (error) {
		console.error('Error initializing admin:', error);
	}
}

export async function verifyAdminFromDB(username, password) {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return false;

		const admin = await collection.findOne({ username, password });
		if (admin && admin.isActive) {
			return true;
		}
		return false;
	} catch (error) {
		console.error('Error verifying admin:', error);
		return false;
	}
}
