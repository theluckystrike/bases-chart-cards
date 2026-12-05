// Pure TypeScript data aggregation, .base filter parsing, time bucketing, and RFC-4180 CSV export.
// Zero Obsidian runtime dependencies so every function runs deterministically in Vitest and golden vectors.

export type ChartType = 'bar' | 'donut' | 'line' | 'stacked-bar';
export type AggregationFn = 'count' | 'sum' | 'avg' | 'min' | 'max';
export type TimeBucket = 'none' | 'day' | 'week' | 'month' | 'quarter';

export interface NoteRecord {
	path: string;
	basename: string;
	frontmatter: Record<string, unknown>;
	tags?: string[];
}

export interface BasePropertyFilter {
	key: string;
	operator: '==' | '!=';
	value: string;
}

export type BaseFilterNode =
	| { kind: 'and'; children: BaseFilterNode[] }
	| { kind: 'or'; children: BaseFilterNode[] }
	| { kind: 'not'; child: BaseFilterNode }
	| { kind: 'folder'; value: string }
	| { kind: 'tag'; value: string }
	| { kind: 'prop'; key: string; operator: '==' | '!='; value: string };

export interface BaseSourceFilter {
	folders: string[];
	tags: string[];
	propertyFilters: BasePropertyFilter[];
	groupBy?: string;
	filterTree?: BaseFilterNode;
}

export interface ChartBlockSpec {
	type: ChartType;
	source: string;
	groupBy: string;
	metric: string;
	aggregation: AggregationFn;
	series: string;
	timeBucket: TimeBucket;
	title: string;
	limit: number;
}

export interface ChartPreset {
	id: string;
	name: string;
	type: ChartType;
	source: string;
	groupBy: string;
	metric: string;
	aggregation: AggregationFn;
	series: string;
	timeBucket: TimeBucket;
	limit: number;
}

export interface CategoryDatum {
	category: string;
	value: number;
	count: number;
	percentage: number;
}

export interface SeriesRow {
	series: string;
	values: number[];
	counts: number[];
}

export interface AggregatedChartData {
	title: string;
	type: ChartType;
	aggregation: AggregationFn;
	groupBy: string;
	metric: string;
	seriesKey: string;
	timeBucket: TimeBucket;
	categories: string[];
	/** Single-series items (populated for bar/donut and as category totals for multi-series). */
	items: CategoryDatum[];
	/** Multi-series rows (populated for line/stacked-bar, or single series fallback). */
	series: SeriesRow[];
	totalValue: number;
	totalRecords: number;
}

export interface AxisScale {
	min: number;
	max: number;
	step: number;
	ticks: number[];
}

export const FREE_CHART_TYPES: readonly ChartType[] = ['bar', 'donut'];
export const PRO_CHART_TYPES: readonly ChartType[] = ['line', 'stacked-bar'];

export function isProChartType(type: ChartType): boolean {
	return type === 'line' || type === 'stacked-bar';
}

export function isProTimeBucket(bucket: TimeBucket): boolean {
	return bucket !== 'none';
}

export function normalizeChartType(raw: unknown, fallback: ChartType = 'bar'): ChartType {
	if (typeof raw !== 'string') return fallback;
	const v = raw.trim().toLowerCase();
	if (v === 'bar' || v === 'donut' || v === 'line' || v === 'stacked-bar') return v;
	if (v === 'pie') return 'donut';
	if (v === 'stacked' || v === 'stackedbar' || v === 'stacked_bar') return 'stacked-bar';
	return fallback;
}

export function normalizeAggregation(raw: unknown, fallback: AggregationFn = 'count'): AggregationFn {
	if (typeof raw !== 'string') return fallback;
	const v = raw.trim().toLowerCase();
	if (v === 'count' || v === 'sum' || v === 'avg' || v === 'min' || v === 'max') return v;
	if (v === 'average' || v === 'mean') return 'avg';
	return fallback;
}

