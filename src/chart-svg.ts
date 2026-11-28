// Pure TypeScript zero-network theme-aware SVG chart renderer for Bar, Donut, Line, and Stacked Bar charts.
import {
	computeNiceAxis,
	escapeXml,
	formatNumber,
	type AggregatedChartData,
} from './chart-core';

export interface SvgRenderOptions {
	width?: number;
	height?: number;
	/** When true, emits concrete hex fills/strokes suitable for standalone exported SVG files. */
	standalone?: boolean;
}

const THEME_PALETTE: readonly string[] = [
	'var(--interactive-accent, #6366f1)',
	'var(--color-blue, #3b82f6)',
	'var(--color-green, #10b981)',
	'var(--color-orange, #f59e0b)',
	'var(--color-pink, #ec4899)',
	'var(--color-cyan, #06b6d4)',
	'var(--color-red, #ef4444)',
	'var(--color-purple, #8b5cf6)',
];

const STANDALONE_PALETTE: readonly string[] = [
	'#6366f1',
	'#3b82f6',
	'#10b981',
	'#f59e0b',
	'#ec4899',
	'#06b6d4',
	'#ef4444',
	'#8b5cf6',
];

function paletteColor(index: number, standalone: boolean): string {
	const pal = standalone ? STANDALONE_PALETTE : THEME_PALETTE;
	return pal[index % pal.length] ?? '#6366f1';
}

function truncateLabel(text: string, maxChars: number): string {
	if (text.length <= maxChars) return text;
	return `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

function themeColors(standalone: boolean): {
	bg: string;
	text: string;
	muted: string;
	grid: string;
	border: string;
} {
	if (standalone) {
		return {
			bg: '#ffffff',
			text: '#1f2937',
			muted: '#6b7280',
			grid: '#e5e7eb',
			border: '#d1d5db',
		};
	}
	return {
		bg: 'var(--background-secondary, #f8fafc)',
		text: 'var(--text-normal, #1f2937)',
		muted: 'var(--text-muted, #6b7280)',
		grid: 'var(--background-modifier-border, #e5e7eb)',
		border: 'var(--background-modifier-border, #d1d5db)',
	};
}

function fontStack(standalone: boolean): string {
	return standalone ? 'system-ui, -apple-system, sans-serif' : 'var(--font-interface, system-ui, sans-serif)';
}

function renderEmptySvg(title: string, width: number, height: number, standalone: boolean): string {
	const c = themeColors(standalone);
	const font = fontStack(standalone);
	return [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="bcc-svg" role="img" aria-label="${escapeXml(title)}">`,
		`<rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="${c.bg}" stroke="${c.border}" stroke-width="1"/>`,
		`<text x="${width / 2}" y="${height / 2 - 8}" text-anchor="middle" fill="${c.text}" font-size="14" font-weight="600" font-family="${font}">${escapeXml(title)}</text>`,
		`<text x="${width / 2}" y="${height / 2 + 14}" text-anchor="middle" fill="${c.muted}" font-size="12" font-family="${font}">No matching frontmatter records found.</text>`,
		'</svg>',
	].join('');
}

