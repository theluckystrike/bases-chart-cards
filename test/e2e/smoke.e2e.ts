import { browser, expect } from '@wdio/globals';
import { lastNotice, pluginId, reloadPlugin } from './load';
import type BasesChartCardsPlugin from '../../src/main';

describe(`${pluginId} smoke test`, function () {
	it('is enabled and reloads with no console errors', async function () {
		const state = await reloadPlugin(pluginId);
		expect(state).toEqual({ enabled: true, reloaded: true, errors: [] });
	});

	it('opens the real Settings tab and renders ProValueCard with /pro/go attribution link', async function () {
		const settingsState = await browser.executeObsidian(async ({ app }, id) => {
			const p = (app as unknown as { plugins: { plugins: Record<string, BasesChartCardsPlugin> } })
				.plugins.plugins[id]!;
			p.pro?.signOut();
			const setting = (
				app as unknown as {
					setting: {
						open(): void;
						openTabById(tabId: string): void;
						close(): void;
					};
				}
			).setting;
			setting.open();
			setting.openTabById(id);
			await new Promise((r) => setTimeout(r, 350));

			const modal = activeDocument.querySelector('.modal.mod-settings');
			const cardHeadline =
				modal?.querySelector('.pf-pro-value-card-headline')?.textContent?.trim() ?? '';
			const cardHref =
				modal?.querySelector<HTMLAnchorElement>('.pf-pro-value-card-cta')?.getAttribute('href') ?? '';
			const text = modal?.textContent ?? '';
			setting.close();
			return { cardHeadline, cardHref, hasChartTypeSetting: text.includes('Default chart type') };
		}, pluginId);

		expect(settingsState.hasChartTypeSetting).toBe(true);
		expect(settingsState.cardHeadline).toContain('170+ NoteMods plugins');
		expect(settingsState.cardHref).toBe(`https://notemods.com/pro/go?p=${pluginId}&s=settings`);
	});

	it('opens Chart Cards view, switches Bar and Donut charts, shows hover tooltip, and renders bases-chart code block', async function () {
		await browser.executeObsidian(async ({ app }, id) => {
			const p = (app as unknown as { plugins: { plugins: Record<string, BasesChartCardsPlugin> } })
				.plugins.plugins[id]!;
			await p.openChartView({
				mode: 'single',
				source: 'base:Metrics/Q4 Revenue.base',
				chartType: 'bar',
				groupBy: 'status',
				metric: 'amount',
				aggregation: 'sum',
			});
		}, pluginId);

		await browser.waitUntil(
			async () =>
				await browser.execute(
					() => activeDocument.querySelectorAll('.bcc-view .bcc-bar-rect').length >= 2,
				),
			{ timeout: 8000, timeoutMsg: 'Bar chart did not render bars' },
		);

		const barState = await browser.execute(() => {
			const bars = activeDocument.querySelectorAll('.bcc-view .bcc-bar-rect');
			const first = bars[0];
			first?.dispatchEvent(new Event('mouseenter'));
			const tipText = activeDocument.querySelector('.bcc-view .bcc-tooltip')?.textContent ?? '';
			const toolbarHref =
				activeDocument
					.querySelector<HTMLAnchorElement>('.bcc-toolbar a.pf-pro-value-card-cta')
					?.getAttribute('href') ?? '';
			return { barCount: bars.length, tipText, toolbarHref };
		});

		expect(barState.barCount).toBeGreaterThanOrEqual(2);
		expect(barState.tipText.length).toBeGreaterThan(0);
		expect(barState.toolbarHref).toBe(`https://notemods.com/pro/go?p=${pluginId}&s=view-toolbar`);

		// Switch to Donut chart
		await browser.execute(() => {
			activeDocument.querySelector<HTMLButtonElement>('.bcc-type-btn[data-chart-type="donut"]')?.click();
		});
		await browser.waitUntil(
			async () =>
				await browser.execute(
					() => activeDocument.querySelectorAll('.bcc-view .bcc-donut-slice').length >= 2,
				),
			{ timeout: 5000, timeoutMsg: 'Donut chart did not render slices' },
		);

		// Render live bases-chart code block in a note
		const codeBlockOk = await browser.executeObsidian(async ({ app }, id) => {
			const p = (app as unknown as { plugins: { plugins: Record<string, BasesChartCardsPlugin> } })
				.plugins.plugins[id]!;
			const host = activeDocument.createElement('div');
			await p.renderCodeBlockChart(
				'type: bar\nbase: Metrics/Q4 Revenue.base\ngroupBy: team\nmetric: amount\naggregation: sum',
				host,
			);
			return host.querySelectorAll('.bcc-bar-rect').length >= 2;
		}, pluginId);
		expect(codeBlockOk).toBe(true);
	});

	it('opens What Pro adds modal and runs all 4 interactive demos without errors', async function () {
		await browser.executeObsidianCommand(`${pluginId}:what-pro-adds`);

		await browser.waitUntil(
			async () =>
				await browser.execute(() =>
					Array.from(activeDocument.querySelectorAll('.modal-title')).some((el) =>
						Boolean(el.textContent?.includes('What Pro adds')),
					),
				),
			{ timeout: 6000, timeoutMsg: 'What Pro adds modal did not open' },
		);

		const result = await browser.execute(() => {
			const modal = Array.from(activeDocument.querySelectorAll<HTMLElement>('.modal')).find((m) =>
				Boolean(m.querySelector('.modal-title')?.textContent?.includes('What Pro adds')),
			);
			const tryBtns = Array.from(modal?.querySelectorAll<HTMLButtonElement>('button') ?? []).filter(
				(b) => b.textContent?.trim() === 'Try it',
			);
			for (const btn of tryBtns) btn.click();
			const bodyText = modal?.querySelector('.modal-content')?.textContent ?? '';
			modal?.querySelector<HTMLElement>('.modal-close-button')?.click();
			return { demoCount: tryBtns.length, bodyText };
		});

		expect(result.demoCount).toBe(4);
		expect(result.bodyText).toContain('Chart type: line');
		expect(result.bodyText).toContain('Bucket interval: month');
		expect(result.bodyText).toContain('Active dashboard cards:');
		expect(result.bodyText).toContain('Core,Growth,Total');
	});

	it('with Pro active, renders multi-series Line & Stacked Bar, Dashboard grid presets, and exports SVG & CSV', async function () {
		const proResult = await browser.executeObsidian(async ({ app }, id) => {
			const p = (app as unknown as { plugins: { plugins: Record<string, BasesChartCardsPlugin> } })
				.plugins.plugins[id]!;
			const manager = p.pro as unknown as {
				opts: { http: unknown };
				refreshNow(): Promise<unknown>;
			};
			manager.opts.http = async () => ({
				status: 200,
				json: {
					data: {
						viewer: { login: 'e2e-sponsor' },
						user: {
							sponsorshipForViewerAsSponsor: {
								isActive: true,
								isOneTimePayment: false,
								tier: { name: '$5 a month', monthlyPriceInCents: 500 },
							},
						},
					},
				},
			});
			app.secretStorage.setSecret(`${id}-github-token`, `gho_${'0'.repeat(36)}`);
			await manager.refreshNow();

			const view = await p.openChartView({
				mode: 'single',
				source: 'base:Metrics/Q4 Revenue.base',
				chartType: 'line',
				groupBy: 'date',
				metric: 'amount',
				aggregation: 'sum',
				series: 'team',
				timeBucket: 'month',
			});
			await new Promise((r) => setTimeout(r, 300));
			const linePaths = activeDocument.querySelectorAll('.bcc-view .bcc-line-path').length;

			const data = view?.getCurrentData();
			const svgPath = data ? await p.exportChartSvgToVault(data) : null;
			const csvPath = data ? await p.exportChartCsvToVault(data) : null;
			const svgContent = svgPath
				? await app.vault.read(app.vault.getAbstractFileByPath(svgPath) as never)
				: '';
			const csvContent = csvPath
				? await app.vault.read(app.vault.getAbstractFileByPath(csvPath) as never)
				: '';

			await view?.setViewConfig({ chartType: 'stacked-bar' });
			await new Promise((r) => setTimeout(r, 250));
			const stackedSegs = activeDocument.querySelectorAll('.bcc-view .bcc-stacked-seg').length;

			await view?.setViewConfig({ mode: 'dashboard' });
			await new Promise((r) => setTimeout(r, 300));
			const dashboardCards = activeDocument.querySelectorAll('.bcc-dashboard-card').length;

			p.pro?.signOut();
			p.refreshViews();

			return {
				linePaths,
				stackedSegs,
				dashboardCards,
				svgOk: svgContent.startsWith('<svg ') && svgContent.includes('</svg>'),
				csvOk: csvContent.includes('Core,Growth,Total') && csvContent.includes('2026-01'),
			};
		}, pluginId);

		expect(proResult.linePaths).toBeGreaterThanOrEqual(2);
		expect(proResult.stackedSegs).toBeGreaterThanOrEqual(4);
		expect(proResult.dashboardCards).toBeGreaterThanOrEqual(2);
		expect(proResult.svgOk).toBe(true);
		expect(proResult.csvOk).toBe(true);

		const noticeText = await lastNotice();
		expect(typeof noticeText).toBe('string');
	});
});
