import { PluginSettingTab, type App, type Setting, type SettingDefinitionItem } from 'obsidian';
import {
	proNoticeKind,
	redrawKeepFocus,
	renderProValueCard,
	sponsorsSettingItemsWithWhatPro,
} from './license/github-obsidian';
import { helloSettingItems } from './hello/settings';
import {
	normalizeAggregation,
	normalizeChartType,
	normalizeTimeBucket,
	normalizeVaultPath,
	type AggregationFn,
	type ChartPreset,
	type ChartType,
} from './chart-core';
import {
	DASHBOARD_PRO_LEAD,
	EXPORT_PRO_LEAD,
	MULTI_SERIES_PRO_LEAD,
	PLUGIN_ID,
	PRO_LABEL,
	PRO_UI,
	TIME_BUCKET_PRO_LEAD,
	isPro,
	proNotice,
} from './pro';
import type BasesChartCardsPlugin from './main';

export interface BasesChartCardsSettings {
	defaultChartType: 'bar' | 'donut';
	defaultGroupBy: string;
	defaultMetric: string;
	defaultAggregation: AggregationFn;
	defaultFolder: string;
	maxCategories: number;
	showConfirmationNotices: boolean;
	/** Pro: enable multi-series Line and Stacked Bar charts. */
	enableMultiSeries: boolean;
	/** Pro: enable day/week/month/quarter time-bucket grouping. */
	enableTimeBuckets: boolean;
	/** Pro: enable Dashboard grid and saved chart presets. */
	enableDashboardPresets: boolean;
	/** Pro: destination vault folder for exported SVG and CSV files. */
	exportFolder: string;
	/** Pro: pixel width for high-resolution SVG exports. */
	exportWidth: number;
	/** Pro: saved chart presets for single view and Dashboard grid. */
	presets: ChartPreset[];
}

export const DEFAULT_PRESETS: readonly ChartPreset[] = [
	{
		id: 'preset-status-bar',
		name: 'Notes by status',
		type: 'bar',
		source: 'vault',
		groupBy: 'status',
		metric: '',
		aggregation: 'count',
		series: '',
		timeBucket: 'none',
		limit: 12,
	},
	{
		id: 'preset-monthly-trend',
		name: 'Monthly metric trend',
		type: 'line',
		source: 'vault',
		groupBy: 'date',
		metric: 'amount',
		aggregation: 'sum',
		series: 'category',
		timeBucket: 'month',
		limit: 12,
	},
];

export const DEFAULT_SETTINGS: BasesChartCardsSettings = {
	defaultChartType: 'bar',
	defaultGroupBy: 'status',
	defaultMetric: '',
	defaultAggregation: 'count',
	defaultFolder: '',
	maxCategories: 12,
	showConfirmationNotices: true,
	enableMultiSeries: true,
	enableTimeBuckets: true,
	enableDashboardPresets: true,
	exportFolder: 'Chart-Exports',
	exportWidth: 1200,
	presets: DEFAULT_PRESETS.map((p) => ({ ...p })),
};

function cleanKey(raw: unknown, fallback: string): string {
	if (typeof raw !== 'string') return fallback;
	const trimmed = raw.trim();
	return trimmed.length > 0 ? trimmed : fallback;
}

function normalizePreset(raw: unknown, index: number): ChartPreset | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `Preset ${index + 1}`;
	const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `preset-${index + 1}`;
	const limitRaw = typeof obj.limit === 'number' ? obj.limit : 12;
	return {
		id,
		name,
		type: normalizeChartType(obj.type, 'bar'),
		source: typeof obj.source === 'string' && obj.source.trim() ? obj.source.trim() : 'vault',
		groupBy: cleanKey(obj.groupBy, 'status'),
		metric: typeof obj.metric === 'string' ? obj.metric.trim() : '',
		aggregation: normalizeAggregation(obj.aggregation, 'count'),
		series: typeof obj.series === 'string' ? obj.series.trim() : '',
		timeBucket: normalizeTimeBucket(obj.timeBucket, 'none'),
		limit: Math.max(1, Math.min(50, Math.round(limitRaw))),
	};
}