export function normalizeTimeBucket(raw: unknown, fallback: TimeBucket = 'none'): TimeBucket {
	if (typeof raw !== 'string') return fallback;
	const v = raw.trim().toLowerCase();
	if (v === 'none' || v === 'day' || v === 'week' || v === 'month' || v === 'quarter') return v;
	return fallback;
}

export function normalizeVaultPath(raw: string): string {
	return raw
		.replace(/\\/g, '/')
		.replace(/^\/+/, '')
		.replace(/\/+$/, '')
		.replace(/\/+/g, '/');
}

export function escapeXml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export function formatNumber(value: number): string {
	if (!Number.isFinite(value)) return '0';
	const normalized = Object.is(value, -0) ? 0 : value;
	const abs = Math.abs(normalized);
	if (abs >= 1_000_000_000) return `${(normalized / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
	if (abs >= 1_000_000) return `${(normalized / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
	if (abs >= 10_000) return `${(normalized / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
	if (Number.isInteger(normalized)) return String(normalized);
	if (abs >= 100) return normalized.toFixed(1).replace(/\.0$/, '');
	return normalized.toFixed(2).replace(/\.?0+$/, '');
}

/** Parses an ISO YYYY-MM-DD prefix from a string or Date into UTC year/month/day parts. */
export function parseIsoDateParts(raw: unknown): { year: number; month: number; day: number } | null {
	let str = '';
	if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
		return {
			year: raw.getUTCFullYear(),
			month: raw.getUTCMonth() + 1,
			day: raw.getUTCDate(),
		};
	}
	if (typeof raw === 'string') {
		str = raw.trim();
	} else {
		return null;
	}
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
	if (!match) return null;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (month < 1 || month > 12 || day < 1 || day > 31) return null;
	const dt = new Date(Date.UTC(year, month - 1, day));
	if (dt.getUTCFullYear() !== year || dt.getUTCMonth() + 1 !== month || dt.getUTCDate() !== day) {
		return null;
	}
	return { year, month, day };
}

/** Converts a date value into a sortable time bucket string (ISO week, day, month, or quarter). */
export function bucketDateKey(raw: unknown, bucket: TimeBucket): string | null {
	if (bucket === 'none') return extractCategoryString(raw);
	const parts = parseIsoDateParts(raw);
	if (!parts) return null;
	const mm = String(parts.month).padStart(2, '0');
	const dd = String(parts.day).padStart(2, '0');
	if (bucket === 'day') return `${parts.year}-${mm}-${dd}`;
	if (bucket === 'month') return `${parts.year}-${mm}`;
	if (bucket === 'quarter') {
		const q = Math.floor((parts.month - 1) / 3) + 1;
		return `${parts.year}-Q${q}`;
	}
	// ISO-8601 week (Monday start, week 1 contains Jan 4)
	const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
	const dayNum = utc.getUTCDay() || 7; // Mon=1..Sun=7
	utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
	const isoYear = utc.getUTCFullYear();
	const yearStart = new Date(Date.UTC(isoYear, 0, 1));
	const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
	return `${isoYear}-W${String(weekNo).padStart(2, '0')}`;
}

export function extractCategoryString(raw: unknown): string | null {
	if (raw === null || raw === undefined) return null;
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (!trimmed) return null;
		// Strip simple wikilink brackets [[Target|Alias]] -> Alias or Target
		const linkMatch = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(trimmed);
		if (linkMatch) {
			return (linkMatch[2] ?? linkMatch[1] ?? trimmed).trim() || null;
		}
		return trimmed;
	}
	if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
	if (typeof raw === 'boolean') return raw ? 'true' : 'false';
	if (Array.isArray(raw)) {
		for (const item of raw) {
			const val = extractCategoryString(item);
			if (val !== null) return val;
		}
		return null;
	}
	return null;
}

export function extractNumericValue(raw: unknown): number | null {
	if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		const isAccountingNegative = trimmed.startsWith('(') && trimmed.endsWith(')');
		const unwrapped = isAccountingNegative ? trimmed.slice(1, -1) : trimmed;
		const cleaned = unwrapped.replace(/[$€£¥%\s]/g, '').replace(/,/g, '');
		if (!cleaned) return null;
		const parsed = Number(cleaned);
		if (!Number.isFinite(parsed)) return null;
		return isAccountingNegative ? -Math.abs(parsed) : parsed;
	}
	return null;
}

function normalizeTag(tag: string): string {
	return tag.trim().replace(/^#/, '').toLowerCase();
}

function stripQuotes(raw: string): string {
	const trimmed = raw.trim();
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"')) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'"))
	) {
		return trimmed.slice(1, -1);
	}
	return trimmed;
}

function parseLeafExpr(rawExpr: string): BaseFilterNode | null {
	let expr = stripQuotes(rawExpr.trim());
	if (!expr) return null;

	let negated = false;
	if (expr.startsWith('!')) {
		negated = true;
		expr = expr.slice(1).trim();
		if (expr.startsWith('(') && expr.endsWith(')')) {
			expr = expr.slice(1, -1).trim();
		}
	}

	let node: BaseFilterNode | null = null;
	const folderMatch = /^file\.inFolder\(\s*["']([^"']+)["']\s*\)$/.exec(expr);
	if (folderMatch?.[1]) {
		const f = normalizeVaultPath(folderMatch[1]);
		if (f) node = { kind: 'folder', value: f };
	}

	if (!node) {
		const tagMatch = /^file\.hasTag\(\s*["']([^"']+)["']\s*\)$/.exec(expr);
		if (tagMatch?.[1]) {
			const t = normalizeTag(tagMatch[1]);
			if (t) node = { kind: 'tag', value: t };
		}
	}

	if (!node) {
		const propMatch =
			/^(?:note\.)?([A-Za-z_][A-Za-z0-9_-]*)\s*(==|!=)\s*["']([^"']+)["']$/.exec(expr);
		if (propMatch?.[1] && propMatch[1] !== 'file') {
			node = {
				kind: 'prop',
				key: propMatch[1],
				operator: (propMatch[2] as '==' | '!=') ?? '==',
				value: propMatch[3] ?? '',
			};
		}
	}

	if (!node) return null;
	return negated ? { kind: 'not', child: node } : node;
}

function parseFilterBlock(lines: readonly string[]): BaseFilterNode | null {
	interface Frame {
		indent: number;
		op: 'and' | 'or' | 'not';
		children: BaseFilterNode[];
	}
	const root: Frame = { indent: -1, op: 'and', children: [] };
	const stack: Frame[] = [root];

	const popTo = (indent: number): void => {
		while (stack.length > 1 && (stack[stack.length - 1]?.indent ?? -1) >= indent) {
			const done = stack.pop()!;
			const parent = stack[stack.length - 1]!;
			if (done.children.length === 0) continue;
			if (done.op === 'not') {
				const inner: BaseFilterNode =
					done.children.length === 1
						? done.children[0]!
						: { kind: 'and', children: done.children };
				parent.children.push({ kind: 'not', child: inner });
			} else {
				parent.children.push({ kind: done.op, children: done.children });
			}
		}
	};

	for (const rawLine of lines) {
		const trimmed = rawLine.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const indent = rawLine.length - rawLine.trimStart().length;

		const listCombinator = /^-\s+(and|or|not):\s*$/.exec(trimmed);
		if (listCombinator?.[1]) {
			popTo(indent);
			stack.push({ indent, op: listCombinator[1] as 'and' | 'or' | 'not', children: [] });
			continue;
		}

		const keyCombinator = /^(and|or|not):\s*(.*)$/.exec(trimmed);
		if (keyCombinator?.[1]) {
			popTo(indent);
			const op = keyCombinator[1] as 'and' | 'or' | 'not';
			const inlineRest = (keyCombinator[2] ?? '').trim();
			const frame: Frame = { indent, op, children: [] };
			if (inlineRest) {
				const leaf = parseLeafExpr(inlineRest);
				if (leaf) frame.children.push(leaf);
			}
			stack.push(frame);
			continue;
		}

		const listItem = /^-\s+(.+)$/.exec(trimmed);
		if (listItem?.[1]) {
			popTo(indent);
			const leaf = parseLeafExpr(listItem[1]);
			if (leaf) stack[stack.length - 1]!.children.push(leaf);
			continue;
		}

		// Inline single filter value (e.g., `filters: file.inFolder("Metrics")`)
		const leaf = parseLeafExpr(trimmed);
		if (leaf) {
			popTo(indent);
			stack[stack.length - 1]!.children.push(leaf);
		}
	}

	popTo(-1);
	if (root.children.length === 0) return null;
	if (root.children.length === 1) return root.children[0] ?? null;
	return { kind: 'and', children: root.children };
}

function collectFlatLeaves(
	node: BaseFilterNode,
	folders: string[],
	tags: string[],
	propertyFilters: BasePropertyFilter[],
	negated = false,
): void {
	if (node.kind === 'not') {
		collectFlatLeaves(node.child, folders, tags, propertyFilters, !negated);
		return;
	}
	if (node.kind === 'and' || node.kind === 'or') {
		for (const c of node.children) collectFlatLeaves(c, folders, tags, propertyFilters, negated);
		return;
	}
	if (negated) return;
	if (node.kind === 'folder' && !folders.includes(node.value)) folders.push(node.value);
	if (node.kind === 'tag' && !tags.includes(node.value)) tags.push(node.value);
	if (node.kind === 'prop') {
		propertyFilters.push({ key: node.key, operator: node.operator, value: node.value });
	}
}

function extractIndentedSection(lines: readonly string[], keyLineIdx: number): string[] {
	const keyLine = lines[keyLineIdx] ?? '';
	const baseIndent = keyLine.length - keyLine.trimStart().length;
	const out: string[] = [];
	const afterColon = keyLine.slice(keyLine.indexOf(':') + 1).trim();
	if (afterColon) out.push(' '.repeat(baseIndent + 2) + afterColon);

	for (let i = keyLineIdx + 1; i < lines.length; i += 1) {
		const line = lines[i] ?? '';
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const indent = line.length - line.trimStart().length;
		if (indent <= baseIndent) break;
		out.push(line);
	}
	return out;
}

/**
 * Parses an Obsidian .base YAML file for top-level filters, first-view filters, and first-view groupBy.
 * Preserves and/or/not filter semantics and never merges filters across sibling views.
 */
export function parseBaseChartSource(yamlText: string): BaseSourceFilter {
	const lines = yamlText.split(/\r?\n/);
	const viewsIdx = lines.findIndex((l) => /^views:\s*$/.test(l));
	const topLines = viewsIdx >= 0 ? lines.slice(0, viewsIdx) : lines;

	// Extract only the first view entry under `views:` so sibling views never collide
	const firstViewLines: string[] = [];
	if (viewsIdx >= 0) {
		let viewItemIndent = -1;
		let started = false;
		for (let i = viewsIdx + 1; i < lines.length; i += 1) {
			const line = lines[i] ?? '';
			const trimmed = line.trim();
			if (!trimmed || trimmed.startsWith('#')) continue;
			const indent = line.length - line.trimStart().length;
			if (indent === 0) break;
			if (!started) {
				if (trimmed.startsWith('-')) {
					started = true;
					viewItemIndent = indent;
					firstViewLines.push(line.replace(/^(\s*)-\s*/, '$1  '));
				}
				continue;
			}
			if (indent === viewItemIndent && trimmed.startsWith('-')) {
				break;
			}
			firstViewLines.push(line);
		}
	}

	const filterNodes: BaseFilterNode[] = [];
	const topFilterIdx = topLines.findIndex((l) => /^filters:\s*/.test(l));
	if (topFilterIdx >= 0) {
		const node = parseFilterBlock(extractIndentedSection(topLines, topFilterIdx));
		if (node) filterNodes.push(node);
	}

	const viewFilterIdx = firstViewLines.findIndex((l) => /^\s*filters:\s*/.test(l));
	if (viewFilterIdx >= 0) {
		const node = parseFilterBlock(extractIndentedSection(firstViewLines, viewFilterIdx));
		if (node) filterNodes.push(node);
	}

	const filterTree: BaseFilterNode | undefined =
		filterNodes.length === 0
			? undefined
			: filterNodes.length === 1
				? filterNodes[0]
				: { kind: 'and', children: filterNodes };

	const folders: string[] = [];
	const tags: string[] = [];
	const propertyFilters: BasePropertyFilter[] = [];
	if (filterTree) {
		collectFlatLeaves(filterTree, folders, tags, propertyFilters);
	}

	// Extract groupBy from the first view (falling back to top-level if defined there)
	let groupBy: string | undefined;
	const searchText = firstViewLines.length > 0 ? firstViewLines.join('\n') : yamlText;
	const inlineGroup = /^\s*groupBy:\s*["']?([A-Za-z_][A-Za-z0-9_.-]*)["']?\s*$/m.exec(searchText);
	if (inlineGroup?.[1]) {
		groupBy = inlineGroup[1].replace(/^note\./, '');
	} else {
		const blockGroup =
			/^\s*groupBy:\s*\n(?:[ \t]+[^\n]+\n)*?[ \t]+property:\s*["']?([A-Za-z_][A-Za-z0-9_.-]*)["']?/m.exec(
				searchText,
			);
		if (blockGroup?.[1]) {
			groupBy = blockGroup[1].replace(/^note\./, '');
		}
	}

	return { folders, tags, propertyFilters, groupBy, filterTree };
}

function getRecordTags(record: NoteRecord): Set<string> {
	const recordTags = new Set<string>();
	for (const t of record.tags ?? []) recordTags.add(normalizeTag(t));
	const fmTags = record.frontmatter.tags;
	if (typeof fmTags === 'string') {
		for (const part of fmTags.split(/[,\s]+/)) {
			if (part.trim()) recordTags.add(normalizeTag(part));
		}
	} else if (Array.isArray(fmTags)) {
		for (const item of fmTags) {
			if (typeof item === 'string' && item.trim()) recordTags.add(normalizeTag(item));
		}
	}
	return recordTags;
}

function evalFilterNode(record: NoteRecord, node: BaseFilterNode, normPath: string, tags: Set<string>): boolean {
	switch (node.kind) {
		case 'and':
			return node.children.every((c) => evalFilterNode(record, c, normPath, tags));
		case 'or':
			return node.children.some((c) => evalFilterNode(record, c, normPath, tags));
		case 'not':
			return !evalFilterNode(record, node.child, normPath, tags);
		case 'folder':
			return normPath === node.value || normPath.startsWith(`${node.value}/`);
		case 'tag':
			return [...tags].some((rt) => rt === node.value || rt.startsWith(`${node.value}/`));
		case 'prop': {
			const actual = extractCategoryString(record.frontmatter[node.key]) ?? '';
			const equal = actual.toLowerCase() === node.value.toLowerCase();
			return node.operator === '==' ? equal : !equal;
		}
	}
}

/** Evaluates whether a note record matches a parsed .base filter specification. */
export function matchesBaseFilter(record: NoteRecord, filter: BaseSourceFilter): boolean {
	const normPath = normalizeVaultPath(record.path);
	const recordTags = getRecordTags(record);

	if (filter.filterTree) {
		return evalFilterNode(record, filter.filterTree, normPath, recordTags);
	}

	if (filter.folders.length > 0) {
		const inAny = filter.folders.some(
			(folder) => normPath === folder || normPath.startsWith(`${folder}/`),
		);
		if (!inAny) return false;
	}

	if (filter.tags.length > 0) {
		for (const required of filter.tags) {
			const hasMatch = [...recordTags].some(
				(rt) => rt === required || rt.startsWith(`${required}/`),
			);
			if (!hasMatch) return false;
		}
	}

	for (const pf of filter.propertyFilters) {
		const actual = extractCategoryString(record.frontmatter[pf.key]) ?? '';
		const equal = actual.toLowerCase() === pf.value.toLowerCase();
		if (pf.operator === '==' && !equal) return false;
		if (pf.operator === '!=' && equal) return false;
	}

	return true;
}

/** Parses a `bases-chart` Markdown code block specification. */
export function parseChartBlockSpec(
	blockText: string,
	defaults: Partial<ChartBlockSpec> = {},
): ChartBlockSpec {
	const spec: ChartBlockSpec = {
		type: defaults.type ?? 'bar',
		source: defaults.source ?? 'vault',
		groupBy: defaults.groupBy ?? 'status',
		metric: defaults.metric ?? '',
		aggregation: defaults.aggregation ?? 'count',
		series: defaults.series ?? '',
		timeBucket: defaults.timeBucket ?? 'none',
		title: defaults.title ?? '',
		limit: defaults.limit ?? 12,
	};

	for (const rawLine of blockText.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#')) continue;
		const colonIdx = line.indexOf(':');
		if (colonIdx <= 0) continue;
		const key = line.slice(0, colonIdx).trim().toLowerCase();
		const value = stripQuotes(line.slice(colonIdx + 1));

		if (key === 'type' || key === 'chart') {
			spec.type = normalizeChartType(value, spec.type);
		} else if (key === 'source' || key === 'folder' || key === 'base') {
			if (key === 'folder' && value && !value.startsWith('folder:')) {
				spec.source = `folder:${normalizeVaultPath(value)}`;
			} else if (key === 'base' && value && !value.startsWith('base:')) {
				spec.source = `base:${normalizeVaultPath(value)}`;
			} else if (value) {
				spec.source = value;
			}
		} else if (key === 'groupby' || key === 'group' || key === 'x') {
			if (value) spec.groupBy = value;
		} else if (key === 'metric' || key === 'value' || key === 'y') {
			spec.metric = value;
		} else if (key === 'aggregation' || key === 'agg' || key === 'fn') {
			spec.aggregation = normalizeAggregation(value, spec.aggregation);
		} else if (key === 'series' || key === 'splitby' || key === 'stack') {
			spec.series = value;
		} else if (key === 'timebucket' || key === 'bucket' || key === 'interval') {
			spec.timeBucket = normalizeTimeBucket(value, spec.timeBucket);
		} else if (key === 'title') {
			spec.title = value;
		} else if (key === 'limit' || key === 'top') {
			const parsed = Number.parseInt(value, 10);
			if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 50) {
				spec.limit = parsed;
			}
		}
	}

	return spec;
}

function computeAggregate(values: number[], count: number, agg: AggregationFn): number {
	if (agg === 'count') return count;
	if (values.length === 0) return 0;
	if (agg === 'sum') {
		return roundFloat(values.reduce((acc, n) => acc + n, 0));
	}
	if (agg === 'avg') {
		return roundFloat(values.reduce((acc, n) => acc + n, 0) / values.length);
	}
	if (agg === 'min') {
		return roundFloat(Math.min(...values));
	}
	return roundFloat(Math.max(...values));
}

function roundFloat(n: number): number {
	return Math.round(n * 10_000) / 10_000;
}

export interface AggregateOptions {
	type: ChartType;
	groupBy: string;
	metric?: string;
	aggregation: AggregationFn;
	seriesKey?: string;
	timeBucket?: TimeBucket;
	title?: string;
	limit?: number;
}

/** Aggregates note records into single-series or multi-series chart data. */
export function aggregateRecords(
	records: readonly NoteRecord[],
	opts: AggregateOptions,
): AggregatedChartData {
	const groupBy = opts.groupBy.trim() || 'status';
	const metric = (opts.metric ?? '').trim();
	const aggregation = opts.aggregation;
	const seriesKey = (opts.seriesKey ?? '').trim();
	const timeBucket = opts.timeBucket ?? 'none';
	const limit = Math.max(1, Math.min(50, opts.limit ?? 12));
	const multiSeries = isProChartType(opts.type) && seriesKey.length > 0;

	const catBuckets = new Map<string, { values: number[]; count: number }>();
	const matrix = new Map<string, Map<string, { values: number[]; count: number }>>();
	const seriesSet = new Set<string>();
	let matchedRecords = 0;

	for (const rec of records) {
		const rawGroup = rec.frontmatter[groupBy];
		const category =
			timeBucket !== 'none'
				? bucketDateKey(rawGroup, timeBucket)
				: extractCategoryString(rawGroup);
		if (!category) continue;

		let numericVal: number | null = null;
		if (aggregation !== 'count') {
			numericVal = extractNumericValue(metric ? rec.frontmatter[metric] : undefined);
			if (numericVal === null) continue;
		}

		matchedRecords += 1;
		let catEntry = catBuckets.get(category);
		if (!catEntry) {
			catEntry = { values: [], count: 0 };
			catBuckets.set(category, catEntry);
		}
		catEntry.count += 1;
		if (numericVal !== null) catEntry.values.push(numericVal);

		if (multiSeries) {
			const sName = extractCategoryString(rec.frontmatter[seriesKey]) ?? 'Other';
			seriesSet.add(sName);
			let row = matrix.get(category);
			if (!row) {
				row = new Map();
				matrix.set(category, row);
			}
			let cell = row.get(sName);
			if (!cell) {
				cell = { values: [], count: 0 };
				row.set(sName, cell);
			}
			cell.count += 1;
			if (numericVal !== null) cell.values.push(numericVal);
		}
	}

	const rawItems = [...catBuckets.entries()].map(([category, bucket]) => ({
		category,
		value: computeAggregate(bucket.values, bucket.count, aggregation),
		count: bucket.count,
	}));

	if (timeBucket !== 'none') {
		rawItems.sort((a, b) => a.category.localeCompare(b.category));
	} else {
		rawItems.sort((a, b) => b.value - a.value || a.category.localeCompare(b.category));
	}

	const limitedItems =
		timeBucket !== 'none' && rawItems.length > limit
			? rawItems.slice(-limit)
			: rawItems.slice(0, limit);
	const totalValue = roundFloat(limitedItems.reduce((acc, item) => acc + Math.max(0, item.value), 0));
	const categories = limitedItems.map((i) => i.category);

	const items: CategoryDatum[] = limitedItems.map((item) => ({
		category: item.category,
		value: item.value,
		count: item.count,
		percentage: totalValue > 0 ? roundFloat((Math.max(0, item.value) / totalValue) * 100) : 0,
	}));

	const seriesRows: SeriesRow[] = [];
	if (multiSeries && seriesSet.size > 0) {
		const orderedSeries = [...seriesSet].sort((a, b) => a.localeCompare(b));
		for (const sName of orderedSeries) {
			const values: number[] = [];
			const counts: number[] = [];
			for (const cat of categories) {
				const cell = matrix.get(cat)?.get(sName);
				if (cell) {
					values.push(computeAggregate(cell.values, cell.count, aggregation));
					counts.push(cell.count);
				} else {
					values.push(0);
					counts.push(0);
				}
			}
			seriesRows.push({ series: sName, values, counts });
		}
	} else {
		seriesRows.push({
			series: aggregation !== 'count' && metric ? `${aggregation}(${metric})` : aggregation,
			values: items.map((i) => i.value),
			counts: items.map((i) => i.count),
		});
	}

	const defaultTitle =
		aggregation !== 'count' && metric
			? `${aggregation.toUpperCase()} of ${metric} by ${groupBy}`
			: `Notes by ${groupBy}`;

	return {
		title: opts.title?.trim() || defaultTitle,
		type: opts.type,
		aggregation,
		groupBy,
		metric,
		seriesKey,
		timeBucket,
		categories,
		items,
		series: seriesRows,
		totalValue,
		totalRecords: matchedRecords,
	};
}

/** Explicit alias for multi-series aggregation (Line and Stacked Bar charts). */
export function aggregateMultiSeries(
	records: readonly NoteRecord[],
	opts: AggregateOptions,
): AggregatedChartData {
	return aggregateRecords(records, opts);
}

/** Computes a clean axis scale with rounded ticks for bar, line, and stacked bar charts. */
export function computeNiceAxis(maxValue: number, targetTicks = 4): AxisScale {
	const safeMax = Number.isFinite(maxValue) && maxValue > 0 ? maxValue : 4;
	const tickCount = Math.max(2, Math.min(8, targetTicks));
	const rawStep = safeMax / tickCount;
	const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
	const residual = rawStep / magnitude;
	let niceFactor = 1;
	if (residual <= 1) niceFactor = 1;
	else if (residual <= 2) niceFactor = 2;
	else if (residual <= 2.5) niceFactor = 2.5;
	else if (residual <= 5) niceFactor = 5;
	else niceFactor = 10;

	const rawNiceStep = niceFactor * magnitude;
	const roundedStep = roundFloat(rawNiceStep);
	const step = roundedStep > 0 ? roundedStep : rawNiceStep;
	const rawNiceMax = Math.ceil(safeMax / step) * step;
	const niceMax = roundedStep > 0 ? roundFloat(rawNiceMax) : rawNiceMax;
	const ticks: number[] = [];
	const maxTicks = tickCount * 4;
	for (let i = 0; i <= maxTicks; i += 1) {
		const v = i * step;
		if (v > niceMax + step * 0.001) break;
		ticks.push(roundedStep > 0 ? roundFloat(v) : Number(v.toPrecision(6)));
	}
	return { min: 0, max: niceMax, step, ticks };
}

function escapeCsvCell(raw: string): string {
	if (/[",\r\n]/.test(raw)) {
		return `"${raw.replace(/"/g, '""')}"`;
	}
	return raw;
}

