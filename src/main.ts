import { MarkdownRenderChild, Notice, Plugin, TFile, TFolder } from 'obsidian';
import { setupHello, type HelloController } from './hello/index';
import type { SponsorsManager } from './license/index';
import { createGitHubSponsors, type WhatProModal } from './license/github-obsidian';
import {
	aggregateRecords,
	exportAggregatedCsv,
	isProChartType,
	isProTimeBucket,
	matchesBaseFilter,
	normalizeVaultPath,
	parseBaseChartSource,
	parseChartBlockSpec,
	sanitizeExportFilename,
	type AggregatedChartData,
	type ChartPreset,
	type NoteRecord,
} from './chart-core';
import { mountInteractiveSvg, renderChartSvg } from './chart-svg';
import {
	DASHBOARD_PRO_LEAD,
	EXPORT_PRO_LEAD,
	MULTI_SERIES_PRO_LEAD,
	PLUGIN_ID,
	SPONSORS,
	TIME_BUCKET_PRO_LEAD,
	UPGRADE_COMMAND_ID,
	UPGRADE_COMMAND_NAME,
	bindPro,
	bindWhatPro,
	isPro,
	openUpgradePage,
	proNotice,
	resetPro,
} from './pro';
import {
	BasesChartCardsSettingTab,
	DEFAULT_SETTINGS,
	normalizeSettings,
	type BasesChartCardsSettings,
} from './settings';
import { openWhatPro } from './what-pro';
import { BasesChartCardsView, VIEW_TYPE_CHART_CARDS, type ChartViewState } from './view';
import whatsNewContent from './whats-new.json';

export interface SourceOption {
	value: string;
	label: string;
}

export interface LoadedChartRecords {
	label: string;
	records: NoteRecord[];
	defaultGroupBy?: string;
}

class BasesChartCodeBlockChild extends MarkdownRenderChild {
	private renderSeq = 0;

	constructor(
		containerEl: HTMLElement,
		private readonly plugin: BasesChartCardsPlugin,
		private readonly sourceText: string,
	) {
		super(containerEl);
	}

	async render(): Promise<void> {
		const seq = ++this.renderSeq;
		await this.plugin.renderCodeBlockChart(this.sourceText, this.containerEl, () => seq === this.renderSeq);
	}

	onunload(): void {
		this.renderSeq += 1;
		this.plugin.unregisterCodeBlockChild(this);
	}
}

export default class BasesChartCardsPlugin extends Plugin {
	settings: BasesChartCardsSettings = { ...DEFAULT_SETTINGS };
	hello: HelloController | null = null;
	pro: SponsorsManager | null = null;
	private refreshTimer: number | null = null;
	private unsubPro: (() => void) | null = null;
	private codeBlockChildren = new Set<BasesChartCodeBlockChild>();

