import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	aggregateMultiSeries,
	aggregateRecords,
	bucketDateKey,
	computeNiceAxis,
	discoverPropertyKeys,
	escapeXml,
	exportAggregatedCsv,
	extractNumericValue,
	formatNumber,
	matchesBaseFilter,
	parseBaseChartSource,
	parseChartBlockSpec,
	sanitizeExportFilename,
	type NoteRecord,
} from '../src/chart-core';
import { normalizeSettings } from '../src/settings';

const SAMPLE_RECORDS: NoteRecord[] = [
	{
		path: 'Metrics/Jan Core.md',
		basename: 'Jan Core',
		frontmatter: { date: '2026-01-05', status: 'Done', team: 'Core', amount: 1200, hours: 10 },
		tags: ['#metrics', '#q1'],
	},
	{
		path: 'Metrics/Jan Growth.md',
		basename: 'Jan Growth',
		frontmatter: { date: '2026-01-19', status: 'Active', team: 'Growth', amount: '$800', hours: 8 },
		tags: ['#metrics/sales'],
	},
	{
		path: 'Metrics/Feb Core.md',
		basename: 'Feb Core',
		frontmatter: { date: '2026-02-11', status: 'Active', team: 'Core', amount: 2400, hours: 16 },
		tags: ['#metrics'],
	},
	{
		path: 'Metrics/Apr Core.md',
		basename: 'Apr Core',
		frontmatter: { date: '2026-04-02', status: 'Done', team: 'Core', amount: 3000, hours: 20 },
		tags: ['#metrics', '#q2'],
	},
	{
		path: 'Archive/Old Note.md',
		basename: 'Old Note',
		frontmatter: { date: '2025-12-31', status: 'Archived', team: 'Legacy', amount: 500 },
		tags: ['#archive'],
	},
];

describe('chart-core aggregations', () => {
	it('computes count, sum, avg, min, and max accurately', () => {
		const countRes = aggregateRecords(SAMPLE_RECORDS, {
			type: 'bar',
			groupBy: 'status',
			aggregation: 'count',
		});
		expect(countRes.items.map((i) => [i.category, i.value])).toEqual([
			['Active', 2],
			['Done', 2],
			['Archived', 1],
		]);

		const sumRes = aggregateRecords(SAMPLE_RECORDS, {
			type: 'bar',
			groupBy: 'status',
			metric: 'amount',
			aggregation: 'sum',
		});
		expect(sumRes.items.map((i) => [i.category, i.value])).toEqual([
			['Done', 4200],
			['Active', 3200],
			['Archived', 500],
		]);

		const avgRes = aggregateRecords(SAMPLE_RECORDS, {
			type: 'bar',
			groupBy: 'status',
			metric: 'amount',
			aggregation: 'avg',
		});
		expect(avgRes.items.find((i) => i.category === 'Done')?.value).toBe(2100);
		expect(avgRes.items.find((i) => i.category === 'Active')?.value).toBe(1600);

		const minRes = aggregateRecords(SAMPLE_RECORDS, {
			type: 'bar',
			groupBy: 'status',
			metric: 'amount',
			aggregation: 'min',
		});
		expect(minRes.items.find((i) => i.category === 'Active')?.value).toBe(800);

		const maxRes = aggregateRecords(SAMPLE_RECORDS, {
			type: 'bar',
			groupBy: 'status',
			metric: 'amount',
			aggregation: 'max',
		});
		expect(maxRes.items.find((i) => i.category === 'Done')?.value).toBe(3000);
	});

	it('skips non-numeric records safely when aggregating numeric metrics', () => {
		const records: NoteRecord[] = [
			{ path: 'a.md', basename: 'a', frontmatter: { status: 'Open', amount: 'not-a-number' } },
			{ path: 'b.md', basename: 'b', frontmatter: { status: 'Open', amount: '1,250.50' } },
		];
		const res = aggregateRecords(records, {
			type: 'bar',
			groupBy: 'status',
			metric: 'amount',
			aggregation: 'sum',
		});
		expect(res.totalRecords).toBe(1);
		expect(res.items[0]?.value).toBe(1250.5);
		expect(extractNumericValue('$1,200.25')).toBe(1200.25);
		expect(extractNumericValue('€450')).toBe(450);
		expect(extractNumericValue('£99.50')).toBe(99.5);
		expect(extractNumericValue('¥10,000')).toBe(10000);
		expect(extractNumericValue('')).toBeNull();
	});

	it('supports multi-series aggregation with time bucketing and keeps latest N buckets', () => {
		const res = aggregateMultiSeries(SAMPLE_RECORDS.slice(0, 4), {
			type: 'stacked-bar',
			groupBy: 'date',
			metric: 'amount',
			aggregation: 'sum',
			seriesKey: 'team',
			timeBucket: 'month',
			limit: 2,
		});
		expect(res.categories).toEqual(['2026-02', '2026-04']);
		expect(res.series).toEqual([
			{ series: 'Core', values: [2400, 3000], counts: [1, 1] },
			{ series: 'Growth', values: [0, 0], counts: [0, 0] },
		]);
	});
});

