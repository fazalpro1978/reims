/**
 * EX Hub FAQ: static, read-only, plain text. Nothing here is executed, fetched or linked out.
 *
 * Writing rule (security): entries say what a person sees and what to do next, in everyday words.
 * They never name database tables, functions, API routes, keys or code formats, never describe how a check or
 * guard works internally, and never mention what was once weak or broken in the system.
 * `admin` is an optional plain-English extra that the server sends only to administrators and superusers.
 */
export interface FaqEntry {
  id: string;
  group: string;
  q: string;
  a: string[];        // what to do, shown to every signed-in user
  admin?: string;     // extra for administrators and superusers only
  kw?: string;        // extra search words
}

export const FAQ_GROUPS = [
  'Sign-in and account',
  'Roles and access',
  'Synergy and notifications',
  'AXIOM import and queue',
  'Inventory and codes',
  'Properties',
] as const;

export const FAQ: FaqEntry[] = [
  // ── Sign-in and account ─────────────────────────────────────────────────
  { id: 'si-invalid', group: 'Sign-in and account', q: 'Sign-in says "Invalid login credentials"',
    a: ['Check the email address and password, including Caps Lock.', 'Use "Forgot password" on the sign-in page to get a reset link.', 'If it still fails, ask an administrator to confirm your account is active.'] },
  { id: 'si-unconfirmed', group: 'Sign-in and account', q: 'Sign-in says "Email not confirmed"',
    a: ['Your account has not been confirmed yet.', 'Ask an administrator to confirm it or send you a fresh invitation.'] },
  { id: 'si-inactive', group: 'Sign-in and account', q: 'My account is inactive or waiting for approval',
    a: ['An administrator must approve or re-activate the account before you can sign in.', 'Tell them the email address you use.'],
    admin: 'Approve or activate the person in User Management. Inactive people also cannot be chosen as Handler or Consultant.' },
  { id: 'si-reset', group: 'Sign-in and account', q: 'The password reset email does not arrive',
    a: ['Wait two minutes, then check the spam or junk folder.', 'Request the link once only. A second request within a minute is ignored on purpose.', 'Use the address your administrator registered. If no email ever arrives, ask an administrator to check your account.'],
    admin: 'Confirm the person is active and approved, and that the email address on their account is correct.' },
  { id: 'si-password', group: 'Sign-in and account', q: 'My new password is rejected',
    a: ['Use 72 characters or fewer.', 'Avoid spaces at the start or end.'] },
  { id: 'si-session', group: 'Sign-in and account', q: 'I was signed out or see "session expired"',
    a: ['Sign in again and repeat the step.', 'If it keeps happening, close other REIMS tabs and clear the site data for this address.'] },

  // ── Roles and access ────────────────────────────────────────────────────
  { id: 'ra-noaccess', group: 'Roles and access', q: 'I see "not allowed" or a page/button is greyed out',
    a: ['Your role does not include that action.', 'Ask an administrator if you need it, and say which screen and button.'],
    admin: 'Role access is set in the Role Matrix. A superuser can grant the specific permission there.' },
  { id: 'ra-roles-sync', group: 'Roles and access', q: 'My role looks wrong after a change',
    a: ['Sign out and sign in again so the new role is picked up.', 'If it is still wrong, ask an administrator to check your account.'],
    admin: 'Check the person in User Management (role, active, approved, platforms) and that REIMS and AXIOM show the same role for them.' },
  { id: 'ra-adduser', group: 'Roles and access', q: 'I cannot add or delete a user',
    a: ['Adding and deleting users is limited to superusers.', 'Ask a superuser to do it.'] },
  { id: 'ra-consultant', group: 'Roles and access', q: 'A person is missing from the Consultant list',
    a: ['Consultants must be active people in User Management whose role may be a Consultant.', 'Ask an administrator to check the person is active and eligible.'],
    admin: 'Eligibility comes from the Role Matrix. A new consultant gets an agent code automatically when they first appear.' },
  { id: 'ra-handler', group: 'Roles and access', q: '"Assign a Handler first" appears when choosing a Consultant',
    a: ['Every inquiry needs a Handler before a Consultant can be chosen.', 'Pick the Handler first, then the Consultant.', 'A Handler cannot be removed while a Consultant is assigned.'],
    admin: 'Handlers are active administrators or superusers only.' },

  // ── Synergy and notifications ───────────────────────────────────────────
  { id: 'sy-nonotify', group: 'Synergy and notifications', q: 'I was mentioned or assigned but got no notification',
    a: ['Look at the bell in the top bar and the Notifications tab in Synergy Center.', 'Mentions only work when you pick the person from the suggestion list after typing @.', 'Emails can take a minute and may land in spam.'] },
  { id: 'sy-bell', group: 'Synergy and notifications', q: 'Clicking a notification does not open the inquiry',
    a: ['Reload the page with Ctrl+Shift+R and try again.', 'You can only open inquiries you own, handle or are assigned to, unless you are an administrator.'] },
  { id: 'sy-actor', group: 'Synergy and notifications', q: 'The "Created by" or "Last matched by" name is missing',
    a: ['These names are recorded automatically from whoever was signed in.', 'Very old inquiries may not have them. New ones always do.'] },
  { id: 'sy-reassign', group: 'Synergy and notifications', q: 'I cannot reassign an inquiry',
    a: ['Reassigning is limited to the inquiry owner, its Handler, administrators and superusers.', 'An assigned Consultant can view the inquiry but not reassign it.'] },

  // ── AXIOM import and queue ──────────────────────────────────────────────
  { id: 'ax-mandatory', group: 'AXIOM import and queue', q: 'Which fields are mandatory for a unit to import into REIMS Inventory?',
    a: ['Property name, Unit number, Zone number, Realtor, Property type, Config (subtype), Furnishing status, Agent code, and Rent above zero.',
        'Fill any gap in the Validation step. A record with a missing field is marked and cannot be sent.',
        'Before sending, each record also needs its Master Code prefix to match its zone, and a Smart Code.'],
    kw: 'required missing blocked send validation field' },
  { id: 'ax-dup', group: 'AXIOM import and queue', q: 'A unit is flagged "Duplicate"',
    a: ['Two rows share the same property and unit number but differ in details, so both are kept and flagged for you.', 'Open both, decide which is correct, and remove or correct the other before sending.', 'If the rows are identical, the unit is kept once automatically.'],
    kw: 'duplicate twice repeated' },
  { id: 'ax-exists', group: 'AXIOM import and queue', q: '"Record already exists" or duplicate key on import',
    a: ['The unit is already in REIMS. Search Units Inventory for the property and unit number before importing again.', 'Correct the existing unit instead of importing it a second time.'] },
  { id: 'ax-null', group: 'AXIOM import and queue', q: 'Import says a required value is empty',
    a: ['Open the Axiom Queue result and find the units listed.', 'Fill the empty field and import again.', 'Bills (water and electricity) default to "Excluded" for new units if the file did not say, and the queue shows a warning so you can check it.'],
    kw: 'null not-null water electricity' },
  { id: 'ax-schema', group: 'AXIOM import and queue', q: 'Error about a missing Property or Unit No',
    a: ['Property name and Unit number are required for every row, including rows you type in by hand.', 'Complete them before moving to Validation.'] },
  { id: 'ax-rent', group: 'AXIOM import and queue', q: 'Rent is blank or shows a remark about a range',
    a: ['When a file gives a rent range, the rent is left blank on purpose and the range is kept in the remarks.', 'Enter the correct monthly rent yourself. Rent must be above zero to send.'] },
  { id: 'ax-tbc', group: 'AXIOM import and queue', q: 'Units appear as TBC-01, TBC-02 …',
    a: ['The file gave a quantity but no unit numbers, so numbered placeholders were created.', 'Replace each placeholder with the real unit number when you have it.'] },
  { id: 'ax-free', group: 'AXIOM import and queue', q: 'Free months look different after import',
    a: ['AXIOM holds free months as a count (for example 1.5). REIMS stores days, so the count is multiplied by 30 on import.'] },
  { id: 'ax-commission', group: 'AXIOM import and queue', q: 'Commission is missing or looks odd',
    a: ['Commission is only set where the file states it: one week of the monthly rent, paid by the Real Estate Company.', 'If the file is silent, it is left blank for you to complete.'] },
  { id: 'ax-bills', group: 'AXIOM import and queue', q: 'Water and electricity shows "Excluded" but the file said otherwise',
    a: ['Wording such as "including" sets Included. "Excluding" or "not included" sets Excluded.', 'If the file did not say, the unit is set to Excluded and marked for cross-check.', 'Edit the unit to correct it.'] },
  { id: 'ax-furnishing', group: 'AXIOM import and queue', q: 'Furnishing is blank',
    a: ['Furnishing is never guessed. If the file does not state it, choose it yourself in Validation.'] },
  { id: 'ax-defaults', group: 'AXIOM import and queue', q: 'I see "Please Cross Check" remarks',
    a: ['Missing bathrooms, parking or kitchen details get a sensible default plus this remark.', 'Confirm or correct the value, then remove the remark.'] },
  { id: 'ax-hidden', group: 'AXIOM import and queue', q: 'Units from a sheet in my workbook did not appear',
    a: ['Hidden sheets are never read.', 'For master workbooks, only the sheets the master page points to are read.', 'Unhide or copy the data to a visible sheet and upload again.'] },
  { id: 'ax-stale', group: 'AXIOM import and queue', q: 'The queue shows a run marked STALE',
    a: ['That run is older than a newer upload for the same units.', 'Import the newest run and discard the stale one.'] },

  // ── Inventory and codes ─────────────────────────────────────────────────
  { id: 'iv-missing', group: 'Inventory and codes', q: 'Some units do not show in Units Inventory',
    a: ['Reload the page with Ctrl+Shift+R; the full list loads in pages and the "Showing N of N" line should match the total.', 'Clear the filters above the table, then search again.'] },
  { id: 'iv-twice', group: 'Inventory and codes', q: 'A unit appears twice in the list',
    a: ['Reload the page first. If both rows remain, note the property and unit number and raise a ticket.'] },
  { id: 'iv-smart-auth', group: 'Inventory and codes', q: 'Smart Code generation says I am not authorised to upload',
    a: ['Only people approved for AXIOM uploads can generate codes.', 'Ask an administrator to enable upload permission for your account.'],
    admin: 'Upload permission is a per-person setting in User Management and must match in REIMS and AXIOM.' },
  { id: 'iv-codes', group: 'Inventory and codes', q: 'Two units seem to have the same Smart Code',
    a: ['Each unit should have its own Smart Code.', 'Do not fix it by editing codes by hand. Raise a ticket with both unit numbers so an administrator can review it.'] },

  // ── Properties ──────────────────────────────────────────────────────────
  { id: 'pr-active', group: 'Properties', q: 'I cannot set a listing to Active',
    a: ['An Active listing needs a valid Property Finder, Qatar Living or Other link.', 'Add the link first, then set it Active. Listings are either Active or Inactive.'] },
  { id: 'pr-sync', group: 'Properties', q: 'The "Sync PF" button is missing',
    a: ['Syncing from Property Finder is switched off for now.', 'Add or update listings from the Properties page directly.'] },
  { id: 'pr-add', group: 'Properties', q: 'Where do I add a new listing?',
    a: ['Use "+ Add Listing" on the Properties page. It opens AXIOM sign-in.'] },
];
