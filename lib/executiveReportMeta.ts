// Client-safe preset metadata (no server imports)
export type PresetId = 'portfolio' | 'pipeline' | 'scorecard' | 'marketing' | 'governance';
export type Period = 'all' | 'mtd' | 'qtd' | 'ytd';
export const PRESETS: { id: PresetId; title: string; blurb: string }[] = [
  { id: 'portfolio',  title: 'Executive Portfolio & Yield Snapshot',        blurb: 'Availability mix, gross vs net effective rent roll, incentives' },
  { id: 'pipeline',   title: 'Sales Velocity & Synergy Pipeline Forecast',  blurb: 'Inquiry funnel, conversion, ageing, budget demand' },
  { id: 'scorecard',  title: 'Consultant & Ingestion Team Scorecard',       blurb: 'Per-consultant pipeline results and AXIOM ingestion throughput' },
  { id: 'marketing',  title: 'Marketing & Portal Readiness Audit',          blurb: 'PropertyFinder / Qatar Living readiness of available units' },
  { id: 'governance', title: 'Data Governance & Master Code Integrity',     blurb: 'Code format, uniqueness and missing-data exceptions' },
];
