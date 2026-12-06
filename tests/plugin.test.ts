import { describe, expect, it } from 'vitest';
import { App } from 'obsidian-test-mocks/obsidian';
import BasesChartCardsPlugin from '../src/main';
import {
	PRO_MONTHLY_CHECKOUT_URL_V2,
	PRO_SPONSOR_CHECKOUT_URL_V2,
	TIER2_CUTOFF_MS,
	monthlySponsorUrl,
	sponsorUrl,
} from '../src/license/github';
import { whatProModel } from '../src/license/github-obsidian';
import { PRO_VALUE_HEADLINE } from '../src/license/pro-value-card';
import { PLUGIN_ID, PRO_UI, SPONSORS } from '../src/pro';
import { PRO_FEATURES } from '../src/pro-features';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/settings';
import manifest from '../manifest.json';

describe('BasesChartCardsPlugin', () => {
	it('loads with default settings against an in-memory vault', async () => {
		const app = App.createConfigured__({ files: { 'notes/a.md': '# Hello world' } });
		const plugin = new BasesChartCardsPlugin(app as never, manifest as never);
		await plugin.loadSettings();
		expect(plugin.settings).toEqual(DEFAULT_SETTINGS);
	});

	it('repairs bad saved settings', () => {
		expect(normalizeSettings({ prefix: 5 as never })).toEqual(DEFAULT_SETTINGS);
		expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
	});

	it('returns empty records cleanly when a base source file is missing', async () => {
		const app = App.createConfigured__({ files: { 'notes/a.md': '# Hello world' } });
		const plugin = new BasesChartCardsPlugin(app as never, manifest as never);
		const loaded = await plugin.collectRecords('base:missing.base');
		expect(loaded.records).toEqual([]);
	});

	it('keeps TIER2_CUTOFF_MS, dual Pro checkout tiers, and 278+ NoteMods copy intact', () => {
		expect(TIER2_CUTOFF_MS).toBe(Date.parse('2026-12-04T00:00:00Z'));
		expect(PRO_SPONSOR_CHECKOUT_URL_V2).toContain('tier_id=690565&frequency=one-time');
		expect(PRO_MONTHLY_CHECKOUT_URL_V2).toContain('tier_id=690564&frequency=recurring');
		expect(sponsorUrl(SPONSORS)).toContain('tier_id=690565&frequency=one-time');
		expect(monthlySponsorUrl(SPONSORS)).toContain('tier_id=690564&frequency=recurring');
		expect(PRO_VALUE_HEADLINE).toContain('278+');

		const model = whatProModel(
			null,
			{ pluginId: PLUGIN_ID, features: [...PRO_FEATURES], priceText: PRO_UI.priceText },
			SPONSORS,
		);
		expect(model.sponsorUrl).toContain('tier_id=690565&frequency=one-time');
		expect(model.monthlySponsorUrl).toContain('tier_id=690564&frequency=recurring');
		expect(model.monthlySponsorText).toContain('cancel anytime');
	});
});
