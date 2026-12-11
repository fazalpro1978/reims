import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requirePermission } from '@/lib/permissionsServer';
import { requireAuth } from '@/lib/serverAuth';
import { buildExecutiveWorkbook, PRESETS, PresetId, Period } from '@/lib/executiveReport';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

// POST /api/reports/executive — multi-sheet executive XLSX (administrator / superuser only)
export async function POST(req: NextRequest) {
  const auth = await requirePermission(req, 'reports.executive');
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({})) as { preset?: string; period?: string; vacantOnly?: boolean; activePipelineOnly?: boolean };
  if (!PRESETS.some(p => p.id === body.preset)) return NextResponse.json({ error: 'Unknown report preset' }, { status: 400 });
  const period: Period = ['all', 'mtd', 'qtd', 'ytd'].includes(body.period ?? '') ? body.period as Period : 'all';

  try {
    const { buffer, filename, rows } = await buildExecutiveWorkbook(
      admin, body.preset as PresetId,
      { period, vacantOnly: !!body.vacantOnly, activePipelineOnly: !!body.activePipelineOnly },
      auth.auth.fullName || auth.auth.email || 'REIMS',
    );
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'X-Row-Count': String(rows),
      },
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Report failed' }, { status: 500 });
  }
}