function renderBarSvg(
	data: AggregatedChartData,
	width: number,
	height: number,
	standalone: boolean,
): string {
	const c = themeColors(standalone);
	const padLeft = 56;
	const padRight = 24;
	const padTop = 44;
	const padBottom = 52;
	const plotW = Math.max(120, width - padLeft - padRight);
	const plotH = Math.max(80, height - padTop - padBottom);

	const maxVal = Math.max(0, ...data.items.map((i) => i.value));
	const axis = computeNiceAxis(maxVal, 4);

	const parts: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="bcc-svg bcc-svg-bar" role="img" aria-label="${escapeXml(data.title)}">`,
		`<rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="${c.bg}" stroke="${c.border}" stroke-width="1"/>`,
		`<text x="${padLeft}" y="26" fill="${c.text}" font-size="14" font-weight="600" font-family="${fontStack(standalone)}">${escapeXml(data.title)}</text>`,
	];

	// Y-axis gridlines and ticks
	for (const tick of axis.ticks) {
		const y = padTop + plotH - (tick / axis.max) * plotH;
		parts.push(
			`<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${padLeft + plotW}" y2="${y.toFixed(1)}" stroke="${c.grid}" stroke-width="1" stroke-dasharray="${tick === 0 ? '' : '3 3'}"/>`,
			`<text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${c.muted}" font-size="11" font-family="${fontStack(standalone)}">${escapeXml(formatNumber(tick))}</text>`,
		);
	}

	const count = data.items.length;
	const slotW = plotW / Math.max(1, count);
	const barW = Math.max(12, Math.min(56, slotW * 0.64));
	const maxLabelChars = Math.max(6, Math.floor(slotW / 7));

	data.items.forEach((item, idx) => {
		const h = Math.max(0, (Math.max(0, item.value) / axis.max) * plotH);
		const x = padLeft + idx * slotW + (slotW - barW) / 2;
		const y = padTop + plotH - h;
		const color = paletteColor(idx, standalone);
		const tip = `${item.category}: ${formatNumber(item.value)} (${item.count} note${item.count === 1 ? '' : 's'})`;

		parts.push(
			`<rect class="bcc-datum bcc-bar-rect" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1, h).toFixed(1)}" rx="4" fill="${color}" tabindex="0" data-label="${escapeXml(item.category)}" data-value="${escapeXml(formatNumber(item.value))}" data-detail="${escapeXml(tip)}"><title>${escapeXml(tip)}</title></rect>`,
			`<text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(padTop - 4, y - 5).toFixed(1)}" text-anchor="middle" fill="${c.text}" font-size="11" font-weight="600" font-family="${fontStack(standalone)}">${escapeXml(formatNumber(item.value))}</text>`,
			`<text x="${(x + barW / 2).toFixed(1)}" y="${padTop + plotH + 18}" text-anchor="middle" fill="${c.muted}" font-size="11" font-family="${fontStack(standalone)}">${escapeXml(truncateLabel(item.category, maxLabelChars))}</text>`,
		);
	});

	parts.push('</svg>');
	return parts.join('');
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
	const rad = ((angleDeg - 90) * Math.PI) / 180;
	return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function donutArcPath(
	cx: number,
	cy: number,
	outerR: number,
	innerR: number,
	startAngle: number,
	endAngle: number,
): string {
	// Clamp full 360-degree sweep so SVG arc endpoints do not collapse to the same point
	const sweep = Math.min(359.9, Math.max(0.1, endAngle - startAngle));
	const end = startAngle + sweep;
	const p1 = polarToCartesian(cx, cy, outerR, startAngle);
	const p2 = polarToCartesian(cx, cy, outerR, end);
	const p3 = polarToCartesian(cx, cy, innerR, end);
	const p4 = polarToCartesian(cx, cy, innerR, startAngle);
	const largeArc = sweep > 180 ? 1 : 0;

	return [
		`M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
		`A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
		`L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
		`A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
		'Z',
	].join(' ');
}

