import { json } from '@sveltejs/kit';
import { canManageSmtp } from '$lib/server/auth.js';
import {
	getSmtpSettingsForAdmin,
	saveSmtpSettings,
	getSmtpSettings,
	sendMail
} from '$lib/server/mail.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.settings.smtp');

/** @type {import('./$types').RequestHandler} */
export async function GET({ cookies }) {
	if (!(await canManageSmtp(cookies))) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}
	const settings = await getSmtpSettingsForAdmin();
	return json(settings);
}

/** @type {import('./$types').RequestHandler} */
export async function PUT({ request, cookies }) {
	if (!(await canManageSmtp(cookies))) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	try {
		const body = await request.json();
		const current = await getSmtpSettings();
		const next = {
			...current,
			...body,
			// Keep existing password if UI sent masked value
			pass:
				!body.pass || body.pass === '********' ? current.pass : String(body.pass)
		};
		const saved = await saveSmtpSettings(next);
		return json(saved);
	} catch (err) {
		log.error('Failed to save SMTP settings', { err });
		return json({ error: err?.message || 'Failed to save' }, { status: 500 });
	}
}

/** Optional test email: POST { to } */
/** @type {import('./$types').RequestHandler} */
export async function POST({ request, cookies }) {
	if (!(await canManageSmtp(cookies))) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	try {
		const body = await request.json();
		const to = String(body.to || '').trim();
		if (!to) return json({ error: 'to email required' }, { status: 400 });

		const settings = await getSmtpSettings();
		await sendMail({
			to,
			subject: 'CAPS Kengeri — SMTP test',
			text: `${settings.greeting || 'Greetings from CAPS Kengeri'},\n\nThis is a test email from Campus Navigator SMTP settings.\n\nThank you,\nCAPS Kengeri`
		});
		return json({ ok: true });
	} catch (err) {
		log.error('SMTP test failed', { err });
		return json({ error: err?.message || 'Send failed' }, { status: 500 });
	}
}