export function normalizeSettings(raw: unknown): BasesChartCardsSettings {
	const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
	const rawType = normalizeChartType(obj.defaultChartType, DEFAULT_SETTINGS.defaultChartType);
	const defaultChartType: 'bar' | 'donut' = rawType === 'donut' ? 'donut' : 'bar';
	const exportFolderRaw = typeof obj.exportFolder === 'string' ? normalizeVaultPath(obj.exportFolder) : '';
	const maxCatRaw = typeof obj.maxCategories === 'number' ? obj.maxCategories : Number(obj.maxCategories);
	const maxCategories = Number.isFinite(maxCatRaw)
		? Math.max(3, Math.min(50, Math.round(maxCatRaw)))
		: DEFAULT_SETTINGS.maxCategories;
	const exportWidthRaw = typeof obj.exportWidth === 'number' ? obj.exportWidth : Number(obj.exportWidth);
	const exportWidth = Number.isFinite(exportWidthRaw)
		? Math.max(600, Math.min(2400, Math.round(exportWidthRaw)))
		: DEFAULT_SETTINGS.exportWidth;

	let presets: ChartPreset[];
	if (Array.isArray(obj.presets)) {
		presets = obj.presets
			.map((p, idx) => normalizePreset(p, idx))
			.filter((p): p is ChartPreset => p !== null);
	} else {
		presets = DEFAULT_PRESETS.map((p) => ({ ...p }));
	}

	return {
		defaultChartType,
		defaultGroupBy: cleanKey(obj.defaultGroupBy, DEFAULT_SETTINGS.defaultGroupBy),
		defaultMetric: typeof obj.defaultMetric === 'string' ? obj.defaultMetric.trim() : '',
		defaultAggregation: normalizeAggregation(obj.defaultAggregation, DEFAULT_SETTINGS.defaultAggregation),
		defaultFolder: typeof obj.defaultFolder === 'string' ? normalizeVaultPath(obj.defaultFolder) : '',
		maxCategories,
		showConfirmationNotices: obj.showConfirmationNotices !== false,
		enableMultiSeries: obj.enableMultiSeries !== false,
		enableTimeBuckets: obj.enableTimeBuckets !== false,
		enableDashboardPresets: obj.enableDashboardPresets !== false,
		exportFolder: exportFolderRaw || DEFAULT_SETTINGS.exportFolder,
		exportWidth,
		presets,
	};
}

