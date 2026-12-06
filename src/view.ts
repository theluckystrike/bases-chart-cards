import { ItemView, Notice, type WorkspaceLeaf } from 'obsidian';
import {
	aggregateRecords,
	discoverPropertyKeys,
	isProChartType,
	isProTimeBucket,
	normalizeAggregation,
	normalizeChartType,
	normalizeTimeBucket,
	type AggregatedChartData,
	type AggregationFn,
	type ChartPreset,
	type ChartType,
	type TimeBucket,
} from './chart-core';
import { mountInteractiveSvg, renderChartSvg } from './chart-svg';
import {
	DASHBOARD_PRO_LEAD,
	EXPORT_PRO_LEAD,
	MULTI_SERIES_PRO_LEAD,
	TIME_BUCKET_PRO_LEAD,
	isPro,
	proGoUrl,
	proLabel,
	proNotice,
} from './pro';
import type BasesChartCardsPlugin from './main';

export const VIEW_TYPE_CHART_CARDS = 'bases-chart-cards-view';

export interface ChartViewState {
	mode?: 'single' | 'dashboard';
	source?: string;
	chartType?: ChartType;
	groupBy?: string;
	metric?: string;
	aggregation?: AggregationFn;
	series?: string;
	timeBucket?: TimeBucket;
}

