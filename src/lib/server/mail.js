import nodemailer from 'nodemailer';
import { getMongoDb } from './db.js';
import { createLogger } from './logger.js';

const log = createLogger('mail');

const SETTINGS_KEY = 'smtp';
const DEFAULT_GREETING = 'Greetings from CAPS Kengeri';

/** @typedef {{
 *   host?: string,
 *   port?: number,
 *   secure?: boolean,
 *   user?: string,
 *   pass?: string,
 *   fromEmail?: string,
 *   fromName?: string,
 *   greeting?: string,
 *   enabled?: boolean
 * }} SmtpSettings */

export async function getSmtpSettings() {
	try {
		const db = await getMongoDb();
		if (!db) return defaultSmtpSettings();
		const doc = await db.collection('app_settings').findOne({ key: SETTINGS_KEY });
		return { ...defaultSmtpSettings(), ...(doc?.value || {}) };
	} catch (err) {
		log.warn('Failed to load SMTP settings', { err });
		return defaultSmtpSettings();
	}
}

export function defaultSmtpSettings() {
	return {
		host: '',
		port: 587,
		secure: false,
		user: '',
		pass: '',
		fromEmail: '',
		fromName: 'CAPS Kengeri Campus Navigator',
		greeting: DEFAULT_GREETING,
		enabled: false
	};
}

/** @param {SmtpSettings} settings */
export async function saveSmtpSettings(settings) {
	const db = await getMongoDb();
	if (!db) throw new Error('Database unavailable');

	const value = {
		host: String(settings.host || '').trim(),
		port: Number(settings.port) || 587,
		secure: settings.secure === true,
		user: String(settings.user || '').trim(),
		pass: String(settings.pass || ''),
		fromEmail: String(settings.fromEmail || '').trim(),
		fromName: String(settings.fromName || 'CAPS Kengeri Campus Navigator').trim(),
		greeting: String(settings.greeting || DEFAULT_GREETING).trim() || DEFAULT_GREETING,
		enabled: settings.enabled === true
	};

	await db.collection('app_settings').updateOne(
		{ key: SETTINGS_KEY },
		{ $set: { key: SETTINGS_KEY, value, updatedAt: new Date().toISOString() } },
		{ upsert: true }
	);
	return { ...value, pass: value.pass ? '********' : '' };
}

/** Public shape for admin UI (mask password). */
export async function getSmtpSettingsForAdmin() {
	const s = await getSmtpSettings();
	return {
		...s,
		pass: s.pass ? '********' : '',
		hasPassword: Boolean(s.pass)
	};
}

/**
 * @param {{ to: string, subject: string, text: string, html?: string }} opts
 */
export async function sendMail(opts) {
	const settings = await getSmtpSettings();
	if (!settings.enabled) {
		throw new Error('SMTP is not enabled. Configure it in Admin → Email settings.');
	}
	if (!settings.host || !settings.fromEmail) {
		throw new Error('SMTP host and from email are required.');
	}

	const transporter = nodemailer.createTransport({
		host: settings.host,
		port: settings.port,
		secure: settings.secure,
		auth: settings.user
			? {
					user: settings.user,
					pass: settings.pass
				}
			: undefined
	});

	const from = settings.fromName
		? `"${settings.fromName}" <${settings.fromEmail}>`
		: settings.fromEmail;

	await transporter.sendMail({
		from,
		to: opts.to,
		subject: opts.subject,
		text: opts.text,
		html: opts.html || undefined
	});
}

/**
 * @param {{
 *   to: string,
 *   contactName?: string,
 *   eventTitle: string,
 *   eventDate?: string,
 *   username: string,
 *   password: string,
 *   loginUrl: string,
 *   accessUntil: string
 * }} payload
 */
export async function sendEventAccessEmail(payload) {
	const settings = await getSmtpSettings();
	const greeting = settings.greeting || DEFAULT_GREETING;
	const name = payload.contactName ? ` ${payload.contactName}` : '';
	const dateLine = payload.eventDate ? ` scheduled for ${payload.eventDate}` : '';

	const text = `${greeting},

Dear${name},

You have been granted limited access to manage the event "${payload.eventTitle}"${dateLine} on Campus Navigator.

Login: ${payload.loginUrl}
Username: ${payload.username}
Temporary password: ${payload.password}

Your access is valid through ${payload.accessUntil} (event day inclusive). From the next day, access expires automatically.
If you are linked to more than one event, access lasts until the latest event date among your assignments.

With this access you can:
- Update details for your assigned event(s) when required
- Stop showing an event on the public map
- Request route / entrance / building blocks (these require Super Admin approval before they apply)

Please keep your credentials private. Contact CAPS Kengeri if you need help.

Thank you,
CAPS Kengeri`;

	const html = `<p>${escapeHtml(greeting)},</p>
<p>Dear${escapeHtml(name)},</p>
<p>You have been granted limited access to manage the event <strong>${escapeHtml(payload.eventTitle)}</strong>${escapeHtml(dateLine)} on Campus Navigator.</p>
<p><strong>Login:</strong> <a href="${escapeHtml(payload.loginUrl)}">${escapeHtml(payload.loginUrl)}</a><br/>
<strong>Username:</strong> ${escapeHtml(payload.username)}<br/>
<strong>Temporary password:</strong> ${escapeHtml(payload.password)}</p>
<p>Your access is valid through <strong>${escapeHtml(payload.accessUntil)}</strong> (event day inclusive). From the next day, access expires automatically.<br/>
If you are linked to more than one event, access lasts until the latest event date among your assignments.</p>
<ul>
<li>Update details for your assigned event(s) when required</li>
<li>Stop showing an event on the public map</li>
<li>Request route / entrance / building blocks (require Super Admin approval)</li>
</ul>
<p>Please keep your credentials private. Contact CAPS Kengeri if you need help.</p>
<p>Thank you,<br/>CAPS Kengeri</p>`;

	await sendMail({
		to: payload.to,
		subject: `CAPS Kengeri — access for event "${payload.eventTitle}"`,
		text,
		html
	});
}

function escapeHtml(s) {
	return String(s || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}
