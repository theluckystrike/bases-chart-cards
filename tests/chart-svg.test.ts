// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { aggregateRecords, type NoteRecord } from '../src/chart-core';
import { mountInteractiveSvg, renderChartSvg } from '../src/chart-svg';

const RECORDS: NoteRecord[] = [
	{ path: 'a.md', basename: 'a', frontmatter: { date: '2026-01-10', status: 'Done', team: 'Core', amount: 400 } },
	{ path: 'b.md', basename: 'b', frontmatter: { date: '2026-01-20', status: 'Active', team: 'Growth', amount: 300 } },
	{ path: 'c.md', basename: 'c', frontmatter: { date: '2026-02-05', status: 'Done', team: 'Core', amount: 600 } },
	{ path: 'd.md', basename: 'd', frontmatter: { date: '2026-02-15', status: 'Review', team: 'Growth', amount: 500 } },
];

describe('chart-svg renderer', () => {
	it('renders theme-aware and standalone Bar SVG with escaped labels', () => {
		const data = aggregateRecords(
			[{ path: 'x.md', basename: 'x', frontmatter: { status: '<Alert & "Test">', amount: 42 } }],
			{ type: 'bar', groupBy: 'status', metric: 'amount', aggregation: 'sum', title: 'X < Y & Z' },
		);
		const themeSvg = renderChartSvg(data);
		expect(themeSvg.startsWith('<svg ')).toBe(true);
		expect(themeSvg).toContain('var(--background-secondary');
		expect(themeSvg).toContain('&lt;Alert &amp; &quot;Test&quot;&gt;');
		expect(themeSvg).not.toContain('<Alert');

		const standaloneSvg = renderChartSvg(data, { width: 1200, height: 600, standalone: true });
		expect(standaloneSvg).toContain('width="1200"');
		expect(standaloneSvg).toContain('fill="#ffffff"');
	});

	it('renders Donut SVG including the single-slice 100% edge case', () => {
		const single = aggregateRecords(
			[{ path: 'a.md', basename: 'a', frontmatter: { status: 'OnlyOne' } }],
			{ type: 'donut', groupBy: 'status', aggregation: 'count' },
		);
		const svg = renderChartSvg(single);
		expect(svg).toContain('bcc-svg-donut');
		expect(svg).toContain('bcc-donut-slice');
		expect(svg).toContain('100%');
	});

	it('renders multi-series Line and Stacked Bar SVGs', () => {
		const lineData = aggregateRecords(RECORDS, {
			type: 'line',
			groupBy: 'date',
			metric: 'amount',
			aggregation: 'sum',
			seriesKey: 'team',
			timeBucket: 'month',
		});
		const lineSvg = renderChartSvg(lineData);
		expect(lineSvg).toContain('bcc-svg-line');
		expect(lineSvg).toContain('bcc-line-path');
		expect(lineSvg).toContain('bcc-line-point');

		const stackedData = aggregateRecords(RECORDS, {
			type: 'stacked-bar',
			groupBy: 'date',
			metric: 'amount',
			aggregation: 'sum',
			seriesKey: 'team',
			timeBucket: 'month',
		});
		const stackedSvg = renderChartSvg(stackedData);
		expect(stackedSvg).toContain('bcc-svg-stacked');
		expect(stackedSvg).toContain('bcc-stacked-seg');
	});

	it('renders empty state gracefully without NaN or division by zero', () => {
		const emptyData = aggregateRecords([], { type: 'bar', groupBy: 'status', aggregation: 'count' });
		const svg = renderChartSvg(emptyData);
		expect(svg).toContain('No matching frontmatter records found.');
		expect(svg).not.toContain('NaN');
	});

	it('mounts SVG safely via DOMParser and updates hover tooltip on mouseenter/mouseleave', () => {
		const data = aggregateRecords(RECORDS, {
			type: 'bar',
			groupBy: 'status',
			metric: 'amount',
			aggregation: 'sum',
		});
		const host = document.createElement('div');
		// Minimal Obsidian HTMLElement helpers for happy-dom unit test
		(host as unknown as { empty: () => void; createDiv: (opts?: { cls?: string }) => HTMLDivElement }).empty =
			function (this: HTMLElement) {
				this.textContent = '';
			};
		const addHelpers = (el: HTMLElement): void => {
			(el as unknown as { createDiv: (opts?: { cls?: string; text?: string }) => HTMLDivElement }).createDiv =
				function (this: HTMLElement, opts) {
					const d = document.createElement('div');
					if (opts?.cls) d.className = opts.cls;
					if (opts?.text) d.textContent = opts.text;
					addHelpers(d);
					this.appendChild(d);
					return d;
				};
			(el as unknown as { setAttr: (k: string, v: string) => void }).setAttr = function (this: HTMLElement, k, v) {
				this.setAttribute(k, v);
			};
			(el as unknown as { setText: (t: string) => void }).setText = function (this: HTMLElement, t) {
				this.textContent = t;
			};
			(el as unknown as { addClass: (c: string) => void }).addClass = function (this: HTMLElement, c) {
				this.classList.add(c);
			};
			(el as unknown as { removeClass: (c: string) => void }).removeClass = function (this: HTMLElement, c) {
				this.classList.remove(c);
			};
		};
		addHelpers(host);

		const svgEl = mountInteractiveSvg(host, renderChartSvg(data));
		expect(svgEl).not.toBeNull();
		const datum = host.querySelector('.bcc-datum');
		const tooltip = host.querySelector('.bcc-tooltip');
		expect(datum).not.toBeNull();
		expect(tooltip).not.toBeNull();

		datum?.dispatchEvent(new Event('mouseenter'));
		expect(tooltip?.classList.contains('is-visible')).toBe(true);
		expect(tooltip?.textContent).toContain('Done');

		datum?.dispatchEvent(new Event('mouseleave'));
		expect(tooltip?.classList.contains('is-visible')).toBe(false);
	});
});
