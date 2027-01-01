import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'crypto';
import { requireAuth } from '@/lib/serverAuth';
import { buildTrainingPdf } from '@/lib/trainingPdf';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

/**
 * POST /api/training/download
 * Superusers may download at any time. Everyone else needs an approved request, which this call uses up
 * (one approval = one download). The PDF is generated for the caller and marked with their details.
 */
export async function POST(req: NextRequest) {
  const a = await requireAuth(req);
  if (!a.ok) return a.response;

  let ref = `TR-${randomBytes(4).toString('hex').toUpperCase()}`;
  let claimedId: string | null = null;

  if (a.auth.role !== 'superuser') {
    // Claim the approval in one step so two clicks can never produce two copies
    const { data, error } = await admin.from('training_access_requests')
      .update({ status: 'used', used_at: new Date().toISOString() })
      .eq('user_id', a.auth.uid).eq('status', 'approved').select('id');
    if (error) return NextResponse.json({ error: 'Could not start the download. Please try again.' }, { status: 500 });
    if (!data || data.length === 0) return NextResponse.json({ error: 'Access needs superuser approval.' }, { status: 403 });
    claimedId = data[0].id as string;
    ref = `TR-${claimedId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  }

  try {
    const pdf = await buildTrainingPdf({ name: a.auth.fullName, email: a.auth.email, role: a.auth.role, ref });
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="REIMS-Training-Manual.pdf"',
        'Cache-Control': 'no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    // Give the approval back if the file could not be built
    if (claimedId) await admin.from('training_access_requests').update({ status: 'approved', used_at: null }).eq('id', claimedId);
    return NextResponse.json({ error: 'Could not prepare the file. Please try again.' }, { status: 500 });
  }
}
