// Executive (CEO) report engine — read-only aggregation + multi-sheet XLSX builder.
// Sheet 1 = KPI roll-ups (formulas over Sheet 2 where practical), Sheet 2 = underlying records.
import ExcelJS from 'exceljs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@supabase/supabase-js';
import { auditAllPortals } from '@/lib/portalReadiness';
import { canDraft } from '@/lib/listingDraft';
import { contactsFor, zoneNames } from '@/lib/propertyDemand';

import { PRESETS, PresetId, Period } from '@/lib/executiveReportMeta';
export { PRESETS };
export type { PresetId, Period };
export interface ReportScope { period: Period; vacantOnly: boolean; activePipelineOnly: boolean }

const TERMINAL = ['won', 'lost', 'cancelled', 'closed'];
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function periodStart(p: Period, now = new Date()): Date | null {
  if (p === 'all') return null;
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  if (p === 'mtd') return new Date(Date.UTC(y, m, 1));
  if (p === 'qtd') return new Date(Date.UTC(y, Math.floor(m / 3) * 3, 1));
  return new Date(Date.UTC(y, 0, 1));
}
const periodLabel = (p: Period) => ({ all: 'All time', mtd: 'Month to date', qtd: 'Quarter to date', ytd: 'Year to date' }[p]);

async function pageAll(build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>): Promise<Row[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const UNIT_FIELDS =
  'id, unit_code, property, unit_no, zone, zone_code, type, config, rent, bathrooms, furnishing, status, listing_type, smart_code, master_code, ' +
  'floor, size_sqm, parking, kitchen, amenities, media_url, agency_fee, month_free_applicable, month_free_days, pro_rata_applicable, created_at, updated_at';

export async function loadReportData(admin: SupabaseClient, scope: ReportScope) {
  const since = periodStart(scope.period);
  let units = await pageAll((f, t) => admin.from('units').select(UNIT_FIELDS).order('id').range(f, t));
  const totalUnits = units.length;
  if (since) units = units.filter(u => u.updated_at && new Date(u.updated_at) >= since);
  if (scope.vacantOnly) units = units.filter(u => u.status === 'Available');

  let inquiries = await pageAll((f, t) => admin.from('inquiries')
    .select('id, ref_no, status, listing_type, property_type, config, budget_min, budget_max, source, match_count, assigned_agent, created_at, status_changed_at').order('created_at').range(f, t));
  if (since) inquiries = inquiries.filter(i => new Date(i.created_at) >= since);
  if (scope.activePipelineOnly) inquiries = inquiries.filter(i => !TERMINAL.includes(i.status));

  const { data: agents } = await admin.from('cr_agents').select('agent_code, full_name');
  const agentName = new Map<string, string>((agents ?? []).map((a: Row) => [a.agent_code, a.full_name]));

  return { units, totalUnits, inquiries, agentName, since };
}

// ── workbook helpers ──────────────────────────────────────────────────────────
const NAVY = 'FF14213D', GOLD = 'FFC9A84C', GREY = 'FFF3F4F6';
const FONT = 'Arial';

class Sheet1 {
  ws: ExcelJS.Worksheet; r = 1;
  constructor(wb: ExcelJS.Workbook, title: string, scope: ReportScope, generatedBy: string, rows: number) {
    this.ws = wb.addWorksheet('Executive Summary', { views: [{ showGridLines: false }] });
    this.ws.columns = [{ width: 44 }, { width: 22 }, { width: 22 }, { width: 62 }];
    const t = this.ws.getCell('A1'); t.value = title; t.font = { name: FONT, size: 16, bold: true, color: { argb: NAVY } };
    this.ws.getCell('A2').value = `Scope: ${periodLabel(scope.period)}${scope.vacantOnly ? ' · Vacant only' : ''}${scope.activePipelineOnly ? ' · Active pipeline only' : ''} · ${rows} record(s)`;
    this.ws.getCell('A3').value = `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC by ${generatedBy} · live data`;
    ['A2', 'A3'].forEach(a => { this.ws.getCell(a).font = { name: FONT, size: 9, color: { argb: 'FF6B7280' } }; });
    this.r = 5;
  }
  section(name: string) {
    const row = this.ws.getRow(this.r++);
    row.getCell(1).value = name.toUpperCase();
    for (let c = 1; c <= 4; c++) { const cell = row.getCell(c); cell.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; }
  }
  kpi(label: string, value: number | string | { formula: string; result: number }, fmt?: string, note?: string) {
    const row = this.ws.getRow(this.r++);
    row.getCell(1).value = label;
    const v = row.getCell(2); v.value = value as ExcelJS.CellValue; v.alignment = { horizontal: 'right' };
    if (fmt) v.numFmt = fmt;
    if (note) { row.getCell(4).value = note; row.getCell(4).font = { name: FONT, size: 9, italic: true, color: { argb: 'FF6B7280' } }; row.getCell(4).alignment = { wrapText: true, vertical: 'top' }; }
    row.getCell(1).font = { name: FONT, size: 10 }; v.font = { name: FONT, size: 10, bold: true };
  }
  table(headers: string[], rows: (string | number)[][], fmts: (string | undefined)[] = []) {
    const h = this.ws.getRow(this.r++);
    headers.forEach((x, i) => { const c = h.getCell(i + 1); c.value = x; c.font = { name: FONT, size: 9, bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREY } }; });
    rows.forEach(rw => { const row = this.ws.getRow(this.r++); rw.forEach((x, i) => { const c = row.getCell(i + 1); c.value = x; c.font = { name: FONT, size: 10 }; if (fmts[i]) c.numFmt = fmts[i]!; }); });
    this.r++;
  }
  blank() { this.r++; }
  notes(lines: string[]) {
    this.section('Notes & assumptions');
    lines.forEach(l => { const rowNo = this.r++; const c = this.ws.getRow(rowNo).getCell(1); c.value = l; c.font = { name: FONT, size: 9, color: { argb: 'FF374151' } }; this.ws.mergeCells(rowNo, 1, rowNo, 4); c.alignment = { wrapText: true, vertical: 'top' }; });
  }
}