	async onload(): Promise<void> {
		this.hello = setupHello(this, whatsNewContent);
		await this.loadSettings();

		this.pro = createGitHubSponsors(this.app, this.manifest.id, SPONSORS, this);
		this.pro.init();
		bindPro(this.pro);
		bindWhatPro(() => {
			this.openWhatPro();
		});
		this.unsubPro = this.pro.onChange(() => {
			this.refreshViews();
		});
		this.app.workspace.onLayoutReady(() => {
			void this.pro?.refresh();
		});

		this.registerView(VIEW_TYPE_CHART_CARDS, (leaf) => new BasesChartCardsView(leaf, this));

		this.registerMarkdownCodeBlockProcessor('bases-chart', (sourceText, el, ctx) => {
			const child = new BasesChartCodeBlockChild(el, this, sourceText);
			ctx.addChild(child);
			this.codeBlockChildren.add(child);
			void child.render();
		});

		this.addRibbonIcon('bar-chart-2', 'Open Bases Chart Cards', () => {
			void this.openChartView();
		});

		this.addCommand({
			id: 'open-chart-view',
			name: 'Open chart view',
			callback: () => {
				void this.openChartView();
			},
		});

		this.addCommand({
			id: 'open-active-base-chart',
			name: 'Open chart for active base or folder',
			callback: () => {
				void this.openChartView({ source: this.resolveActiveSource(), mode: 'single' });
			},
		});

		this.addCommand({
			id: 'open-chart-dashboard',
			name: 'Open chart dashboard',
			callback: () => {
				if (!isPro()) {
					proNotice(DASHBOARD_PRO_LEAD);
					return;
				}
				if (!this.settings.enableDashboardPresets) {
					new Notice('Enable "Multi-chart Dashboard grid and presets" in Bases Chart Cards settings.');
					return;
				}
				void this.openChartView({ mode: 'dashboard' });
			},
		});

		this.addCommand({
			id: 'copy-chart-svg',
			name: 'Copy active chart SVG',
			callback: () => {
				const data = this.getActiveChartView()?.getCurrentData();
				if (!data) {
					new Notice('Open a chart view first to copy SVG.');
					return;
				}
				void this.copyChartSvg(data);
			},
		});

		this.addCommand({
			id: 'export-chart-svg',
			name: 'Export active chart as SVG',
			callback: () => {
				if (!isPro()) {
					proNotice(EXPORT_PRO_LEAD);
					return;
				}
				const data = this.getActiveChartView()?.getCurrentData();
				if (!data) {
					new Notice('Open a chart view first to export SVG.');
					return;
				}
				void this.exportChartSvgToVault(data);
			},
		});

		this.addCommand({
			id: 'export-chart-csv',
			name: 'Export active chart as CSV',
			callback: () => {
				if (!isPro()) {
					proNotice(EXPORT_PRO_LEAD);
					return;
				}
				const data = this.getActiveChartView()?.getCurrentData();
				if (!data) {
					new Notice('Open a chart view first to export CSV.');
					return;
				}
				void this.exportChartCsvToVault(data);
			},
		});

		this.addCommand({
			id: 'what-pro-adds',
			name: 'What Pro adds',
			callback: () => {
				this.openWhatPro();
			},
		});

		this.addCommand({
			id: UPGRADE_COMMAND_ID,
			name: UPGRADE_COMMAND_NAME,
			callback: () => {
				openUpgradePage('command');
			},
		});

		this.addSettingTab(new BasesChartCardsSettingTab(this.app, this));

		this.registerEvent(
			this.app.metadataCache.on('changed', () => {
				this.scheduleRefresh();
			}),
		);
		this.registerEvent(
			this.app.vault.on('modify', (file) => {
				if (file instanceof TFile && file.extension === 'base') {
					this.scheduleRefresh();
				}
			}),
		);
		this.registerEvent(
			this.app.vault.on('delete', () => {
				this.scheduleRefresh();
			}),
		);
		this.registerEvent(
			this.app.vault.on('rename', () => {
				this.scheduleRefresh();
			}),
		);
		this.app.workspace.onLayoutReady(() => {
			this.registerEvent(
				this.app.vault.on('create', () => {
					this.scheduleRefresh();
				}),
			);
		});
	}

	onunload(): void {
		if (this.refreshTimer !== null) {
			window.clearTimeout(this.refreshTimer);
			this.refreshTimer = null;
		}
		this.codeBlockChildren.clear();
		this.unsubPro?.();
		this.unsubPro = null;
		this.pro = null;
		this.hello = null;
		resetPro();
	}

	unregisterCodeBlockChild(child: BasesChartCodeBlockChild): void {
		this.codeBlockChildren.delete(child);
	}

