// Generates poster-style images for event banners using Canvas
// Falls back to generated art if no poster URL is provided

const DOMAIN_COLORS = {
	'💃': ['#be185d', '#fb7185'],
	'🎭': ['#f97316', '#facc15'],
	'🎵': ['#7c3aed', '#22c55e'],
	'📖': ['#0f766e', '#0ea5e9'],
	'🎤': ['#7c3aed', '#6366f1'],
	'🎪': ['#dc2626', '#f97316'],
	'🎨': ['#8b5cf6', '#ec4899'],
	'🏆': ['#f59e0b', '#f97316'],
	'📽️': ['#1d4ed8', '#38bdf8'],
	'🎮': ['#059669', '#10b981'],
	'📅': ['#6366f1', '#8b5cf6']
};

const DEFAULT_COLORS = ['#6366f1', '#8b5cf6'];

function getColors(domain) {
	return DOMAIN_COLORS[domain] || DEFAULT_COLORS;
}

export function generatePosterUrl(event) {
	if (event.poster) return event.poster;
	// Return a data URI generator function call — will be called at runtime
	return null;
}

export async function createPosterCanvas(event, size = 240) {
	const canvas = document.createElement('canvas');
	canvas.width = size;
	canvas.height = size;
	const ctx = canvas.getContext('2d');

	const colors = getColors(event.domain);
	const gradient = ctx.createLinearGradient(0, 0, size, size);
	gradient.addColorStop(0, colors[0]);
	gradient.addColorStop(1, colors[1]);
	ctx.fillStyle = gradient;
	ctx.beginPath();
	ctx.roundRect(0, 0, size, size, 16);
	ctx.fill();

	// Decorative circles
	ctx.globalAlpha = 0.15;
	ctx.fillStyle = '#ffffff';
	ctx.beginPath();
	ctx.arc(size * 0.8, size * 0.2, size * 0.25, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath();
	ctx.arc(size * 0.15, size * 0.85, size * 0.2, 0, Math.PI * 2);
	ctx.fill();
	ctx.globalAlpha = 1;

	// Domain emoji
	const fontSize = size * 0.3;
	ctx.font = `${fontSize}px serif`;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.fillText(event.domain || '📅', size / 2, size * 0.32);

	// Title
	const titleSize = size * 0.08;
	ctx.font = `bold ${titleSize}px -apple-system, sans-serif`;
	ctx.fillStyle = '#ffffff';
	ctx.textBaseline = 'bottom';

	const title = event.title || 'Event';
	const maxWidth = size * 0.85;
	const lines = wrapText(ctx, title, maxWidth);
	const lineHeight = titleSize * 1.3;
	const startY = size * 0.72 + (lines.length - 1) * lineHeight / 2;

	lines.forEach((line, i) => {
		ctx.fillText(line, size / 2, startY + i * lineHeight);
	});

	return canvas;
}

function wrapText(ctx, text, maxWidth) {
	if (ctx.measureText(text).width <= maxWidth) return [text];
	const words = text.split(' ');
	const lines = [];
	let current = '';
	for (const word of words) {
		const test = current ? current + ' ' + word : word;
		if (ctx.measureText(test).width <= maxWidth) {
			current = test;
		} else {
			if (current) lines.push(current);
			current = word;
		}
	}
	if (current) lines.push(current);
	return lines;
}

export function posterUrlFromEvent(event) {
	if (event.poster) return event.poster;
	return null;
}