function renderDonutSvg(
	data: AggregatedChartData,
	width: number,
	height: number,
	standalone: boolean,
): string {
	const c = themeColors(standalone);
	const cx = Math.round(width * 0.32);
	const cy = Math.round(height * 0.54);
	const outerR = Math.min(Math.round(height * 0.34), Math.round(width * 0.24));
	const innerR = Math.round(outerR * 0.56);
	const legendX = cx + outerR + 30;
	const positiveItems = data.items.filter((i) => i.value > 0);
	const total = positiveItems.reduce((acc, i) => acc + i.value, 0);

	if (total <= 0) {
		return renderEmptySvg(data.title, width, height, standalone);
	}

	const parts: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="bcc-svg bcc-svg-donut" role="img" aria-label="${escapeXml(data.title)}">`,
		`<rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="${c.bg}" stroke="${c.border}" stroke-width="1"/>`,
		`<text x="20" y="28" fill="${c.text}" font-size="14" font-weight="600" font-family="${fontStack(standalone)}">${escapeXml(data.title)}</text>`,
	];

	let angle = 0;
	positiveItems.forEach((item, idx) => {
		const sweep = (item.value / total) * 360;
		const d = donutArcPath(cx, cy, outerR, innerR, angle, angle + sweep);
		angle += sweep;
		const color = paletteColor(idx, standalone);
		const pct = Math.round((item.value / total) * 100);
		const tip = `${item.category}: ${formatNumber(item.value)} (${pct}%, ${item.count} note${item.count === 1 ? '' : 's'})`;

		parts.push(
			`<path class="bcc-datum bcc-donut-slice" d="${d}" fill="${color}" stroke="${c.bg}" stroke-width="2" tabindex="0" data-label="${escapeXml(item.category)}" data-value="${escapeXml(formatNumber(item.value))}" data-detail="${escapeXml(tip)}"><title>${escapeXml(tip)}</title></path>`,
		);

		const ly = 58 + idx * 22;
		if (ly < height - 14) {
			parts.push(
				`<rect x="${legendX}" y="${ly - 10}" width="10" height="10" rx="2" fill="${color}"/>`,
				`<text x="${legendX + 16}" y="${ly - 1}" fill="${c.text}" font-size="11.5" font-family="${fontStack(standalone)}">${escapeXml(truncateLabel(item.category, 16))} · ${escapeXml(formatNumber(item.value))} (${pct}%)</text>`,
			);
		}
	});

	parts.push(
		`<text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="${c.text}" font-size="18" font-weight="700" font-family="${fontStack(standalone)}">${escapeXml(formatNumber(total))}</text>`,
		`<text x="${cx}" y="${cy + 15}" text-anchor="middle" fill="${c.muted}" font-size="11" font-family="${fontStack(standalone)}">Total</text>`,
		'</svg>',
	);

	return parts.join('');
}

function renderLegend(
	seriesNames: readonly string[],
	startX: number,
	y: number,
	textColor: string,
	standalone: boolean,
): string {
	const items: string[] = [];
	let curX = startX;
	seriesNames.forEach((name, idx) => {
		const color = paletteColor(idx, standalone);
		const label = truncateLabel(name, 14);
		items.push(
			`<rect x="${curX}" y="${y - 9}" width="10" height="10" rx="2" fill="${color}"/>`,
			`<text x="${curX + 14}" y="${y}" fill="${textColor}" font-size="11" font-family="${fontStack(standalone)}">${escapeXml(label)}</text>`,
		);
		curX += 24 + label.length * 6.5;
	});
	return items.join('');
}

function renderLineSvg(
	data: AggregatedChartData,
	width: number,
	height: number,
	standalone: boolean,
): string {
	const c = themeColors(standalone);
	const padLeft = 56;
	const padRight = 24;
	const padTop = 58;
	const padBottom = 48;
	const plotW = Math.max(120, width - padLeft - padRight);
	const plotH = Math.max(80, height - padTop - padBottom);

	const allVals = data.series.flatMap((s) => s.values);
	const maxVal = Math.max(0, ...allVals);
	const axis = computeNiceAxis(maxVal, 4);
	const catCount = data.categories.length;

	const parts: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="bcc-svg bcc-svg-line" role="img" aria-label="${escapeXml(data.title)}">`,
		`<rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="${c.bg}" stroke="${c.border}" stroke-width="1"/>`,
		`<text x="${padLeft}" y="24" fill="${c.text}" font-size="14" font-weight="600" font-family="${fontStack(standalone)}">${escapeXml(data.title)}</text>`,
		renderLegend(
			data.series.map((s) => s.series),
			padLeft,
			42,
			c.muted,
			standalone,
		),
	];

	for (const tick of axis.ticks) {
		const y = padTop + plotH - (tick / axis.max) * plotH;
		parts.push(
			`<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${padLeft + plotW}" y2="${y.toFixed(1)}" stroke="${c.grid}" stroke-width="1" stroke-dasharray="${tick === 0 ? '' : '3 3'}"/>`,
			`<text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${c.muted}" font-size="11" font-family="${fontStack(standalone)}">${escapeXml(formatNumber(tick))}</text>`,
		);
	}

	const xFor = (idx: number): number => {
		if (catCount <= 1) return padLeft + plotW / 2;
		return padLeft + (idx / (catCount - 1)) * plotW;
	};

	const maxLabelChars = Math.max(6, Math.floor(plotW / Math.max(1, catCount) / 7));
	data.categories.forEach((cat, idx) => {
		parts.push(
			`<text x="${xFor(idx).toFixed(1)}" y="${padTop + plotH + 18}" text-anchor="middle" fill="${c.muted}" font-size="11" font-family="${fontStack(standalone)}">${escapeXml(truncateLabel(cat, maxLabelChars))}</text>`,
		);
	});

	data.series.forEach((row, sIdx) => {
		const color = paletteColor(sIdx, standalone);
		const coords = row.values.map((val, idx) => ({
			x: xFor(idx),
			y: padTop + plotH - (Math.max(0, val) / axis.max) * plotH,
			val,
			cat: data.categories[idx] ?? '',
		}));
		const pathD = coords
			.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
			.join(' ');
		parts.push(
			`<path class="bcc-line-path" d="${pathD}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`,
		);
		for (const pt of coords) {
			const tip = `${row.series} · ${pt.cat}: ${formatNumber(pt.val)}`;
			parts.push(
				`<circle class="bcc-datum bcc-line-point" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="4.5" fill="${color}" stroke="${c.bg}" stroke-width="1.5" tabindex="0" data-label="${escapeXml(pt.cat)}" data-value="${escapeXml(formatNumber(pt.val))}" data-detail="${escapeXml(tip)}"><title>${escapeXml(tip)}</title></circle>`,
			);
		}
	});

	parts.push('</svg>');
	return parts.join('');
}