export class BasesChartCardsView extends ItemView {
	private mode: 'single' | 'dashboard' = 'single';
	private source: string;
	private chartType: ChartType;
	private groupBy: string;
	private metric: string;
	private aggregation: AggregationFn;
	private series = '';
	private timeBucket: TimeBucket = 'none';
	private lastData: AggregatedChartData | null = null;
	private userSelectedGroupBy = false;
	private renderSeq = 0;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly plugin: BasesChartCardsPlugin,
	) {
		super(leaf);
		this.source = plugin.settings.defaultFolder ? `folder:${plugin.settings.defaultFolder}` : 'vault';
		this.chartType = plugin.settings.defaultChartType;
		this.groupBy = plugin.settings.defaultGroupBy;
		this.metric = plugin.settings.defaultMetric;
		this.aggregation = plugin.settings.defaultAggregation;
	}

	getViewType(): string {
		return VIEW_TYPE_CHART_CARDS;
	}

	getDisplayText(): string {
		return this.mode === 'dashboard' ? 'Bases chart dashboard' : 'Bases Chart Cards';
	}

	getIcon(): string {
		return 'bar-chart-2';
	}

	getCurrentData(): AggregatedChartData | null {
		return this.lastData;
	}

	getCurrentSpec(): ChartPreset {
		return {
			id: `preset-${Date.now()}`,
			name: this.lastData?.title || `${this.groupBy} (${this.chartType})`,
			type: this.chartType,
			source: this.source,
			groupBy: this.groupBy,
			metric: this.metric,
			aggregation: this.aggregation,
			series: this.series,
			timeBucket: this.timeBucket,
			limit: this.plugin.settings.maxCategories,
		};
	}

	getState(): Record<string, unknown> {
		return {
			mode: this.mode,
			source: this.source,
			chartType: this.chartType,
			groupBy: this.groupBy,
			metric: this.metric,
			aggregation: this.aggregation,
			series: this.series,
			timeBucket: this.timeBucket,
		};
	}

	async setState(state: unknown, result: { history: boolean }): Promise<void> {
		await super.setState(state, result);
		if (state && typeof state === 'object') {
			const s = state as ChartViewState;
			if (s.mode === 'dashboard' || s.mode === 'single') {
				this.mode =
					s.mode === 'dashboard' && isPro() && this.plugin.settings.enableDashboardPresets
						? 'dashboard'
						: 'single';
			}
			if (typeof s.source === 'string' && s.source.trim()) {
				if (s.source.trim() !== this.source) {
					this.source = s.source.trim();
					this.userSelectedGroupBy = false;
				}
			}
			if (s.chartType) {
				const next = normalizeChartType(s.chartType, this.plugin.settings.defaultChartType);
				this.chartType = isProChartType(next) && !this.canUseMultiSeries() ? 'bar' : next;
			}
			if (typeof s.groupBy === 'string' && s.groupBy.trim()) {
				this.groupBy = s.groupBy.trim();
				this.userSelectedGroupBy = true;
			}
			if (typeof s.metric === 'string') this.metric = s.metric.trim();
			if (s.aggregation) this.aggregation = normalizeAggregation(s.aggregation, 'count');
			if (typeof s.series === 'string') this.series = s.series.trim();
			if (s.timeBucket) {
				const nextBucket = normalizeTimeBucket(s.timeBucket, 'none');
				this.timeBucket = isProTimeBucket(nextBucket) && !this.canUseTimeBuckets() ? 'none' : nextBucket;
			}
		}
		await this.render();
	}

	async onOpen(): Promise<void> {
		await this.render();
	}

	async onClose(): Promise<void> {
		this.renderSeq += 1;
		this.lastData = null;
		this.contentEl.removeClass('bcc-view');
		this.contentEl.empty();
		await super.onClose();
	}

	private notifyProOrDisabled(featureEnabledInSettings: boolean, proLead: string, settingLabel: string): void {
		if (!isPro()) {
			proNotice(proLead);
		} else if (!featureEnabledInSettings) {
			new Notice(`Enable "${settingLabel}" in Bases Chart Cards settings to use this feature.`);
		}
	}

	async setViewConfig(next: ChartViewState): Promise<void> {
		// Validate Pro gates before mutating any view state
		if (next.mode === 'dashboard' && !this.canUseDashboard()) {
			this.notifyProOrDisabled(
				this.plugin.settings.enableDashboardPresets,
				DASHBOARD_PRO_LEAD,
				'Multi-chart Dashboard grid and presets',
			);
			return;
		}
		if (next.chartType && isProChartType(next.chartType) && !this.canUseMultiSeries()) {
			this.notifyProOrDisabled(
				this.plugin.settings.enableMultiSeries,
				MULTI_SERIES_PRO_LEAD,
				'Multi-series Line and Stacked Bar charts',
			);
			return;
		}
		if (next.timeBucket && isProTimeBucket(next.timeBucket) && !this.canUseTimeBuckets()) {
			this.notifyProOrDisabled(
				this.plugin.settings.enableTimeBuckets,
				TIME_BUCKET_PRO_LEAD,
				'Time-bucket grouping',
			);
			return;
		}

		const prevMode = this.mode;
		if (next.mode === 'dashboard' || next.mode === 'single') {
			this.mode = next.mode;
		}
		if (typeof next.source === 'string' && next.source.trim()) {
			if (next.source.trim() !== this.source) {
				this.source = next.source.trim();
				this.userSelectedGroupBy = false;
			}
		}
		if (next.chartType) this.chartType = next.chartType;
		if (typeof next.groupBy === 'string' && next.groupBy.trim()) {
			this.groupBy = next.groupBy.trim();
			this.userSelectedGroupBy = true;
		}
		if (typeof next.metric === 'string') this.metric = next.metric.trim();
		if (next.aggregation) this.aggregation = next.aggregation;
		if (typeof next.series === 'string') this.series = next.series.trim();
		if (next.timeBucket) this.timeBucket = next.timeBucket;
		if (prevMode !== this.mode) {
			(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
		}
		await this.render();
	}

	private canUseMultiSeries(): boolean {
		return isPro() && this.plugin.settings.enableMultiSeries;
	}

	private canUseTimeBuckets(): boolean {
		return isPro() && this.plugin.settings.enableTimeBuckets;
	}

	private canUseDashboard(): boolean {
		return isPro() && this.plugin.settings.enableDashboardPresets;
	}

	async render(): Promise<void> {
		const seq = ++this.renderSeq;

		// Enforce Free fallback if Pro was signed out while view was open
		if (this.mode === 'dashboard' && !this.canUseDashboard()) {
			this.mode = 'single';
			(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
		}
		if (isProChartType(this.chartType) && !this.canUseMultiSeries()) {
			this.chartType = 'bar';
		}
		if (isProTimeBucket(this.timeBucket) && !this.canUseTimeBuckets()) {
			this.timeBucket = 'none';
		}

		if (this.mode === 'dashboard') {
			const container = this.contentEl;
			container.empty();
			container.addClass('bcc-view');
			this.renderToolbar(container, { allKeys: [], numericKeys: [], dateKeys: [] });
			this.lastData = null;
			await this.renderDashboardGrid(container, seq);
			return;
		}

		const loaded = await this.plugin.collectRecords(this.source);
		if (seq !== this.renderSeq) return;

		if (loaded.defaultGroupBy && !this.userSelectedGroupBy) {
			this.groupBy = loaded.defaultGroupBy;
		}
		const discovered = discoverPropertyKeys(loaded.records);

		const container = this.contentEl;
		container.empty();
		container.addClass('bcc-view');

		this.renderToolbar(container, discovered);

		const data = aggregateRecords(loaded.records, {
			type: this.chartType,
			groupBy: this.groupBy,
			metric: this.metric,
			aggregation: this.aggregation,
			seriesKey: this.canUseMultiSeries() ? this.series : '',
			timeBucket: this.canUseTimeBuckets() ? this.timeBucket : 'none',
			limit: this.plugin.settings.maxCategories,
		});
		this.lastData = data;

		const card = container.createDiv({
			cls: 'bcc-chart-card',
			attr: { role: 'region', 'aria-label': 'Chart preview' },
		});
		const metaBar = card.createDiv({ cls: 'bcc-card-meta' });
		metaBar.createSpan({
			cls: 'bcc-meta-summary',
			text: `${loaded.label} · ${data.totalRecords} matching note${data.totalRecords === 1 ? '' : 's'} · ${data.categories.length} bucket${data.categories.length === 1 ? '' : 's'}`,
			attr: { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' },
		});

		const actions = metaBar.createDiv({ cls: 'bcc-card-actions' });
		const copyBtn = actions.createEl('button', {
			type: 'button',
			cls: 'bcc-btn',
			text: 'Copy SVG',
		});
		copyBtn.addEventListener('click', () => {
			void this.plugin.copyChartSvg(data);
		});

		const savePresetBtn = actions.createEl('button', {
			type: 'button',
			cls: 'bcc-btn',
			text: isPro() ? 'Save preset' : proLabel('Save preset'),
		});
		savePresetBtn.addEventListener('click', () => {
			if (!this.canUseDashboard()) {
				proNotice(DASHBOARD_PRO_LEAD);
				return;
			}
			void this.plugin.savePreset(this.getCurrentSpec()).then(() => this.render());
		});

		const exportSvgBtn = actions.createEl('button', {
			type: 'button',
			cls: 'bcc-btn',
			text: isPro() ? 'Export SVG' : proLabel('Export SVG'),
		});
		exportSvgBtn.addEventListener('click', () => {
			if (!isPro()) {
				proNotice(EXPORT_PRO_LEAD);
				return;
			}
			void this.plugin.exportChartSvgToVault(data);
		});

		const exportCsvBtn = actions.createEl('button', {
			type: 'button',
			cls: 'bcc-btn',
			text: isPro() ? 'Export CSV' : proLabel('Export CSV'),
		});
		exportCsvBtn.addEventListener('click', () => {
			if (!isPro()) {
				proNotice(EXPORT_PRO_LEAD);
				return;
			}
			void this.plugin.exportChartCsvToVault(data);
		});

		const svgHost = card.createDiv({ cls: 'bcc-svg-host' });
		const svgMarkup = renderChartSvg(data, { width: 720, height: 340 });
		mountInteractiveSvg(svgHost, svgMarkup);
	}

	private renderToolbar(
		container: HTMLElement,
		discovered: { allKeys: string[]; numericKeys: string[]; dateKeys: string[] },
	): void {
		const toolbar = container.createDiv({
			cls: 'bcc-toolbar',
			attr: { role: 'toolbar', 'aria-label': 'Chart controls' },
		});

		// Row 1: Mode switcher + Source selector + Chart type buttons + Pro CTA
		const row1 = toolbar.createDiv({ cls: 'bcc-toolbar-row' });

		const modeGroup = row1.createDiv({
			cls: 'bcc-segmented',
			attr: { role: 'group', 'aria-label': 'View mode' },
		});
		const singleBtn = modeGroup.createEl('button', {
			type: 'button',
			cls: `bcc-seg-btn${this.mode === 'single' ? ' is-active' : ''}`,
			text: 'Single chart',
			attr: { 'aria-pressed': this.mode === 'single' ? 'true' : 'false' },
		});
		singleBtn.setAttr('data-mode', 'single');
		singleBtn.addEventListener('click', () => {
			void this.setViewConfig({ mode: 'single' });
		});

		const dashBtn = modeGroup.createEl('button', {
			type: 'button',
			cls: `bcc-seg-btn${this.mode === 'dashboard' ? ' is-active' : ''}`,
			text: isPro() ? 'Dashboard' : proLabel('Dashboard'),
			attr: { 'aria-pressed': this.mode === 'dashboard' ? 'true' : 'false' },
		});
		dashBtn.setAttr('data-mode', 'dashboard');
		dashBtn.addEventListener('click', () => {
			void this.setViewConfig({ mode: 'dashboard' });
		});
		bindGroupArrowKeys(modeGroup);

		if (this.mode === 'dashboard') {
			if (!isPro()) {
				const cta = row1.createEl('a', {
					cls: 'pf-pro-value-card-cta bcc-toolbar-cta',
					text: 'Get Pro',
					href: proGoUrl('view-toolbar'),
				});
				cta.setAttr('target', '_blank');
				cta.setAttr('rel', 'noopener');
			}
			return;
		}

		const sourceSelect = row1.createEl('select', { cls: 'bcc-select' });
		sourceSelect.setAttr('aria-label', 'Data source');
		const sourceOpts = this.plugin.listSourceOptions();
		if (this.source && !sourceOpts.some((o) => o.value === this.source)) {
			sourceOpts.push({ value: this.source, label: this.source });
		}
		for (const opt of sourceOpts) {
			const o = sourceSelect.createEl('option', { value: opt.value, text: opt.label });
			if (opt.value === this.source) o.selected = true;
		}
		sourceSelect.addEventListener('change', () => {
			void this.setViewConfig({ source: sourceSelect.value });
		});

		const typeGroup = row1.createDiv({
			cls: 'bcc-segmented',
			attr: { role: 'group', 'aria-label': 'Chart type' },
		});
		const chartTypes: { id: ChartType; label: string; pro: boolean }[] = [
			{ id: 'bar', label: 'Bar', pro: false },
			{ id: 'donut', label: 'Donut', pro: false },
			{ id: 'line', label: isPro() ? 'Line' : proLabel('Line'), pro: true },
			{ id: 'stacked-bar', label: isPro() ? 'Stacked' : proLabel('Stacked'), pro: true },
		];
		for (const ct of chartTypes) {
			const active = this.chartType === ct.id;
			const btn = typeGroup.createEl('button', {
				type: 'button',
				cls: `bcc-seg-btn bcc-type-btn${active ? ' is-active' : ''}`,
				text: ct.label,
				attr: { 'aria-pressed': active ? 'true' : 'false' },
			});
			btn.setAttr('data-chart-type', ct.id);
			btn.addEventListener('click', () => {
				void this.setViewConfig({ chartType: ct.id });
			});
		}
		bindGroupArrowKeys(typeGroup);

		if (!isPro()) {
			const cta = row1.createEl('a', {
				cls: 'pf-pro-value-card-cta bcc-toolbar-cta',
				text: 'Get Pro',
				href: proGoUrl('view-toolbar'),
			});
			cta.setAttr('target', '_blank');
			cta.setAttr('rel', 'noopener');
		}

		// Row 2: Field mapping (Group by, Aggregation, Metric, Series, Time bucket)
		const row2 = toolbar.createDiv({ cls: 'bcc-toolbar-row' });

		this.createSelectField(
			row2,
			'Group by',
			this.groupBy,
			mergeOptions(discovered.allKeys, [this.groupBy, 'status', 'category', 'date']),
			(val) => void this.setViewConfig({ groupBy: val }),
		);

		this.createSelectField(
			row2,
			'Aggregate',
			this.aggregation,
			['count', 'sum', 'avg', 'min', 'max'],
			(val) => void this.setViewConfig({ aggregation: normalizeAggregation(val, 'count') }),
		);

		this.createSelectField(
			row2,
			'Metric',
			this.metric,
			['', ...mergeOptions(discovered.numericKeys, this.metric ? [this.metric] : [])],
			(val) => void this.setViewConfig({ metric: val }),
			'(none)',
		);

		this.createSelectField(
			row2,
			isPro() ? 'Series' : proLabel('Series'),
			this.series,
			['', ...mergeOptions(discovered.allKeys, this.series ? [this.series] : [])],
			(val) => {
				if (val && !this.canUseMultiSeries()) {
					this.notifyProOrDisabled(
						this.plugin.settings.enableMultiSeries,
						MULTI_SERIES_PRO_LEAD,
						'Multi-series Line and Stacked Bar charts',
					);
					void this.render();
					return;
				}
				// Auto-switch Bar/Donut to Stacked Bar when a series split is selected
				const nextType = val && !isProChartType(this.chartType) ? 'stacked-bar' : undefined;
				void this.setViewConfig(nextType ? { series: val, chartType: nextType } : { series: val });
			},
			'(single)',
		);

		this.createSelectField(
			row2,
			isPro() ? 'Time bucket' : proLabel('Time bucket'),
			this.timeBucket,
			['none', 'day', 'week', 'month', 'quarter'],
			(val) => {
				const b = normalizeTimeBucket(val, 'none');
				if (isProTimeBucket(b) && !this.canUseTimeBuckets()) {
					proNotice(TIME_BUCKET_PRO_LEAD);
					void this.render();
					return;
				}
				void this.setViewConfig({ timeBucket: b });
			},
		);
	}

	private createSelectField(
		parent: HTMLElement,
		labelText: string,
		currentValue: string,
		options: string[],
		onChange: (val: string) => void,
		emptyLabel?: string,
	): void {
		const wrap = parent.createEl('label', { cls: 'bcc-field' });
		wrap.createSpan({ cls: 'bcc-field-label', text: labelText });
		const select = wrap.createEl('select', {
			cls: 'bcc-select',
			attr: { 'aria-label': labelText },
		});
		for (const opt of options) {
			const o = select.createEl('option', {
				value: opt,
				text: opt === '' ? (emptyLabel ?? '(none)') : opt,
			});
			if (opt === currentValue) o.selected = true;
		}
		select.addEventListener('change', () => onChange(select.value));
	}

	private async renderDashboardGrid(container: HTMLElement, seq: number): Promise<void> {
		const header = container.createDiv({ cls: 'bcc-dashboard-header' });
		header.createSpan({
			cls: 'bcc-meta-summary',
			text: `Saved presets (${this.plugin.settings.presets.length})`,
			attr: { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' },
		});

		const grid = container.createDiv({ cls: 'bcc-dashboard-grid' });
		if (this.plugin.settings.presets.length === 0) {
			grid.createDiv({
				cls: 'bcc-empty-msg',
				text: 'No saved chart presets yet. Switch to Single chart and select Save preset.',
			});
			return;
		}

		for (const preset of this.plugin.settings.presets) {
			const loaded = await this.plugin.collectRecords(preset.source);
			if (seq !== this.renderSeq) return;

			const card = grid.createDiv({ cls: 'bcc-dashboard-card' });
			card.setAttr('data-preset-id', preset.id);

			const cardTop = card.createDiv({ cls: 'bcc-dashboard-card-top' });
			cardTop.createSpan({ cls: 'bcc-dashboard-card-title', text: preset.name });

			const cardBtns = cardTop.createDiv({ cls: 'bcc-card-actions' });
			const openBtn = cardBtns.createEl('button', {
				type: 'button',
				cls: 'bcc-btn',
				text: 'Open',
				attr: { 'aria-label': `Open preset ${preset.name}` },
			});
			openBtn.addEventListener('click', () => {
				void this.setViewConfig({
					mode: 'single',
					source: preset.source,
					chartType: preset.type,
					groupBy: preset.groupBy,
					metric: preset.metric,
					aggregation: preset.aggregation,
					series: preset.series,
					timeBucket: preset.timeBucket,
				});
			});

			const delBtn = cardBtns.createEl('button', {
				type: 'button',
				cls: 'bcc-btn',
				text: 'Remove',
				attr: { 'aria-label': `Remove preset ${preset.name}` },
			});
			delBtn.addEventListener('click', () => {
				void this.plugin.deletePreset(preset.id).then(() => this.render());
			});

			const data = aggregateRecords(loaded.records, {
				type: preset.type,
				groupBy: preset.groupBy,
				metric: preset.metric,
				aggregation: preset.aggregation,
				seriesKey: preset.series,
				timeBucket: preset.timeBucket,
				title: preset.name,
				limit: preset.limit,
			});
			const svgHost = card.createDiv({ cls: 'bcc-svg-host' });
			mountInteractiveSvg(svgHost, renderChartSvg(data, { width: 520, height: 260 }));
		}
	}
}

function bindGroupArrowKeys(groupEl: HTMLElement): void {
	groupEl.addEventListener('keydown', (evt: KeyboardEvent) => {
		if (evt.key !== 'ArrowLeft' && evt.key !== 'ArrowRight' && evt.key !== 'Home' && evt.key !== 'End') {
			return;
		}
		const buttons = Array.from(groupEl.querySelectorAll<HTMLButtonElement>('button'));
		if (buttons.length <= 1) return;
		const active = evt.target as HTMLButtonElement | null;
		const idx = active ? buttons.indexOf(active) : -1;
		if (idx < 0) return;
		let nextIdx = idx;
		if (evt.key === 'ArrowRight') nextIdx = (idx + 1) % buttons.length;
		else if (evt.key === 'ArrowLeft') nextIdx = (idx - 1 + buttons.length) % buttons.length;
		else if (evt.key === 'Home') nextIdx = 0;
		else if (evt.key === 'End') nextIdx = buttons.length - 1;
		evt.preventDefault();
		buttons[nextIdx]?.focus();
	});
}

function mergeOptions(primary: string[], extras: string[]): string[] {
	const set = new Set<string>();
	for (const p of primary) {
		if (p) set.add(p);
	}
	for (const e of extras) {
		if (e) set.add(e);
	}
	return [...set];
}
