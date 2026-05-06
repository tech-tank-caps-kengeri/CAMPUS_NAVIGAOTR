import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from '$env/dynamic/private';
import { MongoClient } from 'mongodb';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EVENTS_FILE = path.join(__dirname, 'data', 'events.json');
const COLLECTION_NAME = 'events';

let clientPromise;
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
	console.error(`${operation}; using local fallback: ${message}`);
}

function readLocalEvents() {
	try {
		const data = fs.readFileSync(EVENTS_FILE, 'utf-8');
		return JSON.parse(data);
	} catch (error) {
		console.error('Error reading local events:', error);
		return [];
	}
}

function saveLocalEvents(events) {
	try {
		const dir = path.dirname(EVENTS_FILE);
		if (!fs.existsSync(dir)) {
			fs.mkdirSync(dir, { recursive: true });
		}
		fs.writeFileSync(EVENTS_FILE, JSON.stringify(events, null, 2), 'utf-8');
		return true;
	} catch (error) {
		console.error('Error saving local events:', error);
		return false;
	}
}

function normalizeEvent(event) {
	if (!event) return null;
	const { _id, ...rest } = event;
	return rest;
}

export async function getEvents() {
	try {
		const collection = await getEventsCollection();
		if (!collection) return readLocalEvents();

		const events = await collection.find({}).sort({ createdAt: -1 }).toArray();
		return events.map(normalizeEvent);
	} catch (error) {
		logMongoFallback('Error reading MongoDB events', error);
		return readLocalEvents();
	}
}

export async function getEventById(id) {
	try {
		const collection = await getEventsCollection();
		if (!collection) {
			return readLocalEvents().find((event) => event.id === id);
		}

		return normalizeEvent(await collection.findOne({ id }));
	} catch (error) {
		logMongoFallback('Error reading MongoDB event', error);
		return readLocalEvents().find((event) => event.id === id);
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
		const collection = await getEventsCollection();
		if (!collection) {
			const events = readLocalEvents();
			events.push(newEvent);
			saveLocalEvents(events);
			return newEvent;
		}

		await collection.insertOne(newEvent);
		return newEvent;
	} catch (error) {
		logMongoFallback('Error creating MongoDB event', error);
		const events = readLocalEvents();
		events.push(newEvent);
		saveLocalEvents(events);
		return newEvent;
	}
}

export async function updateEvent(id, eventData) {
	const update = {
		...eventData,
		id,
		updatedAt: new Date().toISOString()
	};

	try {
		const collection = await getEventsCollection();
		if (!collection) {
			return updateLocalEvent(id, update);
		}

		const result = await collection.findOneAndUpdate(
			{ id },
			{ $set: update },
			{ returnDocument: 'after' }
		);

		return normalizeEvent(result);
	} catch (error) {
		logMongoFallback('Error updating MongoDB event', error);
		return updateLocalEvent(id, update);
	}
}

function updateLocalEvent(id, update) {
	const events = readLocalEvents();
	const index = events.findIndex((event) => event.id === id);

	if (index === -1) {
		return null;
	}

	events[index] = {
		...events[index],
		...update,
		id
	};

	saveLocalEvents(events);
	return events[index];
}

export async function deleteEvent(id) {
	try {
		const collection = await getEventsCollection();
		if (!collection) {
			return deleteLocalEvent(id);
		}

		const result = await collection.deleteOne({ id });
		return result.deletedCount > 0;
	} catch (error) {
		logMongoFallback('Error deleting MongoDB event', error);
		return deleteLocalEvent(id);
	}
}

function deleteLocalEvent(id) {
	const events = readLocalEvents();
	const filteredEvents = events.filter((event) => event.id !== id);

	if (filteredEvents.length === events.length) {
		return false;
	}

	saveLocalEvents(filteredEvents);
	return true;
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