function renderStackedBarSvg(
	data: AggregatedChartData,
	width: number,
	height: number,
	standalone: boolean,
): string {
	const c = themeColors(standalone);
	const padLeft = 56;
	const padRight = 24;
	const padTop = 58;
	const padBottom = 48;
	const plotW = Math.max(120, width - padLeft - padRight);
	const plotH = Math.max(80, height - padTop - padBottom);

	const catCount = data.categories.length;
	const stackTotals = data.categories.map((_, idx) =>
		data.series.reduce((acc, s) => acc + Math.max(0, s.values[idx] ?? 0), 0),
	);
	const maxVal = Math.max(0, ...stackTotals);
	const axis = computeNiceAxis(maxVal, 4);

	const parts: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="bcc-svg bcc-svg-stacked" role="img" aria-label="${escapeXml(data.title)}">`,
		`<rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="${c.bg}" stroke="${c.border}" stroke-width="1"/>`,
		`<text x="${padLeft}" y="24" fill="${c.text}" font-size="14" font-weight="600" font-family="${fontStack(standalone)}">${escapeXml(data.title)}</text>`,
		renderLegend(
			data.series.map((s) => s.series),
			padLeft,
			42,
			c.muted,
			standalone,
		),
	];

	for (const tick of axis.ticks) {
		const y = padTop + plotH - (tick / axis.max) * plotH;
		parts.push(
			`<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${padLeft + plotW}" y2="${y.toFixed(1)}" stroke="${c.grid}" stroke-width="1" stroke-dasharray="${tick === 0 ? '' : '3 3'}"/>`,
			`<text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${c.muted}" font-size="11" font-family="${fontStack(standalone)}">${escapeXml(formatNumber(tick))}</text>`,
		);
	}

	const slotW = plotW / Math.max(1, catCount);
	const barW = Math.max(14, Math.min(54, slotW * 0.64));
	const maxLabelChars = Math.max(6, Math.floor(slotW / 7));

	data.categories.forEach((cat, idx) => {
		const x = padLeft + idx * slotW + (slotW - barW) / 2;
		let cumulative = 0;
		const total = stackTotals[idx] ?? 0;

		data.series.forEach((row, sIdx) => {
			const val = Math.max(0, row.values[idx] ?? 0);
			if (val <= 0) return;
			const segH = (val / axis.max) * plotH;
			const y = padTop + plotH - ((cumulative + val) / axis.max) * plotH;
			cumulative += val;
			const color = paletteColor(sIdx, standalone);
			const tip = `${cat} · ${row.series}: ${formatNumber(val)} (total ${formatNumber(total)})`;

			parts.push(
				`<rect class="bcc-datum bcc-stacked-seg" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1, segH).toFixed(1)}" rx="2" fill="${color}" tabindex="0" data-label="${escapeXml(cat)}" data-value="${escapeXml(formatNumber(val))}" data-detail="${escapeXml(tip)}"><title>${escapeXml(tip)}</title></rect>`,
			);
		});

		const topY = padTop + plotH - (total / axis.max) * plotH;
		parts.push(
			`<text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(padTop - 4, topY - 4).toFixed(1)}" text-anchor="middle" fill="${c.text}" font-size="11" font-weight="600" font-family="${fontStack(standalone)}">${escapeXml(formatNumber(total))}</text>`,
			`<text x="${(x + barW / 2).toFixed(1)}" y="${padTop + plotH + 18}" text-anchor="middle" fill="${c.muted}" font-size="11" font-family="${fontStack(standalone)}">${escapeXml(truncateLabel(cat, maxLabelChars))}</text>`,
		);
	});

	parts.push('</svg>');
	return parts.join('');
}

