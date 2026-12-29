import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAuth } from '../../../../lib/serverAuth';
import { appUrl as getAppUrl } from '@/lib/appUrl';

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

const INGEST_URL = process.env.INGEST_SERVICE_URL ?? 'https://axiom.propertyscape.io';
const INGEST_KEY = process.env.INGEST_API_KEY ?? '';

type VettedRecord = { id: string; payload: Record<string, unknown> };

// Exhaustive set of columns that exist in public.units (keep in sync with DB migrations).
// Fields extracted by dInges but not in this set (e.g. area_sqft, notes, bedrooms) are
// stripped before insert/update to prevent Supabase schema-cache errors.
const UNITS_COLUMNS = new Set([
  'realtor_name', 'realtor_moci',
  'property', 'unit_no', 'zone_code', 'zone', 'type', 'config',
  'bathrooms', 'parking', 'kitchen',
  'furnishing', 'listing_type', 'status',
  'rent', 'service_charges', 'deposit_amount', 'agency_fee',
  'moci_contract_number', 'moci_contract_status',
  'legal_duration', 'contract_start_date', 'contract_end_date',
  'location_map_url', 'media_url', 'asset_history_links',
  'listed_date', 'unit_code', 'amenities', 'view', 'view_types', 'design_type',
  // Physical attributes (migration 20260728_unit_floor_size)
  'floor', 'size_sqm',
  // Month-free incentive + pro-rata (migration 20260922_month_free_pro_rata)
  'month_free_applicable', 'month_free_days', 'pro_rata_applicable',
  // Utility charges (migration 20260913_units_new_fields)
  'kahramaa_applicable', 'kahramaa_amount',
  'water_electricity', 'water_electricity_limit_applicable', 'water_electricity_limit_amount',
  'qatar_cool_applicable', 'qatar_cool_amount',
  'marafeq_applicable', 'marafeq_amount',
  // Booking terms (migration 20260913_units_new_fields)
  'booking_validity', 'booking_validity_period', 'booking_fee',
  'smart_code', 'master_code',
  'updated_at',
]);

// Valid REIMS view_types — view values that match these are also appended to view_types[]
const REIMS_VIEW_TYPES = new Set([
  'Beach View', 'Canal View', 'City View', 'Clubhouse View', 'Community View',
  'Countryside View', 'Courtyard View', 'Desert View', 'Downtown View',
  'Garden View', 'Golf Course View', 'Greenery View', 'Lake View', 'Lagoon View',
  'Landmark View', 'Main Road View', 'Marina View', 'Mountain View', 'Nature View',
  'Neighbourhood View', 'Ocean View', 'Open View', 'Panoramic View', 'Park View',
  'Partial View', 'Playground View', 'Pool View', 'River View', 'Sea View',
  'Skyline View', 'Sports View', 'Street View', 'Sunrise View', 'Sunset View',
  'Swimming Pool View', 'Unobstructed View', 'Waterfront View',
  'Porto Arabia View',
]);

// Trading name → REIMS-registered legal name (case-insensitive key lookup)
// CAP Properties is the trading name on their spreadsheet; registered as Capital One Real Estate
const REALTOR_NAME_MAP: Record<string, string> = {
  'cap properties': 'Capital One Real Estate',
};

// Map dInges canonical values → REIMS DB enum values
const FURNISHING_MAP: Record<string, string> = {
  'Furnished':      'Fully Furnished',  // dInges normalises to 'Furnished'; DB enum is 'Fully Furnished'
  'Semi-Furnished': 'Semi-Furnished',
  'Unfurnished':    'Unfurnished',
};

const STATUS_MAP: Record<string, string> = {
  'Available':       'Available',
  'Not Available':   'Leased',          // closest REIMS enum value
  'Reserved':        'Reserved',
  'Under Preparation': 'Under_Maintenance',
};

// DB kitchen_type enum: 'Open' | 'Closed' | 'Yes' | 'Pantry' — null = Not Included
// dInges may send any casing — normalise by lowercase lookup; 'no'/'' → null (Not Included)
const KITCHEN_MAP: Record<string, string | null> = {
  'open':   'Open',
  'closed': 'Closed',
  'yes':    'Yes',
  'pantry': 'Pantry',
  'no':     null,
  '':       null,
};