	async loadSettings(): Promise<void> {
		this.settings = normalizeSettings(await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	openWhatPro(): WhatProModal {
		return openWhatPro(this.app, this.pro, PLUGIN_ID, this.manifest.name);
	}

	private getActiveChartView(): BasesChartCardsView | null {
		const active = this.app.workspace.getActiveViewOfType(BasesChartCardsView);
		if (active) return active;
		const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_CHART_CARDS)[0];
		return leaf?.view instanceof BasesChartCardsView ? leaf.view : null;
	}

	private resolveActiveSource(): string {
		const activeFile = this.app.workspace.getActiveFile();
		if (activeFile?.extension === 'base') {
			return `base:${activeFile.path}`;
		}
		const parentPath = activeFile?.parent?.path ?? '';
		if (parentPath && parentPath !== '/') {
			return `folder:${normalizeVaultPath(parentPath)}`;
		}
		return this.settings.defaultFolder ? `folder:${this.settings.defaultFolder}` : 'vault';
	}

	async openChartView(initial?: ChartViewState): Promise<BasesChartCardsView | null> {
		const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_CHART_CARDS);
		const existing = leaves[0];
		const leaf = existing ?? this.app.workspace.getLeaf(true);
		if (!existing) {
			await leaf.setViewState({
				type: VIEW_TYPE_CHART_CARDS,
				active: true,
				state: initial ? { ...initial } : undefined,
			});
			await this.app.workspace.revealLeaf(leaf);
		} else {
			// Reveal first so Obsidian materializes any DeferredView before applying config
			await this.app.workspace.revealLeaf(leaf);
			if (initial && leaf.view instanceof BasesChartCardsView) {
				await leaf.view.setViewConfig(initial);
			}
		}
		return leaf.view instanceof BasesChartCardsView ? leaf.view : null;
	}

	listSourceOptions(): SourceOption[] {
		const opts: SourceOption[] = [{ value: 'vault', label: 'Entire vault' }];
		const allFiles = this.app.vault.getFiles();
		const bases = allFiles
			.filter((f) => f.extension === 'base')
			.sort((a, b) => a.path.localeCompare(b.path));
		for (const base of bases) {
			opts.push({ value: `base:${base.path}`, label: `Base: ${base.path}` });
		}

		const folders = new Set<string>();
		for (const f of this.app.vault.getMarkdownFiles()) {
			const dir = f.parent?.path ?? '';
			if (!dir || dir === '/') continue;
			const parts = normalizeVaultPath(dir).split('/').filter(Boolean);
			let acc = '';
			for (const part of parts) {
				acc = acc ? `${acc}/${part}` : part;
				folders.add(acc);
			}
		}
		for (const dir of [...folders].sort((a, b) => a.localeCompare(b))) {
			if (dir) opts.push({ value: `folder:${dir}`, label: `Folder: ${dir}` });
		}
		return opts;
	}

	async collectRecords(source: string): Promise<LoadedChartRecords> {
		const mdFiles = this.app.vault.getMarkdownFiles();
		const allRecords: NoteRecord[] = mdFiles.map((file) => {
			const cache = this.app.metadataCache.getFileCache(file);
			const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;
			const inlineTags = (cache?.tags ?? []).map((t) => t.tag);
			return {
				path: file.path,
				basename: file.basename,
				frontmatter: fm,
				tags: inlineTags,
			};
		});

		const trimmed = source.trim();
		const normalizedSource =
			!trimmed || trimmed === 'vault'
				? 'vault'
				: trimmed.startsWith('base:') || trimmed.startsWith('folder:')
					? trimmed
					: trimmed.endsWith('.base')
						? `base:${normalizeVaultPath(trimmed)}`
						: `folder:${normalizeVaultPath(trimmed)}`;

		if (normalizedSource.startsWith('base:')) {
			const basePath = normalizeVaultPath(normalizedSource.slice('base:'.length));
			const abstract = this.app.vault.getAbstractFileByPath(basePath);
			if (abstract instanceof TFile) {
				try {
					const yamlText = await this.app.vault.cachedRead(abstract);
					const filter = parseBaseChartSource(yamlText);
					const filtered = allRecords.filter((rec) => matchesBaseFilter(rec, filter));
					return {
						label: `Base: ${basePath}`,
						records: filtered,
						defaultGroupBy: filter.groupBy,
					};
				} catch {
					return { label: `Base: ${basePath}`, records: [] };
				}
			}
			return { label: `Base: ${basePath}`, records: [] };
		}

		if (normalizedSource.startsWith('folder:')) {
			const folderPath = normalizeVaultPath(normalizedSource.slice('folder:'.length));
			const filtered = allRecords.filter((rec) => {
				const norm = normalizeVaultPath(rec.path);
				return !folderPath || norm.startsWith(`${folderPath}/`);
			});
			return {
				label: folderPath ? `Folder: ${folderPath}` : 'Entire vault',
				records: filtered,
			};
		}

		return { label: 'Entire vault', records: allRecords };
	}

