import { NextRequest, NextResponse } from 'next/server';
import { sanitizeHelpdeskText } from '@/lib/helpdeskSanitize';
import { matchRunbook } from '@/lib/helpdeskRunbook';

export const dynamic = 'force-dynamic';

/** POST /api/helpdesk/match { errorText } — read-only: returns matching runbook entries. Stores nothing, sends nothing. */
export async function POST(req: NextRequest) {
  const { errorText } = await req.json().catch(() => ({})) as { errorText?: unknown };
  if (typeof errorText !== 'string') return NextResponse.json({ suggestions: [] });
  return NextResponse.json({ suggestions: matchRunbook(sanitizeHelpdeskText(errorText.slice(0, 8000))) });
}
