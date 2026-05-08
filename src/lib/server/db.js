import { env } from '$env/dynamic/private';
import { MongoClient } from 'mongodb';
import { createClient } from 'redis';

const COLLECTION_NAME = 'events';
const EVENTS_CACHE_KEY = 'events';
const EVENT_CACHE_PREFIX = 'event:';

let clientPromise;
let redisClient;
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

if (!env.MONGODB_URI) {
    console.warn('MONGODB_URI check:', JSON.stringify({
        via_env: env.MONGODB_URI,
        via_process: process.env.MONGODB_URI,
        all_mongo_keys: Object.keys(process.env).filter(k => k.includes('MONGO')),
        all_env_keys: Object.keys(process.env) // log ALL env keys so we can see what's actually there
    }));

    // Try fallback to process.env directly
    const fallbackUri = process.env.MONGODB_URI || process.env.MONGO_URI;
    if (fallbackUri) {
        console.warn('Found MongoDB URI via process.env fallback:', fallbackUri.substring(0, 20) + '...'); // masked
        return fallbackUri;
    }

    console.warn('No MongoDB URI found anywhere. All env keys:', Object.keys(process.env).join(', '));
    return null;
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

		redisClient = createClient({ url });
		redisClient.on('error', (err) => console.error('Redis Client Error', err));
		redisClient.on('connect', () => console.info('Redis client connected successfully'));
		try {
			await redisClient.connect();
		} catch (error) {
			console.error('Redis connection failed:', error, 'Connection URL:', maskConnectionUrl(url));
			throw error;
		}
	}
	return redisClient;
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
		const cached = await redis.get(EVENTS_CACHE_KEY);
		if (cached) {
			return JSON.parse(cached);
		}

		const collection = await getEventsCollection();
		if (!collection) {
			return [];
		}

		const events = await collection.find({}).sort({ createdAt: -1 }).toArray();
		const normalizedEvents = events.map(normalizeEvent);

		await redis.set(EVENTS_CACHE_KEY, JSON.stringify(normalizedEvents), { EX: 3600 });
		return normalizedEvents;
	} catch (error) {
		logMongoFallback('Error reading events', error);
		return [];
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
			if (!result?.value) return null;
			updated = normalizeEvent(result.value);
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

	return errors;
}

export async function initializeAdmin() {
	try {
		const collection = await getAdminsCollection();
		if (!collection) return;

		const username = env.ADMIN_USERNAME;
		const password = env.ADMIN_PASSWORD;

		if (!username || !password) {
			console.log('ADMIN_USERNAME and ADMIN_PASSWORD are not configured; skipping admin auto-creation.');
			return;
		}

		const adminExists = await collection.findOne({ username });
		if (!adminExists) {
			await collection.insertOne({
				username,
				password,
				isActive: false,
				createdAt: new Date().toISOString()
			});
			console.log('Admin user created in DB. Please set isActive: true to allow login.');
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