/** Serializes aggregated chart data into RFC-4180 compliant CSV with CRLF line endings. */
export function exportAggregatedCsv(data: AggregatedChartData): string {
	const lines: string[] = [];
	const multi = data.series.length > 1 || (isProChartType(data.type) && data.seriesKey.length > 0);

	if (multi) {
		const header = [data.groupBy, ...data.series.map((s) => s.series), 'Total'];
		lines.push(header.map(escapeCsvCell).join(','));
		for (let i = 0; i < data.categories.length; i += 1) {
			const cat = data.categories[i] ?? '';
			const vals = data.series.map((s) => s.values[i] ?? 0);
			const rowTotal = roundFloat(vals.reduce((a, b) => a + b, 0));
			lines.push([cat, ...vals.map(String), String(rowTotal)].map(escapeCsvCell).join(','));
		}
	} else {
		const valueCol =
			data.aggregation !== 'count' && data.metric
				? `${data.aggregation}_${data.metric}`
				: data.aggregation;
		lines.push([data.groupBy, valueCol, 'count', 'percentage'].map(escapeCsvCell).join(','));
		for (const item of data.items) {
			lines.push(
				[item.category, String(item.value), String(item.count), `${item.percentage}%`]
					.map(escapeCsvCell)
					.join(','),
			);
		}
	}

	return lines.join('\r\n');
}

export function sanitizeExportFilename(raw: string, fallback = 'chart'): string {
	const cleaned = raw
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return cleaned.length > 0 ? cleaned.slice(0, 64) : fallback;
}

/** Discovers available categorical and numeric frontmatter keys from a set of note records. */
export function discoverPropertyKeys(records: readonly NoteRecord[]): {
	allKeys: string[];
	numericKeys: string[];
	dateKeys: string[];
} {
	const allSet = new Set<string>();
	const numSet = new Set<string>();
	const dateSet = new Set<string>();

	for (const rec of records) {
		for (const [k, v] of Object.entries(rec.frontmatter)) {
			if (k === 'position' || k === 'cssclasses' || k === 'aliases') continue;
			allSet.add(k);
			if (extractNumericValue(v) !== null) numSet.add(k);
			if (parseIsoDateParts(v) !== null) dateSet.add(k);
		}
	}

	return {
		allKeys: [...allSet].sort((a, b) => a.localeCompare(b)),
		numericKeys: [...numSet].sort((a, b) => a.localeCompare(b)),
		dateKeys: [...dateSet].sort((a, b) => a.localeCompare(b)),
	};
}
