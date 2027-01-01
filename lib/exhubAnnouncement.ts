import { esc } from './inquiryNotify';

/** EX Hub (Experience Hub) introduction email. Same layout as the welcome email; images are attached inline (cid). */
export const EXHUB_SUBJECT = 'Introducing EX Hub (Experience Hub) — help and support inside REIMS';

export function exhubIntroHtml(name: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:#f0ece4;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f0ece4;">
  <tr><td align="center" style="padding:32px 16px;">
    <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">
      <tr><td style="background:#c9a84c;padding:28px 28px 24px;">
        <img src="cid:exhub-logo" alt="Privé Group Real Estate" style="height:52px;width:auto;display:block;margin-bottom:18px;" />
        <p style="margin:0 0 6px;font-size:11px;font-family:monospace;color:#fff4cc;letter-spacing:1px;text-transform:uppercase;">Vanguard REOS · Feature Introduction</p>
        <h1 style="margin:0;font-size:20px;font-weight:700;color:#fff;line-height:1.3;">Introducing EX Hub (Experience Hub)</h1>
      </td></tr>
      <tr><td style="padding:24px 28px 0;">
        <p style="margin:0 0 2px;font-size:11px;color:#999;text-transform:uppercase;letter-spacing:0.5px;">Hello</p>
        <p style="margin:0 0 10px;font-size:18px;font-weight:700;color:#111;">${esc(name)}</p>
        <p style="margin:0 0 8px;font-size:13px;color:#333;line-height:1.6;">We&rsquo;ve added a built-in Helpdesk to REIMS called <b>EX Hub (Experience Hub)</b>. It helps you find answers to common problems and report anything that isn&rsquo;t working, without leaving the page you&rsquo;re on.</p>
      </td></tr>
      <tr><td style="padding:22px 28px 0;"><p style="margin:0 0 8px;font-size:11px;color:#c9a84c;font-weight:700;text-transform:uppercase;letter-spacing:1px;">How to open it</p><p style="margin:0 0 8px;font-size:13px;color:#333;line-height:1.6;">Click the <b>question-mark icon</b> in the top bar, next to &ldquo;Vanguard REOS&rdquo;. You can also choose <b>Help &amp; Support</b> in the left-hand menu. Both open the same window.</p></td></tr>
      <tr><td style="padding:22px 28px 0;"><p style="margin:0 0 8px;font-size:11px;color:#c9a84c;font-weight:700;text-transform:uppercase;letter-spacing:1px;">1 · Find an answer — FAQ</p><p style="margin:0 0 8px;font-size:13px;color:#333;line-height:1.6;">Click <b>FAQ</b> at the top right of the EX Hub window. Type a word such as &ldquo;password&rdquo; or &ldquo;duplicate&rdquo;, or browse by section: Sign-in and account, Roles and access, Synergy and notifications, AXIOM import and queue, Inventory and codes, and Properties. Click a question to see what to do.</p><p style="margin:0 0 8px;font-size:13px;color:#333;line-height:1.6;">The AXIOM section includes the list of fields every unit needs to import into Inventory.</p></td></tr>
      <tr><td style="padding:22px 28px 0;"><p style="margin:0 0 8px;font-size:11px;color:#c9a84c;font-weight:700;text-transform:uppercase;letter-spacing:1px;">2 · Report a problem — Create Ticket</p><table width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:6px 0;vertical-align:top;width:26px;"><span style="display:inline-block;width:20px;height:20px;border-radius:10px;background:#c9a84c;color:#fff;font-size:11px;font-weight:700;text-align:center;line-height:20px;">1</span></td><td style="padding:6px 0;font-size:13px;color:#333;line-height:1.55;">Click <b>Report</b> (or just open EX Hub).</td></tr><tr><td style="padding:6px 0;vertical-align:top;width:26px;"><span style="display:inline-block;width:20px;height:20px;border-radius:10px;background:#c9a84c;color:#fff;font-size:11px;font-weight:700;text-align:center;line-height:20px;">2</span></td><td style="padding:6px 0;font-size:13px;color:#333;line-height:1.55;">Paste the error message or describe what you see. Passwords, tokens, email addresses and phone numbers are removed automatically before anything is sent, but please don&rsquo;t type them on purpose.</td></tr><tr><td style="padding:6px 0;vertical-align:top;width:26px;"><span style="display:inline-block;width:20px;height:20px;border-radius:10px;background:#c9a84c;color:#fff;font-size:11px;font-weight:700;text-align:center;line-height:20px;">3</span></td><td style="padding:6px 0;font-size:13px;color:#333;line-height:1.55;">Optional: add your email or phone. If you leave it blank, your sign-in email is used so we can reply.</td></tr><tr><td style="padding:6px 0;vertical-align:top;width:26px;"><span style="display:inline-block;width:20px;height:20px;border-radius:10px;background:#c9a84c;color:#fff;font-size:11px;font-weight:700;text-align:center;line-height:20px;">4</span></td><td style="padding:6px 0;font-size:13px;color:#333;line-height:1.55;">Optional: attach up to <b>3 screenshots</b> with <b>+ Attach screenshot</b>, by pasting an image (Ctrl+V), or by dropping one onto the box. Screenshots can&rsquo;t be cleaned automatically, so please crop out passwords, client details and anything private.</td></tr><tr><td style="padding:6px 0;vertical-align:top;width:26px;"><span style="display:inline-block;width:20px;height:20px;border-radius:10px;background:#c9a84c;color:#fff;font-size:11px;font-weight:700;text-align:center;line-height:20px;">5</span></td><td style="padding:6px 0;font-size:13px;color:#333;line-height:1.55;">Click <b>Create Ticket</b>. You&rsquo;ll get a ticket number such as <b>HD-2027-0002</b>. Administrators are emailed straight away, with your screenshots attached. Please quote the number when you follow up.</td></tr></table></td></tr>
      <tr><td style="padding:22px 28px 0;"><div style="background:#faf8f4;border-left:3px solid #c9a84c;border-radius:4px;padding:14px 16px;">
        <p style="margin:0 0 4px;font-size:12px;color:#444;font-weight:700;">Tip: Check known fixes</p>
        <p style="margin:0;font-size:12px;color:#666;line-height:1.6;">Before creating a ticket, click <b>Check known fixes</b>. It finds related answers in the FAQ and links you straight to them. Many problems are solved in a minute.</p>
      </div></td></tr>
      <tr><td style="padding:22px 28px 0;"><p style="margin:0 0 8px;font-size:11px;color:#c9a84c;font-weight:700;text-transform:uppercase;letter-spacing:1px;">Good to know</p><ul style="margin:0;padding-left:18px;font-size:12px;color:#666;line-height:1.7;"><li>EX Hub is available when you are signed in.</li><li>Reporting the same error twice within 10 minutes returns your existing ticket instead of creating a new one.</li><li>If a ticket needs an administrator to act, such as activating an account or changing your access, they will contact you.</li></ul></td></tr>
      <tr><td style="padding:28px 28px 0;text-align:center;">
        <a href="https://reims.propertyscape.io" style="display:inline-block;background:#c9a84c;color:#fff;font-size:13px;font-weight:700;text-decoration:none;padding:12px 32px;border-radius:8px;letter-spacing:0.3px;">Open REIMS →</a>
        <p style="margin:12px 0 0;font-size:11px;color:#aaa;">https://reims.propertyscape.io</p>
      </td></tr>
      <tr><td style="padding:22px 28px 0;">
        <p style="margin:0 0 2px;font-size:13px;color:#333;">Thank you,</p>
        <p style="margin:0;font-size:13px;font-weight:700;color:#111;">Propertyscape.io</p>
      </td></tr>
      <tr><td style="padding:24px 28px 28px;text-align:center;border-top:1px solid #f0f0f0;">
        <p style="margin:0 0 4px;font-size:11px;color:#bbb;">REIMS &middot; Vanguard Real Estate Operations System</p>
        <p style="margin:0 0 10px;font-size:10px;color:#ccc;font-style:italic;">Generated By: GRID-X Bot</p>
        <table cellpadding="0" cellspacing="0" style="margin:0 auto;"><tr>
          <td style="vertical-align:middle;padding-right:8px;font-size:10px;color:#bbb;white-space:nowrap;">Powered By</td>
          <td style="vertical-align:middle;"><img src="cid:exhub-banner" alt="PropertyScape" style="height:22px;width:auto;display:block;" /></td>
        </tr></table>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}