function records(wb: ExcelJS.Workbook, name: string, headers: { h: string; w?: number; fmt?: string }[], rows: (string | number | boolean | null)[][]) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = headers.map(x => ({ header: x.h, width: x.w ?? 16 }));
  rows.forEach(r => ws.addRow(r));
  ws.getRow(1).eachCell(c => { c.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; });
  headers.forEach((x, i) => { if (x.fmt) ws.getColumn(i + 1).numFmt = x.fmt; });
  ws.eachRow((row, n) => { if (n > 1) row.eachCell(c => { c.font = { name: FONT, size: 10 }; }); });
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  return ws;
}

const L = (n: number) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const pct = (a: number, b: number) => (b ? a / b : 0);
const QAR = '#,##0;(#,##0);-';
const num = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v));
const countBy = (rows: Row[], f: (r: Row) => string) => { const m = new Map<string, number>(); rows.forEach(r => { const k = f(r) || '(blank)'; m.set(k, (m.get(k) ?? 0) + 1); }); return Array.from(m).sort((a, b) => b[1] - a[1]); };

// ── presets ───────────────────────────────────────────────────────────────────
export async function buildExecutiveWorkbook(
  admin: SupabaseClient, preset: PresetId, scope: ReportScope, generatedBy: string,
): Promise<{ buffer: Buffer; filename: string; rows: number }> {
  const d = await loadReportData(admin, scope);
  const wb = new ExcelJS.Workbook(); wb.creator = 'REIMS'; wb.created = new Date();
  const title = PRESETS.find(p => p.id === preset)!.title;
  let rowCount = 0;

  if (preset === 'portfolio') {
    const u = d.units; rowCount = u.length;
    const s = new Sheet1(wb, title, scope, generatedBy, u.length);
    const recHeaders = [
      { h: 'Property', w: 28 }, { h: 'Unit No', w: 10 }, { h: 'Master Code', w: 20 }, { h: 'Smart Code', w: 18 }, { h: 'Type' }, { h: 'Config' }, { h: 'Zone', w: 22 },
      { h: 'Status' }, { h: 'Monthly Rent (QAR)', fmt: QAR, w: 18 }, { h: 'Gross Annual (QAR)', fmt: QAR, w: 18 }, { h: 'Free Days', w: 10 }, { h: 'Free-Period Credit (QAR)', fmt: QAR, w: 22 }, { h: 'Net Effective Annual (QAR)', fmt: QAR, w: 24 },
    ];
    const rows = u.map((x, i) => {
      const n = i + 2; const free = x.month_free_applicable ? num(x.month_free_days) : 0;
      return [x.property, x.unit_no, x.master_code, x.smart_code, x.type, x.config, x.zone, x.status, num(x.rent),
        { formula: `I${n}*12`, result: num(x.rent) * 12 }, free, { formula: `I${n}/30*K${n}`, result: (num(x.rent) / 30) * free },
        { formula: `J${n}-L${n}`, result: num(x.rent) * 12 - (num(x.rent) / 30) * free }] as unknown as (string | number)[];
    });
    const last = u.length + 1; const R = (c: string) => `'Unit Records'!${c}2:${c}${last}`;
    const cnt = (st: string) => u.filter(x => x.status === st).length;
    const gross = u.reduce((a, x) => a + num(x.rent) * 12, 0);
    const credit = u.reduce((a, x) => a + (x.month_free_applicable ? (num(x.rent) / 30) * num(x.month_free_days) : 0), 0);
    s.section('Availability (not occupancy)');
    s.kpi('Units in scope', { formula: `COUNTA(${R('B')})`, result: u.length }, '#,##0');
    s.kpi('Available', { formula: `COUNTIF(${R('H')},"Available")`, result: cnt('Available') }, '#,##0');
    s.kpi('Reserved', { formula: `COUNTIF(${R('H')},"Reserved")`, result: cnt('Reserved') }, '#,##0');
    s.kpi('Under maintenance', { formula: `COUNTIF(${R('H')},"Under_Maintenance")`, result: cnt('Under_Maintenance') }, '#,##0');
    s.kpi('Availability rate %', { formula: `IFERROR(B${s.r - 3}/B${s.r - 4},0)`, result: pct(cnt('Available'), u.length) }, '0.0%',
      'Share of units currently Available. This is NOT an occupancy rate: leased units are not written back to the units table yet.');
    s.blank(); s.section('Rent roll (12-month basis)');
    s.kpi('Gross annual rent roll (QAR)', { formula: `SUM(${R('J')})`, result: gross }, QAR, 'Monthly rent × 12 for every unit in scope.');
    s.kpi('Free-period incentives (QAR)', { formula: `SUM(${R('L')})`, result: credit }, QAR, 'Month Free: rent ÷ 30 × free days (units flagged Month Free Applicable).');
    s.kpi('Pro-rata adjustment (QAR)', 0, QAR, 'Pro-Rata is not set on any unit today, so this line is zero.');
    s.kpi('Net effective annual rent roll (QAR)', { formula: `SUM(${R('M')})`, result: gross - credit }, QAR);
    s.kpi('Incentive leakage %', { formula: `IFERROR(B${s.r - 3}/B${s.r - 4},0)`, result: pct(credit, gross) }, '0.00%');
    s.kpi('Average monthly rent (QAR)', { formula: `IFERROR(AVERAGE(${R('I')}),0)`, result: u.length ? u.reduce((a, x) => a + num(x.rent), 0) / u.length : 0 }, QAR);
    s.blank(); s.section('By property type');
    s.table(['Type', 'Units', 'Gross annual (QAR)'], countBy(u, x => x.type).map(([t, c]) => [t, c, u.filter(x => (x.type || '(blank)') === t).reduce((a, x) => a + num(x.rent) * 12, 0)]), [undefined, '#,##0', QAR]);
    s.section('Top 10 zones by units');
    s.table(['Zone', 'Units', 'Avg monthly rent (QAR)'], countBy(u, x => x.zone).slice(0, 10).map(([z, c]) => { const zr = u.filter(x => (x.zone || '(blank)') === z); return [z, c, zr.reduce((a, x) => a + num(x.rent), 0) / zr.length]; }), [undefined, '#,##0', QAR]);
    s.notes([
      `Period filter uses "last updated" on units (listed date is not populated). Total units in database: ${d.totalUnits}.`,
      'Net effective rent roll deducts only Month Free incentives; there is no pro-rata data yet.',
    ]);
    records(wb, 'Unit Records', recHeaders, rows);
  }

  if (preset === 'pipeline') {
    const q = d.inquiries; rowCount = q.length;
    const s = new Sheet1(wb, title, scope, generatedBy, q.length);
    const now = Date.now();
    const rows = q.map(x => [x.ref_no, x.status, x.listing_type, x.property_type, x.config, num(x.budget_min), num(x.budget_max), x.source, num(x.match_count),
      d.agentName.get(x.assigned_agent) ?? x.assigned_agent ?? '(unassigned)', String(x.created_at).slice(0, 10), Math.floor((now - new Date(x.created_at).getTime()) / 86400000)]);
    const last = q.length + 1; const R = (c: string) => `'Inquiry Records'!${c}2:${c}${last}`;
    const n = (st: string) => q.filter(x => x.status === st).length;
    const active = q.filter(x => !TERMINAL.includes(x.status)).length;
    s.section('Pipeline');
    s.kpi('Inquiries in scope', { formula: `COUNTA(${R('A')})`, result: q.length }, '#,##0');
    s.kpi('Active (not won / lost / cancelled / closed)', active, '#,##0');
    s.kpi('Won', { formula: `COUNTIF(${R('B')},"won")`, result: n('won') }, '#,##0');
    s.kpi('Closed', { formula: `COUNTIF(${R('B')},"closed")`, result: n('closed') }, '#,##0');
    s.kpi('Lost + cancelled', n('lost') + n('cancelled'), '#,##0');
    s.kpi('Pipeline conversion % (won ÷ inquiries)', { formula: `IFERROR(B${s.r - 4}/B${s.r - 6},0)`, result: pct(n('won'), q.length) }, '0.0%',
      `Based on ${q.length} inquiries — a small base, read with care. "Closed" is reported separately and not counted as won.`);
    s.kpi('Viewing → negotiating stage (live)', n('viewing') + n('negotiating'), '#,##0');
    const avgAge = q.length ? q.reduce((a, x) => a + (now - new Date(x.created_at).getTime()) / 86400000, 0) / q.length : 0;
    s.kpi('Average inquiry age (days)', avgAge, '0.0');
    s.blank(); s.section('Funnel by status');
    s.table(['Status', 'Inquiries', '% of total'], countBy(q, x => x.status).map(([k, c]) => [k, c, pct(c, q.length)]), [undefined, '#,##0', '0.0%']);
    s.section('Active demand by budget band (QAR / month)');
    const band = (x: Row) => { const v = num(x.budget_max) || num(x.budget_min); return !v ? '(not specified)' : v < 4000 ? '< 4,000' : v < 6000 ? '4,000–6,000' : v < 8000 ? '6,000–8,000' : v < 12000 ? '8,000–12,000' : '12,000+'; };
    s.table(['Budget band', 'Active inquiries'], countBy(q.filter(x => !TERMINAL.includes(x.status)), band), [undefined, '#,##0']);
    s.notes(['Client names, phones and emails are deliberately excluded from this report.', 'Period filter applies to inquiry creation date.']);
    records(wb, 'Inquiry Records', [{ h: 'Ref' }, { h: 'Status' }, { h: 'Listing' }, { h: 'Property Type' }, { h: 'Config' }, { h: 'Budget Min', fmt: QAR }, { h: 'Budget Max', fmt: QAR }, { h: 'Source' }, { h: 'Matches' }, { h: 'Consultant', w: 26 }, { h: 'Created' }, { h: 'Age (days)' }], rows);
  }

  if (preset === 'scorecard') {
    const q = d.inquiries;
    const by = new Map<string, Row[]>(); q.forEach(x => { const k = d.agentName.get(x.assigned_agent) ?? x.assigned_agent ?? '(unassigned)'; by.set(k, [...(by.get(k) ?? []), x]); });
    const score = Array.from(by, ([name, rs]) => {
      const c = (st: string[]) => rs.filter(x => st.includes(x.status)).length;
      return { name, total: rs.length, active: rs.filter(x => !TERMINAL.includes(x.status)).length, viewing: c(['viewing', 'negotiating', 'won', 'closed']), won: c(['won']), lost: c(['lost', 'cancelled']) };
    }).sort((a, b) => b.total - a.total);
    rowCount = score.length;
    const ic = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { db: { schema: 'ingest' } });
    let runs = await pageAll((f, t) => ic.from('upload_runs').select('id, source_file, status, record_count, approved_count, exported_count, uploaded_at, uploaded_by').order('uploaded_at', { ascending: false }).range(f, t));
    if (d.since) runs = runs.filter(r => new Date(r.uploaded_at) >= d.since!);
    const s = new Sheet1(wb, title, scope, generatedBy, score.length);
    const recSum = runs.reduce((a, r) => a + num(r.record_count), 0), appSum = runs.reduce((a, r) => a + num(r.approved_count), 0), expSum = runs.reduce((a, r) => a + num(r.exported_count), 0);
    s.section('Consultant pipeline');
    s.kpi('Consultants with inquiries', score.filter(x => x.name !== '(unassigned)').length, '#,##0');
    s.kpi('Inquiries unassigned', by.get('(unassigned)')?.length ?? 0, '#,##0');
    s.blank(); s.section('Ingestion throughput (AXIOM)');
    s.kpi('Upload runs', runs.length, '#,##0');
    s.kpi('Records extracted', recSum, '#,##0');
    s.kpi('Records approved', appSum, '#,##0');
    s.kpi('Approval rate %', pct(appSum, recSum), '0.0%');
    s.kpi('Exported to REIMS', expSum, '#,##0');
    s.kpi('Export rate % (of approved)', pct(expSum, appSum), '0.0%');
    s.blank(); s.section('Scorecard by consultant');
    s.table(['Consultant', 'Inquiries', 'Win rate %'], score.map(x => [x.name, x.total, pct(x.won, x.total)]), [undefined, '#,##0', '0.0%']);
    s.notes(['Win rate = won ÷ inquiries assigned. Viewings count inquiries that reached viewing, negotiating, won or closed.', 'Consultants are resolved from the agent registry; ingestion figures come from the AXIOM upload runs table.']);
    records(wb, 'Consultant Records', [{ h: 'Consultant', w: 28 }, { h: 'Inquiries' }, { h: 'Active' }, { h: 'Reached Viewing+' }, { h: 'Won' }, { h: 'Lost / Cancelled' }, { h: 'Win Rate', fmt: '0.0%' }],
      score.map((x, i) => [x.name, x.total, x.active, x.viewing, x.won, x.lost, { formula: `IFERROR(E${i + 2}/B${i + 2},0)`, result: pct(x.won, x.total) }] as unknown as (string | number)[]));
    records(wb, 'Ingestion Runs', [{ h: 'Source File', w: 40 }, { h: 'Status' }, { h: 'Records' }, { h: 'Approved' }, { h: 'Exported' }, { h: 'Uploaded' }, { h: 'By', w: 20 }],
      runs.map(r => [r.source_file, r.status, num(r.record_count), num(r.approved_count), num(r.exported_count), String(r.uploaded_at).slice(0, 10), r.uploaded_by]));
  }

  if (preset === 'marketing') {
    const u = d.units.filter(x => x.status === 'Available'); rowCount = u.length;
    const zones = await zoneNames(u.map(x => x.zone_code));
    const contacts = new Map<string, { name: string | null; phone: string | null }>();
    const ids = u.map(x => x.id);
    for (let i = 0; i < ids.length; i += 200) (await contactsFor(admin, ids.slice(i, i + 200))).forEach((v, k) => contacts.set(k, v));
    const { data: listings } = await admin.from('properties').select('unit_id, ref_no, status, published_pf_url, published_ql_url, published_other_url').not('unit_id', 'is', null);
    const listed = new Map<string, Row>((listings ?? []).map((l: Row) => [l.unit_id, l]));
    const rows = u.map((x, i) => {
      const c = contacts.get(x.id) ?? { name: null, phone: null };
      const a = auditAllPortals({ unit: x, zoneName: zones.get(String(x.zone_code)) ?? null, contactName: c.name, contactPhone: c.phone, hasDraft: canDraft({ type: x.type, config: x.config }) });
      const l = listed.get(x.id);
      return { x, a, c, l, rec: [x.property, x.unit_no, x.master_code, x.smart_code, x.type, x.config, num(x.rent), a.propertyfinder.score / 100, a.propertyfinder.ready ? 'Ready' : 'Not ready', a.qatarliving.score / 100, a.qatarliving.ready ? 'Ready' : 'Not ready',
        a.propertyfinder.infoComplete ? 'Yes' : 'No', a.propertyfinder.picturesOk ? 'Yes' : 'No', (c.name || c.phone) ? 'Yes' : 'No', l ? l.ref_no : '', l ? (l.status === 'active' ? 'Published' : 'Draft') : 'Not listed',
        a.propertyfinder.missingRequired.join('; ')] };
    });
    const last = u.length + 1; const R = (col: string) => `'Unit Readiness'!${col}2:${col}${last}`;
    const cnt = (f: (r: (typeof rows)[0]) => boolean) => rows.filter(f).length;
    {
      const s = new Sheet1(wb, title, scope, generatedBy, u.length);
      s.section('Portal readiness (available units)');
      s.kpi('Available units assessed', { formula: `COUNTA(${R('B')})`, result: u.length }, '#,##0');
      s.kpi('PropertyFinder ready', { formula: `COUNTIF(${R('I')},"Ready")`, result: cnt(r => r.a.propertyfinder.ready) }, '#,##0');
      s.kpi('PropertyFinder readiness %', { formula: `IFERROR(B${s.r - 1}/B${s.r - 2},0)`, result: pct(cnt(r => r.a.propertyfinder.ready), u.length) }, '0.0%');
      s.kpi('Qatar Living ready (provisional rules)', { formula: `COUNTIF(${R('K')},"Ready")`, result: cnt(r => r.a.qatarliving.ready) }, '#,##0');
      s.kpi('Qatar Living readiness %', { formula: `IFERROR(B${s.r - 1}/B${s.r - 4},0)`, result: pct(cnt(r => r.a.qatarliving.ready), u.length) }, '0.0%', 'Provisional: Qatar Living rules are a copy of PropertyFinder until its requirements are supplied.');
      s.kpi('Complete info %', pct(cnt(r => r.a.propertyfinder.infoComplete), u.length), '0.0%');
      s.kpi('Pictures (link) available %', pct(cnt(r => r.a.propertyfinder.picturesOk), u.length), '0.0%');
      s.kpi('Contact person assigned %', pct(cnt(r => !!(r.c.name || r.c.phone)), u.length), '0.0%');
      s.blank(); s.section('Listing status');
      s.kpi('Draft listings', cnt(r => !!r.l && r.l.status !== 'active'), '#,##0');
      s.kpi('Published listings (Active, with proof link)', cnt(r => !!r.l && r.l.status === 'active'), '#,##0');
      s.kpi('Not yet listed', cnt(r => !r.l), '#,##0');
      s.blank(); s.section('Most common missing required items (PropertyFinder)');
      const miss = new Map<string, number>(); rows.forEach(r => r.a.propertyfinder.missingRequired.forEach(m => miss.set(m, (miss.get(m) ?? 0) + 1)));
      s.table(['Missing item', 'Units'], Array.from(miss).sort((a, b) => b[1] - a[1]).slice(0, 10), [undefined, '#,##0']);
      s.notes(['Readiness uses the single rules table in lib/portalReadiness.ts (floor, size, parking and amenities are recommended only).']);
    }
    records(wb, 'Unit Readiness', [{ h: 'Property', w: 28 }, { h: 'Unit No' }, { h: 'Master Code', w: 20 }, { h: 'Smart Code', w: 18 }, { h: 'Type' }, { h: 'Config' }, { h: 'Rent (QAR)', fmt: QAR }, { h: 'PF Score', fmt: '0%' }, { h: 'PF' }, { h: 'QL Score', fmt: '0%' }, { h: 'QL' }, { h: 'Info Complete' }, { h: 'Pictures' }, { h: 'Contact' }, { h: 'Listing Ref' }, { h: 'Listing Status' }, { h: 'Missing (PF required)', w: 50 }], rows.map(r => r.rec as (string | number)[]));
  }

  if (preset === 'governance') {
    const u = d.units;
    const dupSmart = new Map<string, number>(); u.forEach(x => x.smart_code && dupSmart.set(x.smart_code, (dupSmart.get(x.smart_code) ?? 0) + 1));
    const ex: (string | number)[][] = [];
    const add = (x: Row, issue: string, detail = '') => ex.push([x.property, x.unit_no, x.master_code ?? '', x.smart_code ?? '', x.status, issue, detail]);
    u.forEach(x => {
      if (!x.master_code) add(x, 'Master Code missing'); else if (String(x.master_code).length !== 16) add(x, 'Master Code not 16 characters', `length ${String(x.master_code).length}`);
      if (!x.smart_code) add(x, 'Smart Code missing'); else {
        if (String(x.smart_code).length !== 14) add(x, 'Smart Code not 14 characters', `length ${String(x.smart_code).length}`);
        if ((dupSmart.get(x.smart_code) ?? 0) > 1) add(x, 'Smart Code duplicated', `${dupSmart.get(x.smart_code)} units`);
      }
      if (!x.zone_code && !x.zone) add(x, 'No zone');
      if (!num(x.rent)) add(x, 'No rent');
      if (!x.media_url) add(x, 'No picture / media link');
    });
    rowCount = ex.length;
    const s = new Sheet1(wb, title, scope, generatedBy, ex.length);
    const last = ex.length + 1; const R = (c: string) => `'Exceptions'!${c}2:${c}${last}`;
    const issues = new Map<string, number>(); ex.forEach(e => issues.set(String(e[5]), (issues.get(String(e[5])) ?? 0) + 1));
    const bad = new Set(ex.filter(e => /Master|Smart/.test(String(e[5]))).map(e => `${e[0]}|${e[1]}`));
    s.section('Code integrity');
    s.kpi('Units in scope', u.length, '#,##0');
    s.kpi('Units with a code issue', bad.size, '#,##0');
    s.kpi('Code integrity %', pct(u.length - bad.size, u.length), '0.0%', 'Share of units with a present, correctly sized Master Code (16) and unique Smart Code (14).');
    s.kpi('Total exceptions logged', { formula: `COUNTA(${R('F')})`, result: ex.length }, '#,##0');
    s.blank(); s.section('Exceptions by type');
    s.table(['Issue', 'Count'], Array.from(issues).sort((a, b) => b[1] - a[1]), [undefined, '#,##0']);
    s.notes(['A Master Code is shared by units of the same building; a Smart Code must be unique per unit.', 'This report is read-only; nothing is corrected automatically.']);
    records(wb, 'Exceptions', [{ h: 'Property', w: 28 }, { h: 'Unit No' }, { h: 'Master Code', w: 20 }, { h: 'Smart Code', w: 18 }, { h: 'Status' }, { h: 'Issue', w: 32 }, { h: 'Detail' }], ex);
  }

  const buf = await wb.xlsx.writeBuffer();
  const stamp = new Date().toISOString().slice(0, 10);
  return { buffer: Buffer.from(buf as ArrayBuffer), filename: `REIMS-${preset}-${stamp}.xlsx`, rows: rowCount };
}