export class BasesChartCardsSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: BasesChartCardsPlugin,
	) {
		super(app, plugin);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const proActive = isPro();
		return [
			...(this.plugin.hello ? helloSettingItems(this.plugin.hello) : []),
			{
				type: 'group',
				heading: 'Chart display',
				items: [
					{
						name: 'Default chart type',
						desc: 'Initial chart type when opening a new chart card view.',
						control: {
							type: 'dropdown',
							key: 'defaultChartType',
							defaultValue: DEFAULT_SETTINGS.defaultChartType,
							options: {
								bar: 'Bar chart',
								donut: 'Donut chart',
							},
						},
					},
					{
						name: 'Default group property',
						desc: 'YAML frontmatter key used for categories when no groupBy option is set.',
						control: {
							type: 'text',
							key: 'defaultGroupBy',
							placeholder: 'status',
						},
					},
					{
						name: 'Default metric property',
						desc: 'Optional numeric YAML frontmatter key for sum, avg, min, and max aggregations.',
						control: {
							type: 'text',
							key: 'defaultMetric',
							placeholder: 'amount',
						},
					},
					{
						name: 'Default aggregation',
						desc: 'Aggregation function applied to each category bucket.',
						control: {
							type: 'dropdown',
							key: 'defaultAggregation',
							defaultValue: DEFAULT_SETTINGS.defaultAggregation,
							options: {
								count: 'Count',
								sum: 'Sum',
								avg: 'Average',
								min: 'Minimum',
								max: 'Maximum',
							},
						},
					},
					{
						name: 'Default folder scope',
						desc: 'Optional vault folder path to pre-select when opening the chart view (leave blank for entire vault).',
						control: {
							type: 'text',
							key: 'defaultFolder',
							placeholder: 'Metrics',
						},
					},
					{
						name: 'Show confirmation notices',
						desc: 'Show brief notices after copying SVG markup, saving presets, or exporting files.',
						control: {
							type: 'toggle',
							key: 'showConfirmationNotices',
							defaultValue: DEFAULT_SETTINGS.showConfirmationNotices,
						},
					},
				],
			},
			{
				type: 'group',
				heading: `${PRO_LABEL} charts, dashboard, and export`,
				items: [
					{
						name: 'Multi-series Line and Stacked Bar charts',
						desc: `${PRO_LABEL}. Render multi-series Line and Stacked Bar charts split across a secondary frontmatter series key.`,
						control: {
							type: 'toggle',
							key: 'enableMultiSeries',
							defaultValue: DEFAULT_SETTINGS.enableMultiSeries,
						},
					},
					{
						name: 'Time-bucket grouping',
						desc: `${PRO_LABEL}. Group ISO date properties into chronological day, week, month, or quarter buckets.`,
						control: {
							type: 'toggle',
							key: 'enableTimeBuckets',
							defaultValue: DEFAULT_SETTINGS.enableTimeBuckets,
						},
					},
					{
						name: 'Multi-chart Dashboard grid and presets',
						desc: `${PRO_LABEL}. Save named chart presets and view multiple charts side by side in a Dashboard grid.`,
						control: {
							type: 'toggle',
							key: 'enableDashboardPresets',
							defaultValue: DEFAULT_SETTINGS.enableDashboardPresets,
						},
					},
					{
						name: 'Export folder',
						desc: `${PRO_LABEL}. Vault folder where high-resolution SVG and CSV exports are written.`,
						control: {
							type: 'text',
							key: 'exportFolder',
							placeholder: proActive ? 'Chart-Exports' : 'Chart-Exports (Pro)',
						},
					},
				],
			},
			{
				name: 'Pro catalog value',
				visible: () => !this.plugin.pro || proNoticeKind(this.plugin.pro) === 'pitch',
				render: (setting: Setting) => {
					setting.settingEl.empty();
					renderProValueCard(setting.settingEl, {
						pluginId: PLUGIN_ID,
						surface: 'settings',
						detail: PRO_UI.proSummary,
					});
				},
			},
			...(this.plugin.pro
				? sponsorsSettingItemsWithWhatPro(this.plugin.pro, PRO_UI, () => this.plugin.openWhatPro())
				: []),
		];
	}

	getControlValue(key: string): unknown {
		if (
			key === 'enableMultiSeries' ||
			key === 'enableTimeBuckets' ||
			key === 'enableDashboardPresets'
		) {
			return isPro() && this.plugin.settings[key];
		}
		if (key === 'exportFolder') {
			return isPro() ? this.plugin.settings.exportFolder : '';
		}
		return (this.plugin.settings as unknown as Record<string, unknown>)[key];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		if (
			key === 'defaultChartType' ||
			key === 'defaultGroupBy' ||
			key === 'defaultMetric' ||
			key === 'defaultAggregation' ||
			key === 'defaultFolder' ||
			key === 'showConfirmationNotices'
		) {
			this.plugin.settings = normalizeSettings({ ...this.plugin.settings, [key]: value });
			await this.plugin.saveSettings();
			this.plugin.refreshViews();
			return;
		}

		if (key === 'enableMultiSeries') {
			if (!isPro()) {
				proNotice(MULTI_SERIES_PRO_LEAD);
				redrawKeepFocus(this);
				return;
			}
			this.plugin.settings = normalizeSettings({ ...this.plugin.settings, enableMultiSeries: value });
			await this.plugin.saveSettings();
			this.plugin.refreshViews();
			return;
		}

		if (key === 'enableTimeBuckets') {
			if (!isPro()) {
				proNotice(TIME_BUCKET_PRO_LEAD);
				redrawKeepFocus(this);
				return;
			}
			this.plugin.settings = normalizeSettings({ ...this.plugin.settings, enableTimeBuckets: value });
			await this.plugin.saveSettings();
			this.plugin.refreshViews();
			return;
		}

		if (key === 'enableDashboardPresets') {
			if (!isPro()) {
				proNotice(DASHBOARD_PRO_LEAD);
				redrawKeepFocus(this);
				return;
			}
			this.plugin.settings = normalizeSettings({
				...this.plugin.settings,
				enableDashboardPresets: value,
			});
			await this.plugin.saveSettings();
			this.plugin.refreshViews();
			return;
		}

		if (key === 'exportFolder') {
			if (!isPro()) {
				proNotice(EXPORT_PRO_LEAD);
				redrawKeepFocus(this);
				return;
			}
			this.plugin.settings = normalizeSettings({ ...this.plugin.settings, exportFolder: value });
			await this.plugin.saveSettings();
		}
	}
}

export type { ChartType };