/** Renders an aggregated dataset into a crisp standalone or theme-aware SVG string. */
export function renderChartSvg(data: AggregatedChartData, opts: SvgRenderOptions = {}): string {
	const width = Math.max(320, Math.round(opts.width ?? 640));
	const height = Math.max(220, Math.round(opts.height ?? 320));
	const standalone = opts.standalone === true;

	if (data.categories.length === 0) {
		return renderEmptySvg(data.title, width, height, standalone);
	}

	switch (data.type) {
		case 'donut':
			return renderDonutSvg(data, width, height, standalone);
		case 'line':
			return renderLineSvg(data, width, height, standalone);
		case 'stacked-bar':
			return renderStackedBarSvg(data, width, height, standalone);
		case 'bar':
		default:
			return renderBarSvg(data, width, height, standalone);
	}
}

/**
 * Mounts an SVG string into a DOM container without innerHTML and attaches interactive hover/focus tooltips.
 */
export function mountInteractiveSvg(container: HTMLElement, svgMarkup: string): SVGSVGElement | null {
	container.empty();
	const stage = container.createDiv({ cls: 'bcc-svg-stage' });
	const tooltip = stage.createDiv({ cls: 'bcc-tooltip' });
	tooltip.setAttr('role', 'status');

	const parser = new DOMParser();
	const parsed = parser.parseFromString(svgMarkup, 'image/svg+xml');
	const root = parsed.documentElement;
	if (!root || root.tagName.toLowerCase() !== 'svg') {
		stage.createDiv({ cls: 'bcc-empty-msg', text: 'Unable to render chart preview.' });
		return null;
	}

	const imported = stage.ownerDocument.importNode(root, true) as unknown as SVGSVGElement;
	stage.appendChild(imported);

	const showTip = (el: Element): void => {
		const detail = el.getAttribute('data-detail') ?? '';
		if (!detail) return;
		tooltip.setText(detail);
		tooltip.addClass('is-visible');
	};

	const hideTip = (): void => {
		tooltip.removeClass('is-visible');
	};

	const datums = imported.querySelectorAll('.bcc-datum');
	datums.forEach((el) => {
		el.addEventListener('mouseenter', () => showTip(el));
		el.addEventListener('focus', () => showTip(el));
		el.addEventListener('click', () => showTip(el));
		el.addEventListener('mouseleave', hideTip);
		el.addEventListener('blur', hideTip);
	});

	return imported;
}
