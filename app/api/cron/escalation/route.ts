import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'crypto';
import { appUrl as getAppUrl } from '@/lib/appUrl';
import { TERMINAL, tierFor } from '@/lib/escalationRules';
import { bellNotify, sendMail, esc } from '@/lib/inquiryNotify';
import { logInquiryEvent, postThreadNote } from '@/lib/inquiryEvents';

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

// Management copy on Critical alerts (and the only recipients when an inquiry has no handler or consultant).
// Set ESCALATION_OVERSIGHT_EMAILS to a comma-separated list.
const oversight = () => (process.env.ESCALATION_OVERSIGHT_EMAILS ?? '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);

function daysSince(iso: string): number {
  return (Date.now() - new Date(iso).getTime()) / 86_400_000;
}

function formatBudget(min: number | null, max: number | null): string {
  if (!min && !max) return '—';
  const fmt = (n: number) => `QAR ${n.toLocaleString()}`;
  if (min && max) return `${fmt(min)} – ${fmt(max)}`;
  return fmt(min ?? max ?? 0);
}

function buildEmailHtml(inq: {
  ref_no: string;
  client_name: string | null;
  status: string;
  staff_name: string | null;
  assigned_agent: string | null;
  consultant_name: string | null;
  roleLine: string;
  budget_min: number | null;
  budget_max: number | null;
  property_type: string | null;
  config: string | null;
  days: number;
  tier: 'warn' | 'crit';
}): string {
  const isWarn = inq.tier === 'warn';
  const tierColor   = isWarn ? '#F59E0B' : '#EF4444';
  const tierBg      = isWarn ? '#78350F' : '#7F1D1D';
  const tierLabel   = isWarn ? '⚑ Warning' : '!! Critical';
  const tierMsg     = isWarn
    ? `This inquiry has been in <strong>${esc(inq.status)}</strong> status for <strong>${Math.floor(inq.days)} day${Math.floor(inq.days) !== 1 ? 's' : ''}</strong>, exceeding the <strong>warning threshold</strong>. Immediate follow-up is recommended to keep the deal on track.`
    : `This inquiry has been in <strong>${esc(inq.status)}</strong> status for <strong>${Math.floor(inq.days)} day${Math.floor(inq.days) !== 1 ? 's' : ''}</strong>, exceeding the <strong>critical threshold</strong>. This deal is at serious risk — escalation action required now.`;

  const appUrl = getAppUrl();
  const tileUrl = `${appUrl}/synergy?inquiry=${encodeURIComponent(inq.ref_no)}`;

  const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>REIMS Escalation Alert — ${esc(inq.ref_no)}</title>
</head>
<body style="margin:0;padding:0;background:#0A0A0A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#0A0A0A;padding:32px 16px;">
  <tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">

      <!-- Header -->
      <tr>
        <td style="background:#111111;border-radius:12px 12px 0 0;padding:24px 32px 20px;border-bottom:1px solid #1F1F1F;">
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td>
                <img src="${appUrl}/prive-logo.png" alt="Privé Group" width="48" height="48" style="display:block;border-radius:8px;margin-bottom:12px;" />
                <span style="font-size:11px;font-weight:700;letter-spacing:0.15em;color:#6B7280;text-transform:uppercase;">REIMS · Synergy Centre</span>
                <div style="font-size:20px;font-weight:700;color:#FFFFFF;margin-top:6px;">Inquiry Escalation Alert</div>
              </td>
              <td align="right" valign="top">
                <span style="display:inline-block;background:${tierBg};color:${tierColor};border:1px solid ${tierColor};border-radius:6px;padding:6px 14px;font-size:13px;font-weight:700;letter-spacing:0.04em;">${tierLabel}</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Tier message -->
      <tr>
        <td style="background:#111111;padding:24px 32px 20px;border-left:3px solid ${tierColor};">
          <p style="margin:0 0 10px;font-size:13px;font-weight:700;color:#FFFFFF;">${esc(inq.roleLine)}</p>
          <p style="margin:0;font-size:14px;line-height:1.6;color:#D1D5DB;">${tierMsg}</p>
        </td>
      </tr>

      <!-- Inquiry details card -->
      <tr>
        <td style="background:#161616;padding:24px 32px;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#1A1A1A;border:1px solid #2A2A2A;border-radius:10px;overflow:hidden;">
            <!-- Ref No header -->
            <tr>
              <td colspan="2" style="padding:16px 20px 14px;border-bottom:1px solid #2A2A2A;">
                <span style="font-size:11px;color:#6B7280;letter-spacing:0.1em;text-transform:uppercase;display:block;margin-bottom:4px;">Reference</span>
                <span style="font-size:22px;font-weight:700;color:#FFFFFF;font-family:'Courier New',monospace;">${esc(inq.ref_no)}</span>
              </td>
            </tr>
            <!-- Detail rows -->
            <tr>
              <td width="50%" style="padding:14px 20px;border-bottom:1px solid #2A2A2A;border-right:1px solid #2A2A2A;vertical-align:top;">
                <span style="font-size:11px;color:#6B7280;text-transform:uppercase;letter-spacing:0.08em;display:block;margin-bottom:4px;">Client</span>
                <span style="font-size:14px;font-weight:600;color:#FFFFFF;">${esc(inq.client_name || '—')}</span>
              </td>
              <td width="50%" style="padding:14px 20px;border-bottom:1px solid #2A2A2A;vertical-align:top;">
                <span style="font-size:11px;color:#6B7280;text-transform:uppercase;letter-spacing:0.08em;display:block;margin-bottom:4px;">Status</span>
                <span style="font-size:14px;font-weight:600;color:${tierColor};">${esc(capitalize(inq.status))}</span>
              </td>
            </tr>
            <tr>
              <td width="50%" style="padding:14px 20px;border-bottom:1px solid #2A2A2A;border-right:1px solid #2A2A2A;vertical-align:top;">
                <span style="font-size:11px;color:#6B7280;text-transform:uppercase;letter-spacing:0.08em;display:block;margin-bottom:4px;">Time in Stage</span>
                <span style="font-size:14px;font-weight:600;color:#FFFFFF;">${Math.floor(inq.days)} day${Math.floor(inq.days) !== 1 ? 's' : ''}</span>
              </td>
              <td width="50%" style="padding:14px 20px;border-bottom:1px solid #2A2A2A;vertical-align:top;">
                <span style="font-size:11px;color:#6B7280;text-transform:uppercase;letter-spacing:0.08em;display:block;margin-bottom:4px;">Budget</span>
                <span style="font-size:14px;font-weight:600;color:#FFFFFF;">${formatBudget(inq.budget_min, inq.budget_max)}</span>
              </td>
            </tr>
            <tr>
              <td width="50%" style="padding:14px 20px;border-bottom:1px solid #2A2A2A;border-right:1px solid #2A2A2A;vertical-align:top;">
                <span style="font-size:11px;color:#6B7280;text-transform:uppercase;letter-spacing:0.08em;display:block;margin-bottom:4px;">Handler</span>
                <span style="font-size:14px;font-weight:600;color:#FFFFFF;">${esc(inq.staff_name || '—')}</span>
              </td>
              <td width="50%" style="padding:14px 20px;border-bottom:1px solid #2A2A2A;vertical-align:top;">
                <span style="font-size:11px;color:#6B7280;text-transform:uppercase;letter-spacing:0.08em;display:block;margin-bottom:4px;">Consultant</span>
                <span style="font-size:14px;font-weight:600;color:#FFFFFF;">${esc(inq.consultant_name || '—')}</span>
              </td>
            </tr>
            <tr>
              <td colspan="2" style="padding:14px 20px;vertical-align:top;">
                <span style="font-size:11px;color:#6B7280;text-transform:uppercase;letter-spacing:0.08em;display:block;margin-bottom:4px;">Property</span>
                <span style="font-size:14px;font-weight:600;color:#FFFFFF;">${esc([inq.property_type, inq.config].filter(Boolean).join(' · ') || '—')}</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- CTA -->
      <tr>
        <td style="background:#161616;padding:0 32px 28px;">
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td align="center">
                <a href="${tileUrl}" style="display:inline-block;background:#FFFFFF;color:#000000;text-decoration:none;font-size:14px;font-weight:700;padding:13px 32px;border-radius:8px;letter-spacing:0.02em;">Open in Synergy Centre →</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Footer -->
      <tr>
        <td style="background:#0E0E0E;border-radius:0 0 12px 12px;padding:20px 32px;border-top:1px solid #1F1F1F;">
          <p style="margin:0;font-size:11px;color:#4B5563;text-align:center;line-height:1.8;">
            REIMS · Vanguard Real Estate Operations System<br/>
            Generated By: <span style="color:#6B7280;">GRID-X Bot</span> &nbsp;·&nbsp; Powered By: <a href="https://propertyscape.io" style="color:#6B7280;text-decoration:none;">PropertyScape.io</a>
          </p>
        </td>
      </tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;
}

const lc = (x?: string | null) => (x ?? '').trim().toLowerCase();
const timeOk = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export async function GET(req: NextRequest) {
  // Validate secret — required; set CRON_SECRET in Vercel env vars
  // and configure cron-job.org to send: Authorization: Bearer <secret>
  const authHeader = req.headers.get('authorization') ?? '';
  if (!process.env.CRON_SECRET || !timeOk(authHeader, `Bearer ${process.env.CRON_SECRET}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { data: inquiries, error } = await admin
      .from('inquiries')
      .select('id, ref_no, client_name, status, status_changed_at, created_at, staff_name, staff_email, created_by_email, created_by_name, assigned_agent, budget_min, budget_max, property_type, config, escalation_notified_tier')
      .not('status', 'in', `(${Array.from(TERMINAL).join(',')})`);

    if (error) {
      console.error('[cron/escalation] DB error:', error.message);
      return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }

    const results: { ref_no: string; action: string }[] = [];
    const bot = { name: 'GRID-X Bot', email: null as string | null };

    for (const inq of inquiries ?? []) {
      const days = daysSince(inq.status_changed_at ?? inq.created_at);
      const currentTier = tierFor(inq.status, days);
      if (!currentTier) continue;
      if (inq.escalation_notified_tier === 'crit') continue;
      if (inq.escalation_notified_tier === 'warn' && currentTier === 'warn') continue;

      // Atomic claim: only one concurrent run gets the row back.
      const baseQuery = admin.from('inquiries').update({ escalation_notified_tier: currentTier }).eq('id', inq.id).select('id');
      const { data: claimed, error: claimErr } = await (
        currentTier === 'warn'
          ? baseQuery.is('escalation_notified_tier', null)
          : baseQuery.or('escalation_notified_tier.is.null,escalation_notified_tier.eq.warn')
      );
      if (claimErr) { results.push({ ref_no: inq.ref_no, action: 'claim_failed' }); continue; }
      if (!claimed || claimed.length === 0) continue;

      // Who to tell: the handler and the consultant (one alert each; one alert if it is the same person)
      let consultant: { full_name: string | null; email: string | null } | null = null;
      if (inq.assigned_agent) {
        const { data } = await admin.from('cr_agents').select('full_name, email').eq('agent_code', inq.assigned_agent).maybeSingle();
        consultant = (data as typeof consultant) ?? null;
      }
      const handlerEmail = lc(inq.staff_email), consultantEmail = lc(consultant?.email);
      const people = new Map<string, string[]>(); // email -> roles
      if (handlerEmail) people.set(handlerEmail, ['handler']);
      if (consultantEmail) people.set(consultantEmail, [...(people.get(consultantEmail) ?? []), 'consultant']);
      const assigned = people.size > 0;
      const copies = (!assigned || currentTier === 'crit') ? oversight().filter(e => !people.has(e)) : [];
      copies.forEach(e => people.set(e, ['oversight']));

      const subject = currentTier === 'crit'
        ? `🔴 Critical: ${inq.ref_no} — ${inq.status} for ${Math.floor(days)} days`
        : `⚑ Warning: ${inq.ref_no} — ${inq.status} for ${Math.floor(days)} days`;
      const notifBody = `${inq.ref_no} — ${inq.status} for ${Math.floor(days)} day${Math.floor(days) !== 1 ? 's' : ''}`;

      let sent = 0; const failed: string[] = []; const told: string[] = [];
      for (const [email, roles] of people) {
        const roleLine = roles.includes('oversight')
          ? 'Management copy: this inquiry needs attention.'
          : `You are the ${roles.join(' and ')} on this inquiry.`;
        const html = buildEmailHtml({
          ref_no: inq.ref_no, client_name: inq.client_name, status: inq.status, staff_name: inq.staff_name,
          assigned_agent: inq.assigned_agent, consultant_name: consultant?.full_name ?? inq.assigned_agent ?? null, roleLine,
          budget_min: inq.budget_min, budget_max: inq.budget_max, property_type: inq.property_type, config: inq.config,
          days, tier: currentTier,
        });
        const mail = await sendMail(email, subject, html);
        let bell = true;
        if (!roles.includes('oversight')) {
          bell = await bellNotify(admin, { email, type: 'follow_up', title: currentTier === 'crit' ? 'Critical: inquiry needs action' : 'Warning: inquiry needs follow-up', body: notifBody, inquiry_id: inq.id });
        }
        if (mail.ok || bell) { sent++; told.push(roles.join('+')); } else failed.push(roles.join('+'));
      }

      // Undelivered alerts go to the inquiry creator, once per tier per day (the ledger remembers)
      const undelivered = sent === 0 || failed.length > 0;
      if (undelivered) {
        const since = new Date(Date.now() - 86_400_000).toISOString();
        const { data: prior } = await admin.from('cr_inquiry_events').select('id, details').eq('inquiry_id', inq.id).eq('event_type', 'escalation').gte('created_at', since).limit(20);
        const already = (prior ?? []).some(r => (r.details as Record<string, unknown>)?.undelivered === currentTier);
        const creator = lc(inq.created_by_email);
        if (!already && creator) {
          const what = sent === 0
            ? (people.size === 0 ? 'no handler or consultant with an email is set' : 'the alerts could not be delivered')
            : `some alerts were not delivered (${failed.join(', ')})`;
          const title = 'Escalation alert was not delivered';
          const body = `${inq.ref_no}: ${what}. Please follow up directly.`;
          await bellNotify(admin, { email: creator, type: 'follow_up', title, body, inquiry_id: inq.id });
          await sendMail(creator, `${title} — ${inq.ref_no}`,
            `<p style="font-family:Arial,sans-serif;font-size:14px;color:#222;">The ${currentTier === 'crit' ? 'critical' : 'warning'} escalation alert for inquiry <b>${esc(inq.ref_no)}</b> (${esc(inq.status)}, ${Math.floor(days)} day${Math.floor(days) !== 1 ? 's' : ''}) was not fully delivered: ${esc(what)}.</p>`
            + `<p style="font-family:Arial,sans-serif;font-size:14px;color:#222;">You created this inquiry, so please follow up with the handler or consultant directly. <a href="${getAppUrl()}/synergy?inquiry=${encodeURIComponent(inq.ref_no)}">Open in Synergy Centre</a></p>`);
          await logInquiryEvent(admin, inq.id, 'escalation', bot, { text: `${currentTier === 'crit' ? 'Critical' : 'Warning'} alert not fully delivered (${what}); creator notified`, undelivered: currentTier });
        }
      }

      if (sent === 0) {
        // Nobody could be told: give the claim back so the next run tries again
        await admin.from('inquiries').update({ escalation_notified_tier: inq.escalation_notified_tier ?? null })
          .eq('id', inq.id).eq('escalation_notified_tier', currentTier);
        console.error(`[cron/escalation] nobody notified for ${inq.ref_no}`);
        results.push({ ref_no: inq.ref_no, action: people.size === 0 ? 'no_recipient' : 'send_failed' });
        continue;
      }

      // Ledger + thread line. Names and codes only: no emails, client names or tokens.
      const note = `${currentTier === 'crit' ? 'Critical' : 'Warning'}: ${Math.floor(days)} day${Math.floor(days) !== 1 ? 's' : ''} in ${inq.status}. Alerted ${told.join(', ')}${failed.length ? `; not delivered: ${failed.join(', ')}` : ''}.`;
      await logInquiryEvent(admin, inq.id, 'escalation', bot, { text: note, tier: currentTier, days: Math.floor(days) });
      await postThreadNote(admin, inq.id, { id: null, name: bot.name }, `Escalation — ${note} (Consultant ${inq.assigned_agent ?? 'none'}, Handler ${inq.staff_name ?? 'none'})`);

      results.push({ ref_no: inq.ref_no, action: `notified_${currentTier}` });
    }

    console.log(`[cron/escalation] Checked ${inquiries?.length ?? 0} inquiries, alerts: ${results.length}`);
    return NextResponse.json({ checked: inquiries?.length ?? 0, alerts: results });
  } catch (e: unknown) {
    console.error('[cron/escalation] Unexpected:', e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: 'Escalation run failed' }, { status: 500 });
  }
}
