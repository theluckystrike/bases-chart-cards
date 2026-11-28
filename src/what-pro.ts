// Interactive What Pro adds demos on in-memory sample records. Never reads or modifies vault files.
import type { App } from 'obsidian';
import type { SponsorsManager } from './license/index';
import {
	demoText,
	showWhatProAdds,
	type WhatProDemoFeature,
	type WhatProModal,
} from './license/github-obsidian';
import {
	aggregateRecords,
	exportAggregatedCsv,
	type NoteRecord,
	type TimeBucket,
} from './chart-core';
import { mountInteractiveSvg, renderChartSvg } from './chart-svg';
import { PRO_FEATURES } from './pro-features';
import { PRO_UI, SPONSORS } from './pro';

const SAMPLE_RECORDS: readonly NoteRecord[] = [
	{
		path: 'Metrics/2026-01-alpha.md',
		basename: '2026-01-alpha',
		frontmatter: { date: '2026-01-12', team: 'Core', amount: 4200, status: 'Done' },
	},
	{
		path: 'Metrics/2026-01-beta.md',
		basename: '2026-01-beta',
		frontmatter: { date: '2026-01-24', team: 'Growth', amount: 3100, status: 'Done' },
	},
	{
		path: 'Metrics/2026-02-alpha.md',
		basename: '2026-02-alpha',
		frontmatter: { date: '2026-02-08', team: 'Core', amount: 5400, status: 'Active' },
	},
	{
		path: 'Metrics/2026-02-beta.md',
		basename: '2026-02-beta',
		frontmatter: { date: '2026-02-19', team: 'Growth', amount: 4600, status: 'Active' },
	},
	{
		path: 'Metrics/2026-03-alpha.md',
		basename: '2026-03-alpha',
		frontmatter: { date: '2026-03-06', team: 'Core', amount: 6100, status: 'Done' },
	},
	{
		path: 'Metrics/2026-03-beta.md',
		basename: '2026-03-beta',
		frontmatter: { date: '2026-03-22', team: 'Growth', amount: 5200, status: 'Review' },
	},
	{
		path: 'Metrics/2026-04-alpha.md',
		basename: '2026-04-alpha',
		frontmatter: { date: '2026-04-14', team: 'Core', amount: 7300, status: 'Active' },
	},
];

function multiSeriesDemo(el: HTMLElement): void {
	let mode: 'line' | 'stacked-bar' = 'line';
	const controls = el.createDiv({ cls: 'bcc-demo-controls' });
	const previewHost = el.createDiv({ cls: 'bcc-demo-svg' });
	const out = demoText(el, 'Multi-series summary:', '');

	const render = (): void => {
		const data = aggregateRecords(SAMPLE_RECORDS, {
			type: mode,
			groupBy: 'date',
			metric: 'amount',
			aggregation: 'sum',
			seriesKey: 'team',
			timeBucket: 'month',
			title: mode === 'line' ? 'Monthly revenue by team (Line)' : 'Monthly revenue by team (Stacked)',
		});
		const svg = renderChartSvg(data, { width: 460, height: 220 });
		mountInteractiveSvg(previewHost, svg);
		out.setText(
			`Chart type: ${mode} | Series: ${data.series.map((s) => s.series).join(', ')} | Buckets: ${data.categories.join(', ')}`,
		);
	};

	const btnLine = controls.createEl('button', { type: 'button', text: 'Line chart' });
	btnLine.addEventListener('click', () => {
		mode = 'line';
		render();
	});

	const btnStacked = controls.createEl('button', { type: 'button', text: 'Stacked bar' });
	btnStacked.addEventListener('click', () => {
		mode = 'stacked-bar';
		render();
	});

	render();
}