	async renderCodeBlockChart(
		sourceText: string,
		el: HTMLElement,
		isCurrent: () => boolean = () => true,
	): Promise<void> {
		const spec = parseChartBlockSpec(sourceText, {
			type: this.settings.defaultChartType,
			groupBy: '',
			metric: this.settings.defaultMetric,
			aggregation: this.settings.defaultAggregation,
			limit: this.settings.maxCategories,
		});

		if (isProChartType(spec.type) && (!isPro() || !this.settings.enableMultiSeries)) {
			if (!isCurrent()) return;
			el.empty();
			const wrapper = el.createDiv({ cls: 'bcc-codeblock-card' });
			this.renderCodeBlockProGate(wrapper, MULTI_SERIES_PRO_LEAD);
			return;
		}
		if (isProTimeBucket(spec.timeBucket) && (!isPro() || !this.settings.enableTimeBuckets)) {
			if (!isCurrent()) return;
			el.empty();
			const wrapper = el.createDiv({ cls: 'bcc-codeblock-card' });
			this.renderCodeBlockProGate(wrapper, TIME_BUCKET_PRO_LEAD);
			return;
		}

		const loaded = await this.collectRecords(spec.source);
		if (!isCurrent()) return;

		el.empty();
		const wrapper = el.createDiv({ cls: 'bcc-codeblock-card' });
		const resolvedGroupBy = spec.groupBy || loaded.defaultGroupBy || this.settings.defaultGroupBy;
		const data = aggregateRecords(loaded.records, {
			type: spec.type,
			groupBy: resolvedGroupBy,
			metric: spec.metric,
			aggregation: spec.aggregation,
			seriesKey: spec.series,
			timeBucket: spec.timeBucket,
			title: spec.title,
			limit: spec.limit,
		});

		const header = wrapper.createDiv({ cls: 'bcc-card-meta' });
		header.createSpan({
			cls: 'bcc-meta-summary',
			text: `${loaded.label} · ${data.totalRecords} note${data.totalRecords === 1 ? '' : 's'}`,
			attr: { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' },
		});
		const copyBtn = header.createEl('button', {
			type: 'button',
			cls: 'bcc-btn',
			text: 'Copy SVG',
			attr: { 'aria-label': 'Copy chart SVG' },
		});
		copyBtn.addEventListener('click', () => {
			void this.copyChartSvg(data);
		});

		const svgHost = wrapper.createDiv({ cls: 'bcc-svg-host' });
		mountInteractiveSvg(svgHost, renderChartSvg(data, { width: 640, height: 300 }));
	}

	private renderCodeBlockProGate(wrapper: HTMLElement, message: string): void {
		const gate = wrapper.createDiv({ cls: 'bcc-pro-gate' });
		gate.createEl('p', { text: message });
		const btn = gate.createEl('button', {
			type: 'button',
			cls: 'bcc-btn',
			text: 'See what Pro adds',
		});
		btn.addEventListener('click', () => {
			this.openWhatPro();
		});
	}

	async copyChartSvg(data: AggregatedChartData): Promise<string> {
		const svg = renderChartSvg(data, { width: 960, height: 480, standalone: true });
		try {
			await navigator.clipboard.writeText(svg);
			if (this.settings.showConfirmationNotices) {
				new Notice('Copied chart SVG to clipboard.');
			}
		} catch {
			new Notice('Unable to access clipboard. Use Export SVG instead.');
		}
		return svg;
	}

	async savePreset(preset: ChartPreset): Promise<void> {
		if (!isPro() || !this.settings.enableDashboardPresets) {
			proNotice(DASHBOARD_PRO_LEAD);
			return;
		}
		const existingIdx = this.settings.presets.findIndex((p) => p.id === preset.id);
		if (existingIdx >= 0) {
			this.settings.presets[existingIdx] = { ...preset };
		} else {
			this.settings.presets.push({ ...preset });
		}
		await this.saveSettings();
		if (this.settings.showConfirmationNotices) {
			new Notice(`Saved chart preset "${preset.name}".`);
		}
	}

	async deletePreset(id: string): Promise<void> {
		this.settings.presets = this.settings.presets.filter((p) => p.id !== id);
		await this.saveSettings();
		if (this.settings.showConfirmationNotices) {
			new Notice('Removed chart preset.');
		}
	}

	private async ensureFolder(folderPath: string): Promise<string> {
		const norm = normalizeVaultPath(folderPath);
		if (!norm) return '';
		const parts = norm.split('/');
		let current = '';
		for (const part of parts) {
			current = current ? `${current}/${part}` : part;
			const existing = this.app.vault.getAbstractFileByPath(current);
			if (!existing) {
				try {
					await this.app.vault.createFolder(current);
				} catch {
					// Folder may already exist due to a concurrent export or case-insensitive FS
				}
			} else if (!(existing instanceof TFolder)) {
				break;
			}
		}
		return norm;
	}

	private nextAvailablePath(folder: string, baseName: string, ext: string): string {
		const prefix = folder ? `${folder}/` : '';
		let candidate = `${prefix}${baseName}.${ext}`;
		let counter = 2;
		while (this.app.vault.getAbstractFileByPath(candidate)) {
			candidate = `${prefix}${baseName}-${counter}.${ext}`;
			counter += 1;
		}
		return candidate;
	}

	async exportChartSvgToVault(data: AggregatedChartData): Promise<string | null> {
		if (!isPro()) {
			proNotice(EXPORT_PRO_LEAD);
			return null;
		}
		try {
			const folder = await this.ensureFolder(this.settings.exportFolder);
			const width = this.settings.exportWidth;
			const height = Math.round(width * 0.5);
			const svg = renderChartSvg(data, { width, height, standalone: true });
			const baseName = sanitizeExportFilename(data.title, 'chart');
			const targetPath = this.nextAvailablePath(folder, baseName, 'svg');
			await this.app.vault.create(targetPath, svg);
			if (this.settings.showConfirmationNotices) {
				new Notice(`Exported SVG chart to ${targetPath}.`);
			}
			return targetPath;
		} catch {
			new Notice('Unable to write SVG export. Check your export folder in settings.');
			return null;
		}
	}

	async exportChartCsvToVault(data: AggregatedChartData): Promise<string | null> {
		if (!isPro()) {
			proNotice(EXPORT_PRO_LEAD);
			return null;
		}
		try {
			const folder = await this.ensureFolder(this.settings.exportFolder);
			const csv = exportAggregatedCsv(data);
			const baseName = sanitizeExportFilename(data.title, 'chart');
			const targetPath = this.nextAvailablePath(folder, baseName, 'csv');
			await this.app.vault.create(targetPath, csv);
			if (this.settings.showConfirmationNotices) {
				new Notice(`Exported CSV data to ${targetPath}.`);
			}
			return targetPath;
		} catch {
			new Notice('Unable to write CSV export. Check your export folder in settings.');
			return null;
		}
	}

	refreshViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_CHART_CARDS)) {
			if (leaf.view instanceof BasesChartCardsView) {
				void leaf.view.render();
			}
		}
		for (const child of [...this.codeBlockChildren]) {
			void child.render();
		}
	}

	private scheduleRefresh(): void {
		if (this.refreshTimer !== null) {
			window.clearTimeout(this.refreshTimer);
		}
		this.refreshTimer = window.setTimeout(() => {
			this.refreshTimer = null;
			this.refreshViews();
		}, 250);
	}
}

export const NOTEMODS_TIER2_META = { cutoff: '2026-12-04T00:00:00Z', oneTimeTier: 690565, monthlyTier: 690564, oneTimeUsd: 29, monthlyUsd: 9 };
