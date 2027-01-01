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
  'Reports and sharing',
  'EX Hub',
  'General',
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

  // ── Inventory (more) ────────────────────────────────────────────────────
  { id: 'iv-status', group: 'Inventory and codes', q: "What do the unit statuses mean?",
    a: ["Available: ready to be offered. Leased: currently let. Reserved: held for a client. Maintenance: not available until work is finished.", "Click a summary card at the top of Units Inventory to see only units with that status."] },
  { id: 'iv-cards', group: 'Inventory and codes', q: "The summary cards do not match my list",
    a: ["If filters or the search box are in use, the list can show fewer units than the cards.", "Clear the filters and search, then check that the 'Showing N of N' line equals the total. Reload with Ctrl+Shift+R if it still differs."] },
  { id: 'iv-edit', group: 'Inventory and codes', q: "I cannot edit a unit",
    a: ["Editing depends on your role. If the three-dot menu at the end of the row does not offer an edit action, your role does not include it.", "Ask an administrator if you need it."] },
  { id: 'iv-save', group: 'Inventory and codes', q: "My edit to a unit did not seem to save",
    a: ["Look for a message on screen after saving. Reload the page and open the unit again to see whether the change is there.", "If it is not, raise a ticket with the property name and unit number."] },
  { id: 'iv-export', group: 'Inventory and codes', q: "The export file is empty or has fewer units than I expected",
    a: ["An export uses the units currently shown, so clear the filters first if you want everything.", "Check the 'Showing N of N' line before exporting."] },
  { id: 'iv-nosmart', group: 'Inventory and codes', q: "A unit has no Smart Code",
    a: ["Some older units may not have one yet. Do not type a code by hand.", "Ask an administrator, who can generate missing Smart Codes."], kw: 'blank empty pending' },
  { id: 'iv-hidden', group: 'Inventory and codes', q: "I cannot see the rent or remarks on a unit",
    a: ["Some details, such as rent and internal remarks, are shown only to certain roles.", "Ask an administrator if you need access."] },
  { id: 'iv-wrong', group: 'Inventory and codes', q: "A unit shows wrong information",
    a: ["Note the property, unit number and what is wrong.", "If your role can edit units, correct it in Units Inventory. Otherwise raise a ticket. Do not import the unit again to fix it."] },

  // ── Synergy (more) ──────────────────────────────────────────────────────
  { id: 'sy-tiers', group: 'Synergy and notifications', q: "What do T1, T2 and T3 mean?",
    a: ["They show how well a unit fits the inquiry: T1 is strong (the budget fits exactly), T2 is partial and T3 is weak.", "Start with T1 and work down."], kw: 'tier match ranking' },
  { id: 'sy-nomatch', group: 'Synergy and notifications', q: "An inquiry shows no matches",
    a: ["Check the inquiry details: budget, property type and location should be filled in and realistic.", "Widen the budget or the area, then run the match again."] },
  { id: 'sy-rerun', group: 'Synergy and notifications', q: "How do I run matching again?",
    a: ["Open the inquiry and re-run the match if your role includes it.", "Re-run it after you change the budget or the client's requirements."] },
  { id: 'sy-mention', group: 'Synergy and notifications', q: "How do I @mention a colleague?",
    a: ["In the discussion thread, type @ and choose the person from the list. Only a person chosen from the list is notified.", "Use mentions only for people who need to act."] },
  { id: 'sy-status', group: 'Synergy and notifications', q: "What do the inquiry statuses mean?",
    a: ["New, Contacted, Viewing and Negotiating follow the work in order.", "Won, Lost, Cancelled and Closed are outcomes."] },
  { id: 'sy-visible', group: 'Synergy and notifications', q: "I cannot see an inquiry",
    a: ["Your role may limit you to inquiries you created or are assigned to. Administrators and superusers can open all of them.", "Ask the owner or an administrator to assign you."] },

  // ── Properties (more) ───────────────────────────────────────────────────
  { id: 'pr-status', group: 'Properties', q: "What is the difference between Active and Inactive?",
    a: ["Active listings are being marketed and need a valid listing link. Inactive listings stay on record but are not being marketed.", "There are no other statuses."] },
  { id: 'pr-demand', group: 'Properties', q: "I do not see the Demand & Readiness tab",
    a: ["That tab appears only when your role includes it.", "Ask an administrator if you need it."] },
  { id: 'pr-link', group: 'Properties', q: "My listing link is rejected",
    a: ["Paste the full address of the listing page from Property Finder, Qatar Living or the other site.", "Open the link in your browser first to check that it works, then try again."] },

  // ── Reports and sharing ─────────────────────────────────────────────────
  { id: 'rp-generate', group: 'Reports and sharing', q: "The PDF report will not generate or download",
    a: ["Reports are available to some roles only. If the option is missing, ask an administrator.", "Allow downloads for the site in your browser and try again. If it still fails, raise a ticket with the page you were on."] },
  { id: 'rp-internal', group: 'Reports and sharing', q: "Internal or public report: which one should I send?",
    a: ["Internal versions are for colleagues only and may include details that clients must not see.", "Use the public version for anyone outside the company."] },
  { id: 'rp-link', group: 'Reports and sharing', q: "A shared link does not open for the recipient",
    a: ["Ask them to check that the whole address was copied, and to try another browser.", "If it still fails, share it again from the same place and raise a ticket if needed."] },
  { id: 'rp-safe', group: 'Reports and sharing', q: "What is safe to share outside the company?",
    a: ["Share only the public version of a report.", "Never send screenshots or exports that show rent breakdowns, remarks, client details, codes or internal notes."] },

  // ── AXIOM (more) ────────────────────────────────────────────────────────
  { id: 'ax-prep', group: 'AXIOM import and queue', q: "How should my file look before I upload it?",
    a: ["Keep one row per unit, with the property name and unit number filled in.", "Enter rent as a single figure; ranges are left blank for you to complete. Hidden sheets are never read."] },
  { id: 'ax-wait', group: 'AXIOM import and queue', q: "My run is still waiting in the queue",
    a: ["Runs wait in the Axiom Queue until an administrator imports them.", "If it has waited a long time, ask an administrator. If it is marked STALE, a newer upload exists."] },
  { id: 'ax-rejected', group: 'AXIOM import and queue', q: "My upload was rejected",
    a: ["Read the message shown. It usually names what is missing, most often a required field.", "Correct it on the Validation step and send again. See 'Which fields are mandatory'."] },
  { id: 'ax-fixtbc', group: 'AXIOM import and queue', q: "How do I replace TBC units properly?",
    a: ["Before importing, replace each TBC number with the real unit number and confirm rent and furnishing.", "If they were already imported, correct those units in Units Inventory."] },

  // ── EX Hub ──────────────────────────────────────────────────────────────
  { id: 'ex-shot', group: 'EX Hub', q: "My screenshot was not accepted",
    a: ["You can attach up to 3 screenshots as pictures. Large images are shrunk automatically, but a file that is not a picture is refused.", "Crop to the error, then paste (Ctrl+V) or attach it again."] },
  { id: 'ex-confirm', group: 'EX Hub', q: "I did not get a ticket confirmation",
    a: ["A ticket number appears on screen as soon as the ticket is created. If you saw one, the ticket exists even if no email reached you.", "If you did not, try again. Sending the same text twice within 10 minutes returns your existing ticket."] },
  { id: 'ex-good', group: 'EX Hub', q: "What makes a good ticket?",
    a: ["Say what you were doing, what you expected and what happened, and paste the exact message.", "Add the property name and unit number if relevant, and a cropped screenshot."] },
  { id: 'ex-dont', group: 'EX Hub', q: "What should I not put in a ticket?",
    a: ["Never include passwords, reset links, keys, codes or personal details of clients.", "Some details are removed automatically, but screenshots cannot be cleaned, so crop them."] },
  { id: 'ex-reply', group: 'EX Hub', q: "Who answers my ticket?",
    a: ["Administrators and superusers are emailed with your ticket number and reply to your contact address, which is your sign-in email if you left it blank.", "Quote the ticket number when you follow up."] },
  { id: 'ex-manual', group: 'EX Hub', q: "Where can I get the training manual?",
    a: ["At the top of the FAQ, use 'Training manual (PDF)' and click Request access.", "A superuser approves the request, and you can then download one copy marked with your name. Each approval allows one download."], kw: 'pdf download guide' },

  // ── General ─────────────────────────────────────────────────────────────
  { id: 'ge-browser', group: 'General', q: "Which browsers and devices work best?",
    a: ["Use a current version of Chrome, Edge, Firefox or Safari on a computer or a phone.", "Keep your browser up to date."] },
  { id: 'ge-slow', group: 'General', q: "A page is blank, slow or looks broken",
    a: ["Reload with Ctrl+Shift+R and check your internet connection.", "If it continues, raise a ticket with the page name and a cropped screenshot."] },
  { id: 'ge-data', group: 'General', q: "I cannot see data I expect",
    a: ["What you see depends on your role and on any filters in use. Clear the filters first.", "If it is still missing, ask an administrator to check your role."] },
  { id: 'ge-format', group: 'General', q: "What units and formats does REIMS use?",
    a: ["Rents are monthly amounts in QAR.", "Codes appear as a Master Code (blue) above a 14-digit Smart Code (green chip). Copy them exactly as shown."] },
  { id: 'ge-role', group: 'General', q: "How do I ask for a different role or access?",
    a: ["Ask an administrator. A superuser sets what each role can do.", "After a change, sign out and back in to be sure it applies."] },
  { id: 'ge-feature', group: 'General', q: "How do I suggest a new feature?",
    a: ["Create a ticket from EX Hub and start it with 'Feature request:'.", "Describe the task you are trying to do and what gets in the way."] },
];
