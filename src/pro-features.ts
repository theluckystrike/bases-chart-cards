// Feature catalog for the What Pro adds modal.
import type { WhatProFeature } from './license/github-obsidian';

export const PRO_FEATURES: readonly WhatProFeature[] = [
	{
		id: 'multi-series-charts',
		line: 'Render multi-series Line and Stacked Bar charts split across a secondary frontmatter series property.',
		gate: { file: 'src/settings.ts', text: 'proNotice(MULTI_SERIES_PRO_LEAD)' },
	},
	{
		id: 'time-bucket-grouping',
		line: 'Group date frontmatter fields into chronological day, week, month, or quarter buckets.',
		gate: { file: 'src/settings.ts', text: 'proNotice(TIME_BUCKET_PRO_LEAD)' },
	},
	{
		id: 'dashboard-presets',
		line: 'Save reusable chart presets and inspect multiple charts side by side in a responsive Dashboard grid.',
		gate: { file: 'src/main.ts', text: 'proNotice(DASHBOARD_PRO_LEAD)' },
	},
	{
		id: 'svg-csv-export',
		line: 'Export high-resolution SVG charts and RFC-4180 CSV data tables directly into your vault.',
		gate: { file: 'src/main.ts', text: 'proNotice(EXPORT_PRO_LEAD)' },
	},
];