describe('time bucketing', () => {
	it('formats day, ISO week, month, and quarter buckets including year boundaries', () => {
		expect(bucketDateKey('2026-01-05', 'day')).toBe('2026-01-05');
		expect(bucketDateKey('2026-01-01', 'week')).toBe('2026-W01');
		expect(bucketDateKey('2025-12-31', 'week')).toBe('2026-W01');
		expect(bucketDateKey('2026-02-19', 'month')).toBe('2026-02');
		expect(bucketDateKey('2026-04-02', 'quarter')).toBe('2026-Q2');
		expect(bucketDateKey('2026-11-27', 'quarter')).toBe('2026-Q4');
		expect(bucketDateKey('2026-02-30', 'day')).toBeNull();
		expect(bucketDateKey('invalid', 'month')).toBeNull();
	});
});

describe('.base filter parsing & matching', () => {
	it('parses folder, tag, property equality, and groupBy from .base YAML', () => {
		const yaml = [
			'filters:',
			'  and:',
			'    - file.inFolder("Metrics")',
			'    - file.hasTag("metrics")',
			'    - \'status != "Archived"\'',
			'views:',
			'  - type: table',
			'    name: Active Metrics',
			'    groupBy:',
			'      direction: ASC',
			'      property: team',
		].join('\n');

		const filter = parseBaseChartSource(yaml);
		expect(filter.folders).toEqual(['Metrics']);
		expect(filter.tags).toEqual(['metrics']);
		expect(filter.propertyFilters).toEqual([{ key: 'status', operator: '!=', value: 'Archived' }]);
		expect(filter.groupBy).toBe('team');

		const matched = SAMPLE_RECORDS.filter((r) => matchesBaseFilter(r, filter));
		expect(matched.map((m) => m.basename)).toEqual(['Jan Core', 'Jan Growth', 'Feb Core', 'Apr Core']);
	});

	it('isolates first view filters from sibling views and evaluates or/not combinators', () => {
		const multiViewYaml = [
			'filters:',
			'  and:',
			'    - file.inFolder("Metrics")',
			'    - not:',
			'        - \'status == "Archived"\'',
			'views:',
			'  - type: table',
			'    name: Active View',
			'    filters:',
			'      or:',
			'        - \'status == "Active"\'',
			'        - \'team == "Growth"\'',
			'    groupBy: team',
			'  - type: table',
			'    name: Done View',
			'    filters:',
			'      and:',
			'        - \'status == "Done"\'',
			'    groupBy: status',
		].join('\n');

		const filter = parseBaseChartSource(multiViewYaml);
		expect(filter.groupBy).toBe('team');
		const matched = SAMPLE_RECORDS.filter((r) => matchesBaseFilter(r, filter));
		expect(matched.map((m) => m.basename)).toEqual(['Jan Growth', 'Feb Core']);
	});
});

describe('bases-chart code block parser', () => {
	it('parses chart options, aliases, and limits safely', () => {
		const spec = parseChartBlockSpec(
			[
				'# Comment line',
				'type: pie',
				'folder: Metrics',
				'groupBy: team',
				'metric: amount',
				'agg: average',
				'series: status',
				'timeBucket: quarter',
				'title: "Quarterly Team Revenue"',
				'limit: 8',
			].join('\n'),
		);
		expect(spec).toEqual({
			type: 'donut',
			source: 'folder:Metrics',
			groupBy: 'team',
			metric: 'amount',
			aggregation: 'avg',
			series: 'status',
			timeBucket: 'quarter',
			title: 'Quarterly Team Revenue',
			limit: 8,
		});
	});
});