function timeBucketDemo(el: HTMLElement): void {
	let bucket: TimeBucket = 'month';
	const controls = el.createDiv({ cls: 'bcc-demo-controls' });
	const out = demoText(el, 'Chronological time-bucket rollup:', '');

	const render = (): void => {
		const data = aggregateRecords(SAMPLE_RECORDS, {
			type: 'bar',
			groupBy: 'date',
			metric: 'amount',
			aggregation: 'sum',
			timeBucket: bucket,
			title: `Amount by ${bucket}`,
		});
		const lines = data.items.map((item) => `  ${item.category}: ${item.value} (${item.count} notes)`);
		out.setText(`Bucket interval: ${bucket}\n${lines.join('\n')}`);
	};

	for (const b of ['day', 'week', 'month', 'quarter'] as const) {
		const btn = controls.createEl('button', {
			type: 'button',
			text: b.charAt(0).toUpperCase() + b.slice(1),
		});
		btn.addEventListener('click', () => {
			bucket = b;
			render();
		});
	}

	render();
}

function dashboardDemo(el: HTMLElement): void {
	const presets = [
		'Monthly revenue (Line · team)',
		'Notes by status (Donut)',
		'Quarterly totals (Stacked Bar)',
	];
	let count = 2;
	const controls = el.createDiv({ cls: 'bcc-demo-controls' });
	const out = demoText(el, 'Dashboard grid presets:', '');

	const render = (): void => {
		const active = presets.slice(0, count);
		out.setText(
			`Active dashboard cards: ${active.length}\n${active.map((p, idx) => `  ${idx + 1}. ${p}`).join('\n')}`,
		);
	};

	const btnAdd = controls.createEl('button', { type: 'button', text: 'Add preset card' });
	btnAdd.addEventListener('click', () => {
		count = Math.min(presets.length, count + 1);
		render();
	});

	const btnReset = controls.createEl('button', { type: 'button', text: 'Reset grid' });
	btnReset.addEventListener('click', () => {
		count = 2;
		render();
	});

	render();
}

function exportDemo(el: HTMLElement): void {
	let format: 'csv' | 'svg' = 'csv';
	const controls = el.createDiv({ cls: 'bcc-demo-controls' });
	const out = demoText(el, 'Vault export preview (RFC-4180 CSV & high-res SVG):', '');

	const render = (): void => {
		const data = aggregateRecords(SAMPLE_RECORDS, {
			type: 'stacked-bar',
			groupBy: 'date',
			metric: 'amount',
			aggregation: 'sum',
			seriesKey: 'team',
			timeBucket: 'month',
			title: 'Monthly revenue by team',
		});
		if (format === 'csv') {
			out.setText(exportAggregatedCsv(data).replace(/\r\n/g, '\n'));
		} else {
			const svg = renderChartSvg(data, { width: 1200, height: 600, standalone: true });
			out.setText(`${svg.slice(0, 380)}\n... (${svg.length} bytes standalone SVG XML)`);
		}
	};

	const btnCsv = controls.createEl('button', { type: 'button', text: 'CSV export' });
	btnCsv.addEventListener('click', () => {
		format = 'csv';
		render();
	});

	const btnSvg = controls.createEl('button', { type: 'button', text: 'High-res SVG' });
	btnSvg.addEventListener('click', () => {
		format = 'svg';
		render();
	});

	render();
}

const DEMOS: Record<string, (el: HTMLElement) => void> = {
	'multi-series-charts': multiSeriesDemo,
	'time-bucket-grouping': timeBucketDemo,
	'dashboard-presets': dashboardDemo,
	'svg-csv-export': exportDemo,
};

export function whatProFeatures(): WhatProDemoFeature[] {
	return PRO_FEATURES.map((f) => ({
		...f,
		demo:
			DEMOS[f.id] ??
			((el: HTMLElement) => {
				el.createEl('p', { text: f.line });
			}),
	}));
}

export function openWhatPro(
	app: App,
	pro: SponsorsManager | null,
	pluginId: string,
	pluginName: string,
): WhatProModal {
	return showWhatProAdds(
		app,
		pro,
		{ pluginId, pluginName, features: whatProFeatures(), priceText: PRO_UI.priceText },
		SPONSORS,
	);
}