// Numeric columns: any non-numeric spreadsheet value is coerced to 0.
const NUMERIC_COLUMNS = [
  'zone_code', 'bathrooms', 'rent', 'service_charges', 'deposit_amount',
  'agency_fee', 'kahramaa_amount', 'qatar_cool_amount', 'marafeq_amount',
  'size_sqm', 'floor', 'month_free_days',
  'water_electricity_limit_amount', 'booking_fee',
];

// NOT NULL columns that have a DB DEFAULT of 0 or a safe fallback.
// When absent from the payload, Supabase bulk-insert pads missing columns
// with null rather than letting PostgreSQL apply the column default —
// we must supply the value explicitly to avoid NOT NULL constraint violations.
const NUMERIC_DEFAULTS: Record<string, number> = {
  rent: 0, service_charges: 0, deposit_amount: 0, agency_fee: 0,
  bathrooms: 0, zone_code: 0,
  kahramaa_amount: 2000, qatar_cool_amount: 3000, marafeq_amount: 3000,
};

function coerceNumeric(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function normaliseEnums(row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };

  // AXIOM carries month_free_days as a count of free MONTHS (e.g. 1, 1.5, 2); REIMS stores DAYS (integer, credit = rent / 30 x days).
  // Counts up to 12 are converted; larger values are assumed to already be days.
  if ('month_free_days' in out) {
    const n = Number(out.month_free_days);
    if (Number.isFinite(n) && n > 0 && n <= 12) out.month_free_days = Math.round(n * 30);
  }

  // water_electricity is Included / Excluded. Normalise what the source gave; an unrecognised or empty value is dropped here
  // (new units get the default at insert time, existing units keep what they already have).
  if ('water_electricity' in out) {
    const v = String(out.water_electricity ?? '').trim().toLowerCase();
    if (['included', 'include', 'yes', 'true', 'y'].includes(v)) out.water_electricity = 'Included';
    else if (['excluded', 'exclude', 'no', 'false', 'n'].includes(v)) out.water_electricity = 'Excluded';
    else delete out.water_electricity;
  }

  // Coerce present numeric values (guards against freeform text)
  for (const col of NUMERIC_COLUMNS) {
    if (col in out) out[col] = coerceNumeric(out[col]);
  }
  if ('month_free_days' in out) out.month_free_days = Math.round(Number(out.month_free_days));
  // Fill in defaults for absent NOT NULL numeric columns so bulk insert
  // never sends null and lets the DB default apply
  for (const col of Object.keys(NUMERIC_DEFAULTS)) {
    if (!(col in out)) out[col] = NUMERIC_DEFAULTS[col];
  }

  if (typeof out.furnishing === 'string') {
    out.furnishing = FURNISHING_MAP[out.furnishing] ?? out.furnishing;
  }
  if (typeof out.status === 'string') {
    // Handle 'Awaiting Activation on dd/mm/yy' and any other freeform values
    out.status = STATUS_MAP[out.status] ?? (
      String(out.status).startsWith('Awaiting') ? 'Reserved' : 'Available'
    );
  }
  if (typeof out.kitchen === 'string') {
    const lower = out.kitchen.toLowerCase();
    out.kitchen = lower in KITCHEN_MAP ? KITCHEN_MAP[lower] : out.kitchen;
  }
  // Convert string booleans to proper booleans for all boolean DB columns
  const BOOLEAN_COLUMNS = [
    'parking', 'month_free_applicable', 'pro_rata_applicable',
    'kahramaa_applicable', 'water_electricity_limit_applicable',
    'qatar_cool_applicable', 'marafeq_applicable', 'booking_validity_period',
  ];
  for (const col of BOOLEAN_COLUMNS) {
    if (col in out && typeof out[col] !== 'boolean') {
      out[col] = ['yes', 'true', '1', 'y'].includes(String(out[col] ?? '').toLowerCase());
    }
  }
  // NOT NULL array columns — default to empty array when absent or null
  if (!Array.isArray(out.view_types)) out.view_types = [];
  if (!Array.isArray(out.amenities))  out.amenities  = [];
  // NOT NULL string columns — default to '' when absent or null so bulk insert
  // never sends null (zone lookup can return empty string when location is unrecognised)
  if (out.zone === null || out.zone === undefined) out.zone = '';
  return out;
}

