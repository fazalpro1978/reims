/**
 * Read-only runbook: known error patterns and the plain-text steps a person can take. This only matches text and returns
 * advice; nothing is executed and no action is taken on the user's behalf.
 */
export interface RunbookEntry { id: string; title: string; steps: string[] }

const RUNBOOK: { re: RegExp; entry: RunbookEntry }[] = [
  { re: /invalid login credentials/i, entry: { id: 'login-credentials', title: 'Sign-in rejected', steps: [
    'Check the email address and password (passwords are case-sensitive).',
    'Use "Forgot password" on the login page to set a new one.',
    'A new account has no usable password until you reset it. If the reset email does not arrive, create a ticket and an administrator will help.' ] } },
  { re: /email not confirmed/i, entry: { id: 'email-unconfirmed', title: 'Email not confirmed', steps: ['Ask an administrator to confirm or re-create the account.'] } },
  { re: /deactivated|inactive|pending approval|not approved/i, entry: { id: 'account-state', title: 'Account inactive or awaiting approval', steps: ['An administrator must activate or approve the account in User Management.'] } },
  { re: /too many requests|rate limit|\b429\b/i, entry: { id: 'rate-limit', title: 'Too many attempts', steps: ['Wait a minute and try again.'] } },
  { re: /jwt expired|invalid (?:jwt|token)|session (?:expired|not found)|refresh token/i, entry: { id: 'session', title: 'Session expired', steps: ['Sign out, sign back in and retry.'] } },
  { re: /forbidden|\b403\b|not allowed|permission/i, entry: { id: 'permission', title: 'No access to this action', steps: ['Your role does not include it. A superuser can grant it in the Role Matrix if it is needed.'] } },
  { re: /password cannot be longer than 72/i, entry: { id: 'password-length', title: 'Password too long', steps: ['Use a password of 72 characters or fewer.'] } },
  { re: /null value in column .* violates not-null/i, entry: { id: 'import-null', title: 'Import: a required field was empty', steps: ['An administrator should check the AXIOM queue result for the unit codes listed, fill the field and retry.'] } },
  { re: /duplicate key value violates unique constraint/i, entry: { id: 'duplicate', title: 'Record already exists', steps: ['The unit or code is already in REIMS. Search the Inventory for it before re-importing.'] } },
  { re: /failed to fetch|network ?error|load failed/i, entry: { id: 'network', title: 'Connection problem', steps: ['Check the internet connection and reload the page.'] } },
];

export function matchRunbook(text: string): RunbookEntry[] {
  const seen = new Set<string>();
  const out: RunbookEntry[] = [];
  for (const { re, entry } of RUNBOOK) if (re.test(text) && !seen.has(entry.id)) { seen.add(entry.id); out.push(entry); }
  return out.slice(0, 4);
}