describe('axis scaling, CSV RFC-4180 export, and helpers', () => {
	it('computes clean rounded axis ticks and handles zero', () => {
		const axis = computeNiceAxis(37, 4);
		expect(axis.min).toBe(0);
		expect(axis.max).toBe(40);
		expect(axis.ticks).toEqual([0, 10, 20, 30, 40]);

		const zeroAxis = computeNiceAxis(0, 4);
		expect(zeroAxis.max).toBeGreaterThan(0);
		expect(zeroAxis.ticks[0]).toBe(0);

		const tinyAxis = computeNiceAxis(0.00005, 4);
		expect(tinyAxis.step).toBeGreaterThan(0);
		expect(tinyAxis.max).toBeGreaterThanOrEqual(0.00005);
		expect(tinyAxis.ticks.length).toBeGreaterThanOrEqual(2);
		expect(tinyAxis.ticks.length).toBeLessThanOrEqual(16);

		expect(formatNumber(12500.5)).toBe('12.5k');
		expect(formatNumber(1_500_000.25)).toBe('1.5M');
		expect(formatNumber(2_400_000_000)).toBe('2.4B');
		expect(formatNumber(-0)).toBe('0');
		expect(extractNumericValue('($1,250.50)')).toBe(-1250.5);
	});

	it('exports RFC-4180 CSV with proper quoting for commas, quotes, and newlines', () => {
		const records: NoteRecord[] = [
			{ path: '1.md', basename: '1', frontmatter: { cat: 'Alpha, "Beta"', amount: 10 } },
			{ path: '2.md', basename: '2', frontmatter: { cat: 'Line1\nLine2', amount: 20 } },
			{ path: '3.md', basename: '3', frontmatter: { cat: 'Simple', amount: 30 } },
		];
		const data = aggregateRecords(records, {
			type: 'bar',
			groupBy: 'cat',
			metric: 'amount',
			aggregation: 'sum',
		});
		const csv = exportAggregatedCsv(data);
		expect(csv).toContain('"Alpha, ""Beta""",10,1,');
		expect(csv).toContain('"Line1\nLine2",20,1,');
	});

	it('exports multi-series CSV with Total column', () => {
		const data = aggregateRecords(SAMPLE_RECORDS.slice(0, 3), {
			type: 'line',
			groupBy: 'date',
			metric: 'amount',
			aggregation: 'sum',
			seriesKey: 'team',
			timeBucket: 'month',
		});
		const csv = exportAggregatedCsv(data);
		expect(csv.split('\r\n')).toEqual([
			'date,Core,Growth,Total',
			'2026-01,1200,800,2000',
			'2026-02,2400,0,2400',
		]);
	});

	it('escapes XML characters, discovers keys, sanitizes filenames, and normalizes settings', () => {
		expect(escapeXml('<script>"&\'</script>')).toBe('&lt;script&gt;&quot;&amp;&#39;&lt;/script&gt;');
		expect(sanitizeExportFilename('Q4 Revenue / Core & Growth!')).toBe('q4-revenue-core-growth');

		const keys = discoverPropertyKeys(SAMPLE_RECORDS);
		expect(keys.numericKeys).toContain('amount');
		expect(keys.dateKeys).toContain('date');

		const settings = normalizeSettings({
			defaultChartType: 'line',
			maxCategories: 999,
			exportWidth: 100,
			exportFolder: '/My/Charts/',
		});
		expect(settings.defaultChartType).toBe('bar');
		expect(settings.maxCategories).toBe(50);
		expect(settings.exportWidth).toBe(600);
		expect(settings.exportFolder).toBe('My/Charts');
	});

	it('matches monorepo golden spec vectors when present', () => {
		const vectorPath = path.resolve(__dirname, '../../../packages/spec/vectors/bases-chart-cards.json');
		if (!fs.existsSync(vectorPath)) return;
		const spec = JSON.parse(fs.readFileSync(vectorPath, 'utf8')) as {
			cases: { name: string; args: [NoteRecord[], Parameters<typeof aggregateRecords>[1]]; expected: unknown }[];
		};
		expect(spec.cases.length).toBeGreaterThanOrEqual(3);
		for (const c of spec.cases) {
			expect(aggregateRecords(c.args[0], c.args[1])).toEqual(c.expected);
		}
	});
});