function toUnitRow(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (UNITS_COLUMNS.has(k)) out[k] = v;
  }
  return normaliseEnums(out);
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, ['superuser', 'administrator']);
  if (!auth.ok) return auth.response;

  try {
    const { records } = (await req.json()) as { records: VettedRecord[] };
    if (!Array.isArray(records) || records.length === 0) {
      return NextResponse.json({ error: 'records[] required' }, { status: 400 });
    }

    // ── 0. Build realtor name → moci_id lookup map ──────────────────────────
    // Spreadsheets often omit the Realtor MoCI ID column. If a row has
    // realtor_name but no realtor_moci, we fill it in from the realtors table.
    const { data: realtorRows } = await admin
      .from('realtors')
      .select('name, moci_id');
    const realtorMociMap = new Map<string, string>(
      (realtorRows ?? [])
        .filter((r: { name: string; moci_id: string | null }) => r.name && r.moci_id)
        .map((r: { name: string; moci_id: string }) => [r.name.toLowerCase().trim(), r.moci_id]),
    );

    // ── 0b. Build zone_code → map_url lookup ────────────────────────────────
    // Used to auto-populate location_map_url when the payload omits it.
    const { data: zoneRows } = await admin
      .from('cr_zone_codes')
      .select('zone_code, map_url')
      .not('map_url', 'is', null);
    const zoneMapUrlMap = new Map<number, string>(
      (zoneRows ?? [])
        .filter((z: { zone_code: number; map_url: string | null }) => z.map_url)
        .map((z: { zone_code: number; map_url: string }) => [z.zone_code, z.map_url]),
    );

    // ── 1. Upsert into public.units ─────────────────────────────────────────
    // Strip payload fields that don't exist in the units table before writing
    const rows = records.map((r) => {
      const payload = { ...r.payload };

      // Legacy field migration: maid_room and wifi were deprecated standalone
      // boolean fields; they are now consolidated under amenities[].
      // Handle any in-flight vetted_records that still carry the old shape.
      const curAmenities: string[] = Array.isArray(payload.amenities) ? payload.amenities as string[] : [];
      if (payload.maid_room === true || payload.maid_room === 'true') {
        if (!curAmenities.includes('Maids Room')) curAmenities.push('Maids Room');
      }
      if (payload.wifi === true || payload.wifi === 'true') {
        if (!curAmenities.includes('WiFi')) curAmenities.push('WiFi');
      }
      if (curAmenities.length > 0) payload.amenities = curAmenities;
      delete payload.maid_room;
      delete payload.wifi;

      // Normalise trading names → REIMS-registered legal names
      if (typeof payload.realtor_name === 'string') {
        const canonical = REALTOR_NAME_MAP[payload.realtor_name.toLowerCase().trim()];
        if (canonical) payload.realtor_name = canonical;
      }
      // Auto-fill realtor_moci from realtors table when the column is absent
      if (!payload.realtor_moci && payload.realtor_name) {
        const key = String(payload.realtor_name).toLowerCase().trim();
        const moci = realtorMociMap.get(key);
        if (moci) payload.realtor_moci = moci;
      }

      // Auto-populate location_map_url from zone registry when absent
      if (!payload.location_map_url && payload.zone_code) {
        const mapUrl = zoneMapUrlMap.get(Number(payload.zone_code));
        if (mapUrl) payload.location_map_url = mapUrl;
      }

      return payload;
    });
    const unitCodes = rows
      .map((r) => r.unit_code)
      .filter((c): c is string => typeof c === 'string' && c.trim() !== '');

    const { data: existing } = await admin
      .from('units')
      .select('id, unit_code, property, unit_no, view_types')
      .in('unit_code', unitCodes);

    const existingMap = new Map(
      (existing ?? []).map((r: { id: string; unit_code: string; property: string; unit_no: string; view_types: string[] | null }) => [r.unit_code, r]),
    );

    // Natural-key fallback: for rows that won't match by unit_code, query by property
    // so the worker can find existing units matched by property + unit_no.
    // This is independent of the AXIOM 3-tier dedup — it only prevents false inserts
    // when a vetted record lacks unit_code (e.g. natural_key-matched backfill records).
    const nk = (p: unknown, u: unknown) =>
      `${String(p ?? '').toLowerCase().trim()}||${String(u ?? '').toLowerCase().trim()}`;

    const propertiesInBatch = Array.from(new Set(
      rows.filter(r => !r.__patch_only && !r.unit_code).map(r => r.property).filter(Boolean) as string[]
    ));

    const naturalKeyMap = new Map<string, { id: string; unit_code: string; property: string; unit_no: string; view_types: string[] | null }>();
    if (propertiesInBatch.length > 0) {
      const { data: byNk } = await admin
        .from('units')
        .select('id, unit_code, property, unit_no, view_types')
        .in('property', propertiesInBatch);
      (byNk ?? []).forEach((r: { id: string; unit_code: string; property: string; unit_no: string; view_types: string[] | null }) => {
        naturalKeyMap.set(nk(r.property, r.unit_no), r);
      });
    }

    const toInsert: Record<string, unknown>[] = [];
    const toUpdate: { id: string; data: Record<string, unknown> }[] = [];
    const toReplace: { id: string; data: Record<string, unknown> }[] = [];
    const toPatch: { property: string; unit_no: string; smart_code: string | null; master_code: string | null }[] = [];

    for (const row of rows) {
      // Backfill path: only write smart_code + master_code onto an existing unit
      if (row.__patch_only === true) {
        toPatch.push({
          property:    String(row.property   ?? ''),
          unit_no:     String(row.unit_no    ?? ''),
          smart_code:  row.smart_code  != null ? String(row.smart_code)  : null,
          master_code: row.master_code != null ? String(row.master_code) : null,
        });
        continue;
      }

      const { __force_delete, ...rawData } = row;
      const data = toUnitRow(rawData);
      const code = data.unit_code as string;
      const existingRow = existingMap.get(code)
        ?? naturalKeyMap.get(nk(rawData.property, rawData.unit_no));

      // If view is a valid REIMS view_type, merge it into view_types[]
      const viewVal = typeof rawData.view === 'string' ? rawData.view.trim() : '';
      if (viewVal && REIMS_VIEW_TYPES.has(viewVal)) {
        const existing_vt: string[] = existingRow?.view_types ?? [];
        data.view_types = existing_vt.includes(viewVal) ? existing_vt : [...existing_vt, viewVal];
      }

      const existingId = existingRow?.id ?? null;
      if (existingId && __force_delete) {
        toReplace.push({ id: existingId, data });
      } else if (existingId) {
        toUpdate.push({ id: existingId, data: { ...data, updated_at: new Date().toISOString() } });
      } else {
        toInsert.push(data);
      }
    }

    // Smart-code dedup pass: ST_NEW records that were already imported in a prior
    // run exist in REIMS with the same smart_code. Look them up and move them
    // from toInsert → toUpdate so the bulk insert never hits the unique constraint.
    const scCandidates = toInsert
      .map(r => r.smart_code)
      .filter((c): c is string => typeof c === 'string' && c.trim() !== '');

    if (scCandidates.length > 0) {
      const { data: bySmartCode } = await admin
        .from('units')
        .select('id, smart_code, view_types')
        .in('smart_code', scCandidates);

      const scMap = new Map(
        (bySmartCode ?? []).map((r: { id: string; smart_code: string; view_types: string[] | null }) => [r.smart_code, r]),
      );

      const stillNew: Record<string, unknown>[] = [];
      for (const row of toInsert) {
        const found = scMap.get(row.smart_code as string);
        if (found) {
          toUpdate.push({ id: found.id, data: { ...row, updated_at: new Date().toISOString() } });
        } else {
          stillNew.push(row);
        }
      }
      toInsert.length = 0;
      toInsert.push(...stillNew);
    }

    // water_electricity is NOT NULL. A bulk insert sends the union of every row's keys, so one row that has the value makes
    // every row without it arrive as NULL and the whole batch is rejected. New units without a value get 'Excluded' (the
    // same default the unit editor shows) and are listed in the result so someone can confirm the real value.
    const waterDefaulted: string[] = [];
    for (const r of [...toInsert, ...toReplace.map(x => x.data)]) {
      if (!r.water_electricity) {
        r.water_electricity = 'Excluded';
        waterDefaulted.push(String(r.unit_code ?? `${r.property ?? '?'} / ${r.unit_no ?? '?'}`));
      }
    }

    let inserted = 0;
    let updated = 0;
    const errors: string[] = [];

    // Delete & re-insert fresh for rows explicitly flagged __force_delete
    for (const { id, data } of toReplace) {
      const { error: delErr } = await admin.from('units').delete().eq('id', id);
      if (delErr) { errors.push(`Delete ${data.unit_code}: ${delErr.message}`); continue; }
      const { error: insErr } = await admin.from('units').insert(toUnitRow(data));
      if (insErr) errors.push(`Re-insert ${data.unit_code}: ${insErr.message}`);
      else inserted++;
    }

    if (toInsert.length > 0) {
      const { error } = await admin.from('units').insert(toInsert);
      if (error) errors.push(`Bulk insert: ${error.message}`);
      else inserted += toInsert.length;
    }

    for (const { id, data } of toUpdate) {
      const { error } = await admin.from('units').update(data).eq('id', id);
      if (error) errors.push(`Update ${data.unit_code}: ${error.message}`);
      else updated++;
    }

    // ── 1b. Backfill patches — smart_code + master_code only ───────────────────
    if (toPatch.length > 0) {
      for (const patch of toPatch) {
        if (!patch.property || !patch.unit_no) continue;
        const { data: found } = await admin
          .from('units')
          .select('id')
          .ilike('property', patch.property)
          .ilike('unit_no',  patch.unit_no)
          .limit(1)
          .single();
        if (!found?.id) {
          errors.push(`Backfill patch: unit not found for ${patch.property} / ${patch.unit_no}`);
          continue;
        }
        const { error: patchErr } = await admin
          .from('units')
          .update({ smart_code: patch.smart_code, master_code: patch.master_code, updated_at: new Date().toISOString() })
          .eq('id', found.id);
        if (patchErr) errors.push(`Backfill patch ${patch.unit_no}: ${patchErr.message}`);
        else updated++;
      }
    }

    // ── 1c. Write contact_details + operator_remarks → unit_operational ───────
    const operationalRows = rows.filter(
      (r) =>
        (typeof r.contact_details === 'string' && (r.contact_details as string).trim()) ||
        (typeof r.operator_remarks === 'string' && (r.operator_remarks as string).trim()) ||
        (typeof r.maintenance_notes === 'string' && (r.maintenance_notes as string).trim()) ||
        r.agency_fee_applicable !== undefined && r.agency_fee_applicable !== null,
    );
    if (operationalRows.length > 0) {
      const opCodes = operationalRows
        .map((r) => r.unit_code)
        .filter((c): c is string => typeof c === 'string' && c.trim() !== '');

      const { data: unitIdRows } = await admin
        .from('units')
        .select('id, unit_code, property, unit_no')
        .in('unit_code', opCodes.length > 0 ? opCodes : ['__none__']);

      const unitIdByCode = new Map(
        (unitIdRows ?? []).map((r: { id: string; unit_code: string }) => [r.unit_code, r.id]),
      );

      // For rows without a unit_code, look up by property + unit_no
      const naturalKeyRows = operationalRows.filter(
        (r) => !r.unit_code || String(r.unit_code).trim() === '',
      );
      let unitIdByNatural = new Map<string, string>();
      if (naturalKeyRows.length > 0) {
        const props = Array.from(new Set(naturalKeyRows.map((r) => r.property as string).filter(Boolean)));
        const { data: naturalUnits } = await admin
          .from('units')
          .select('id, property, unit_no')
          .in('property', props);
        unitIdByNatural = new Map(
          (naturalUnits ?? []).map((r: { id: string; property: string; unit_no: string }) => [
            `${r.property}||${r.unit_no}`, r.id,
          ]),
        );
      }

      for (const row of operationalRows) {
        const code = typeof row.unit_code === 'string' ? row.unit_code.trim() : '';
        const unitId = code
          ? unitIdByCode.get(code)
          : unitIdByNatural.get(`${row.property}||${row.unit_no}`);
        if (!unitId) continue;

        const upsertPayload: Record<string, unknown> = { unit_id: unitId };

        // contact_details: "Name Phone" — trailing numeric/+ token is phone, rest is name
        if (typeof row.contact_details === 'string' && row.contact_details.trim()) {
          const raw = String(row.contact_details).trim();
          const parts = raw.split(/\s+/);
          const lastPart = parts[parts.length - 1] ?? '';
          const isPhone = /^[+\d][\d\s\-.()]{5,}$/.test(lastPart);
          upsertPayload.focal_point_phone = isPhone ? lastPart : null;
          upsertPayload.focal_point_name  = isPhone ? parts.slice(0, -1).join(' ').trim() : raw;
        }

        // operator_remarks → unit_operational.operator_remarks
        if (typeof row.operator_remarks === 'string' && row.operator_remarks.trim()) {
          upsertPayload.operator_remarks = row.operator_remarks.trim();
        }

        // maintenance_notes → unit_operational.maintenance_notes (Current Notes)
        if (typeof row.maintenance_notes === 'string' && row.maintenance_notes.trim()) {
          upsertPayload.maintenance_notes = row.maintenance_notes.trim();
        }

        // agency commission → unit_commissions (applicable flag, amount, Paid By dropdown)
        if (row.agency_fee_applicable !== undefined && row.agency_fee_applicable !== null) {
          const applicable = row.agency_fee_applicable === true || String(row.agency_fee_applicable).toLowerCase() === 'true';
          const amount = Number(row.agency_fee_amount);
          const PAID_BY = ['Developer', 'Real Estate Company', 'Agent', 'Client', 'Other'];
          const paidBy = PAID_BY.find(p => p.toLowerCase() === String(row.agency_fee_paid_by ?? '').trim().toLowerCase());
          const { error: comErr } = await admin.from('unit_commissions').upsert({
            unit_id: unitId,
            agency_fee_applicable: applicable,
            agency_fee_amount: applicable && Number.isFinite(amount) && amount >= 0 && row.agency_fee_amount !== '' && row.agency_fee_amount != null ? amount : null,
            paid_by: applicable ? (paidBy ?? null) : null,
          }, { onConflict: 'unit_id' });
          if (comErr) errors.push(`unit_commissions upsert ${unitId}: ${comErr.message}`);
        }

        if (Object.keys(upsertPayload).length > 1) {
          const { error: opErr } = await admin
            .from('unit_operational')
            .upsert(upsertPayload, { onConflict: 'unit_id' });
          if (opErr) errors.push(`unit_operational upsert ${upsertPayload.unit_id}: ${opErr.message}`);
        }
      }
    }

    // ── 2. Acknowledge back to dInges ───────────────────────────────────────
    // Only acknowledge when ALL DB writes succeeded (no errors). If any record
    // failed, keep the entire batch in the queue so the user can retry after
    // the underlying issue is resolved — prevents silent data loss.
    let acknowledged = 0;
    if (inserted + updated === 0) {
      errors.push('No records were written to the database — acknowledgement skipped. Fix the errors above and retry from REIMS.');
    } else if (errors.length > 0) {
      errors.push(`Acknowledgement skipped — ${errors.length} error(s) above must be resolved before retrying. Records remain in the queue.`);
    } else {
      const ids = records.map((r) => r.id);
      try {
        const ackRes = await fetch(`${INGEST_URL}/api/export/acknowledge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': INGEST_KEY },
          body: JSON.stringify({ ids }),
        });
        if (ackRes.ok) {
          acknowledged = ids.length;
        } else {
          const body = await ackRes.text().catch(() => '');
          errors.push(`Acknowledgement to dInges failed (HTTP ${ackRes.status}): ${body.slice(0, 300) || 'no response body'}`);
        }
      } catch (err) {
        errors.push(`Acknowledgement to dInges failed (network error): ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // ── 3. Auto-generate neighbourhood guides for zones without one ─────────
    // Fire-and-forget: check which zone_codes in this batch have no zone-level guide,
    // then call the generate API for each missing zone. Non-blocking.
    if (errors.length === 0 && (inserted + updated) > 0) {
      const zoneMap = new Map<number, string>();
      for (const rec of records) {
        const zc = Number(rec.payload?.zone_code ?? 0);
        if (zc && !zoneMap.has(zc)) {
          zoneMap.set(zc, String(rec.payload?.zone ?? ''));
        }
      }
      if (zoneMap.size > 0) {
        Promise.resolve(
          admin
            .from('unit_neighborhood')
            .select('zone_code')
            .in('zone_code', Array.from(zoneMap.keys()))
            .eq('is_zone_level', true)
        ).then(({ data: existing }) => {
          const covered = new Set((existing ?? []).map((r: { zone_code: number }) => r.zone_code));
          const baseUrl = getAppUrl();
          for (const [zoneCode, zoneName] of Array.from(zoneMap.entries())) {
            if (!covered.has(zoneCode) && zoneName) {
              fetch(`${baseUrl}/api/neighbourhood-guide/generate`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''}` },
                body:    JSON.stringify({ zoneCode, zoneName }),
              }).catch(() => {});
            }
          }
        }).catch(() => {});
      }
    }

    const warnings: string[] = [];
    if (waterDefaulted.length) {
      warnings.push(`${waterDefaulted.length} new unit${waterDefaulted.length > 1 ? 's' : ''} had no Water & Electricity value and ${waterDefaulted.length > 1 ? 'were' : 'was'} set to Excluded — please confirm: ${waterDefaulted.slice(0, 12).join(', ')}${waterDefaulted.length > 12 ? ` +${waterDefaulted.length - 12} more` : ''}`);
    }
    return NextResponse.json({ inserted, updated, acknowledged, errors, warnings });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Apply failed' }, { status: 500 });
  }
}
