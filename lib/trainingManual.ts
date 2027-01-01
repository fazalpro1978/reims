/**
 * Training manual content for the downloadable PDF. Static, plain text, user-facing wording only.
 * Writing rule (security): never name tables, functions, routes, keys or code formats, never describe how a check or
 * guard works, never mention past weaknesses. `admin: true` sections are left out of copies issued to other roles.
 */
export type Block =
  | { t: 'p'; text: string }
  | { t: 'h'; text: string }
  | { t: 'ul'; items: string[] }
  | { t: 'ol'; items: string[] }
  | { t: 'table'; head: string[]; rows: string[][] };

export interface ManualSection { title: string; admin?: boolean; blocks: Block[] }

export const MANUAL_TITLE = 'REIMS Training Manual';
export const MANUAL_SUBTITLE = 'Vanguard Real Estate Operations System';

export const MANUAL: ManualSection[] = [
  { title: '1. About this manual', blocks: [
    { t: 'p', text: 'This manual teaches you how to do your everyday work in REIMS: find units, manage properties, handle inquiries, bring in availability lists, and get help when something goes wrong.' },
    { t: 'ul', items: [
      'What you see depends on your role. If a menu item below is missing from your left-hand menu, your role does not include it. Ask an administrator if you need it.',
      'Where to get help: the question-mark icon in the top bar opens EX Hub, the built-in Helpdesk (see section 9).',
      'Keep it safe: this manual never asks you to share passwords, codes or keys. Nobody from the team will ask for them either.',
    ] },
  ] },
  { title: '2. Getting started', blocks: [
    { t: 'h', text: 'Signing in' },
    { t: 'ol', items: [
      'Open https://reims.propertyscape.io and sign in with your work email and password.',
      'If you have not set a password yet, or you forgot it, click Forgot password and follow the link in the email. Use 72 characters or fewer.',
      'Accounts must be active and approved. If sign-in fails, open EX Hub from the login page (or ask an administrator).',
    ] },
    { t: 'h', text: 'Finding your way around' },
    { t: 'ul', items: [
      'Left-hand menu: the main areas of the system, grouped as Portfolio, Axiom, Operations and Administration. On a phone, use the round menu button at the bottom left.',
      'Top bar: the menu button, the logo, Vanguard REOS, the help icon (EX Hub), your role, the notification bell, settings and your profile.',
      'Settings (bottom of the menu) holds your personal preferences such as appearance.',
    ] },
    { t: 'h', text: 'Roles' },
    { t: 'table', head: ['Role', 'What it is for'], rows: [
      ['Superuser', 'Full control, including adding users and registering codes'],
      ['Administrator', 'Manages people and day-to-day operations, including the Axiom queue'],
      ['Staff', 'Works with inventory, properties, clients and inquiries'],
      ['Agent, Broker, Third party', 'Limited access, mainly Synergy Center inquiries they own or are assigned'],
    ] },
    { t: 'p', text: 'The exact permissions are set by a superuser, so yours may differ slightly from this table.' },
  ] },
  { title: '3. Units Inventory', blocks: [
    { t: 'p', text: 'Units Inventory lists every unit in the system with its status, rent and codes. Open it from Portfolio > Units Inventory.' },
    { t: 'h', text: 'The summary cards' },
    { t: 'p', text: 'Across the top, cards show Total Units, Available, Leased, Reserved and Maintenance. Click a card to filter the list to that status.' },
    { t: 'h', text: 'Searching and filtering' },
    { t: 'ul', items: [
      'Search box: type a property name, unit number, zone, Master Code, Smart Code or realtor. Results update as you type.',
      'Drop-downs: Status, Furnishing, Type, Config, Realtor and District. Combine them to narrow the list.',
      'Min rent / Max rent: limit by monthly rent in QAR.',
      'The line under the filters, for example "Showing 1068 of 1068 units", confirms how many units match. With no filters it should equal the total.',
    ] },
    { t: 'h', text: 'Reading a unit row' },
    { t: 'p', text: 'Each row shows the realtor, the codes, the property and unit, zone and district, type and config, bathrooms, parking, kitchen, furnishing, monthly rent and status.' },
    { t: 'ul', items: [
      'Codes are shown in two parts: the Master Code in blue monospace text, and directly underneath it the 14-digit Smart Code in a green chip. Copy them exactly as shown.',
      'Use the three-dot menu at the end of a row for the actions available to your role.',
    ] },
    { t: 'p', text: 'If some units seem to be missing, reload the page (Ctrl+Shift+R), clear the filters and check the "Showing N of N" line.' },
  ] },
  { title: '4. Properties', blocks: [
    { t: 'p', text: 'Properties holds the marketable listings. Open it from Portfolio > Properties.' },
    { t: 'ul', items: [
      'Every listing is either Active or Inactive. There are no other statuses.',
      'To set a listing Active, it needs a valid link on Property Finder, Qatar Living or another listing site. Add the link first, then activate it.',
      '+ Add Listing opens Axiom sign-in so the listing can be created there.',
      'The Property Finder Sync option is switched off for now. Update listings directly on the page.',
      'The page has two tabs, Listings and Demand & Readiness. Demand & Readiness appears only if your role includes it.',
    ] },
  ] },
  { title: '5. Synergy Center (inquiries)', blocks: [
    { t: 'p', text: 'Synergy Center is where client inquiries are logged, matched to units and followed through to an outcome. Open it from Operations > Synergy Center. It has two tabs: Inquiries and Notifications.' },
    { t: 'h', text: 'Working an inquiry' },
    { t: 'ol', items: [
      'Open an inquiry from the list. The panel has a Matches tab (units that fit the client) and a Details tab (the client\'s needs, notes, people involved and the discussion thread).',
      'Review the matches. Each carries a tier: T1 strong (budget fits exactly), T2 partial, T3 weak.',
      'Move the inquiry along its status: New, Contacted, Viewing, Negotiating, then Won, Lost, Cancelled or Closed.',
      'Record notes in Details. Save failures are reported on screen, and unsaved notes are marked.',
    ] },
    { t: 'p', text: 'Who created the inquiry and who last ran a match are recorded automatically from the signed-in user.' },
    { t: 'h', text: 'People on an inquiry' },
    { t: 'table', head: ['Role on the inquiry', 'Who can be chosen', 'What they can do'], rows: [
      ['Owner', 'The person who created it', 'Open and reassign'],
      ['Handler', 'An active administrator or superuser', 'Open and reassign'],
      ['Consultant', 'An active user whose role is eligible', 'View the inquiry'],
    ] },
    { t: 'ul', items: [
      'Choose the Handler first. If you pick a Consultant with no Handler set, you are asked to assign a Handler.',
      'A Handler cannot be removed while a Consultant is assigned.',
      'Administrators and superusers can always open and reassign.',
      'If someone is missing from the Consultant list, ask an administrator to check that they are active and eligible.',
    ] },
    { t: 'h', text: 'Notifications and @mentions' },
    { t: 'ul', items: [
      'In the discussion thread, type @ and pick a person from the list. Only a person chosen from the list is notified.',
      'The bell in the top bar and the Notifications tab show mentions and assignments. Click an item to open the inquiry at the right comment.',
      'Notifications also arrive by email and can take a minute.',
    ] },
  ] },
  { title: '6. Axiom import and queue (administrators and superusers)', admin: true, blocks: [
    { t: 'p', text: 'Axiom brings availability lists from realtors and developers into REIMS Inventory. The Axiom Queue in the left-hand menu shows records waiting to be imported.' },
    { t: 'h', text: 'The journey of a list' },
    { t: 'ol', items: [
      'Upload the file (spreadsheet or image). Known realtor layouts are read automatically; anything else is read with AI and must be checked.',
      'Match & Review: confirm the realtor, entity, agent and the zone for each property. Codes are generated from these choices.',
      'Validation: fill any gaps and correct wrong values.',
      'Stage: review what will change in REIMS.',
      'Send to REIMS, then Import from the Axiom Queue.',
    ] },
    { t: 'h', text: 'Mandatory fields' },
    { t: 'p', text: 'A unit can be sent to REIMS only when it has all of these:' },
    { t: 'table', head: ['Field', 'Note'], rows: [
      ['Property name', 'Required for every row, including rows typed by hand'],
      ['Unit number', 'Required for every row'],
      ['Zone number', 'Must match the zone chosen for the property'],
      ['Realtor', 'Chosen in Match & Review'],
      ['Property type', 'Chosen from the list'],
      ['Config (subtype)', 'For example 2 BHK, Studio, Villa'],
      ['Furnishing status', 'Never guessed; you choose it if the file is silent'],
      ['Agent code', 'Comes with the realtor and agent chosen'],
      ['Rent', 'Must be above zero'],
    ] },
    { t: 'p', text: 'Each record also needs its Master Code and Smart Code before it can be sent.' },
    { t: 'h', text: 'Rules to remember' },
    { t: 'ul', items: [
      'Duplicates: the same unit listed twice with identical details is kept once. Rows that share a property and unit number but differ are both kept and flagged Duplicate. Decide which is right before sending. If the unit already exists in REIMS, correct it there instead of importing again.',
      'Rent ranges are never guessed. The rent stays blank and the range is shown in remarks so you can enter the right figure.',
      'Quantity rows with no unit numbers become placeholders TBC-01, TBC-02 and so on. Replace them with real unit numbers.',
      'Free months in a file are converted to days on import.',
      'Commission is set only where the file states it: one week of the monthly rent.',
      'Bills: wording such as "including" sets water and electricity to Included; otherwise new units are set to Excluded and shown with a warning for you to check.',
      'Defaults: missing bathrooms, parking or kitchen details get a default plus a "Please Cross Check" remark. Confirm or correct each one.',
      'Hidden sheets in a workbook are never read, and for master workbooks only the sheets the master page points to are read.',
      'A run marked STALE is older than a newer upload. Import the newest and discard the stale one.',
      'If a code check shows a red flag, stop and ask a superuser before continuing.',
    ] },
  ] },
  { title: '7. Code Registry, Realtors, Zones and Clients', blocks: [
    { t: 'p', text: 'These areas hold the reference data the rest of REIMS relies on. Staff, administrators and superusers can open them; what you can change depends on your role.' },
    { t: 'table', head: ['Area', 'What it holds', 'Notes'], rows: [
      ['Code Registry', 'The codes used to build Master Codes and Smart Codes', 'The Register tab is available to superusers only'],
      ['Realtor Information', 'The realtors and agencies that supply listings', 'Administrators and superusers can add a realtor with the + beside the menu item'],
      ['Zone / District', 'Qatar zones and their districts, with map links', 'Administrators and superusers can add a zone with the + beside the menu item'],
      ['Client Directory', 'Client records', 'Open from Operations'],
      ['Contracts & Legal', 'Contract and legal records', 'Administrators and superusers only'],
    ] },
    { t: 'p', text: 'Coming soon: Tenants, Financials and Reports appear in the menu marked Soon. They are not available yet. If a code, zone or realtor you need is missing, ask an administrator rather than working around it.' },
  ] },
  { title: '8. User Management (administrators and superusers)', admin: true, blocks: [
    { t: 'p', text: 'Open Administration > User Management to see everyone with access.' },
    { t: 'ul', items: [
      'Add User and Delete are superuser-only. Deleting asks you to type the person\'s email to confirm, and the last superuser cannot be removed.',
      'Activate or deactivate a person to control sign-in. Inactive people also cannot be chosen as Handler or Consultant.',
      'Introduction email sends the person their account details and the link to sign in. If the email fails, the reason is shown under the icon for a few seconds.',
      'Roles and permissions: superusers set what each role can do in the Role Matrix. Changes take effect shortly; signing out and in again makes sure.',
      'Agent codes are created automatically for people who become eligible to be a Consultant.',
    ] },
    { t: 'p', text: 'When a new colleague joins: add them, check their role and platform access, send the introduction, and ask them to read this manual.' },
  ] },
  { title: '9. EX Hub (Experience Hub): Helpdesk and FAQ', blocks: [
    { t: 'p', text: 'EX Hub is the built-in help centre. Use it before you ask a colleague, and whenever something does not work as expected.' },
    { t: 'h', text: 'Opening it' },
    { t: 'p', text: 'Click the question-mark icon in the top bar next to Vanguard REOS, or choose Help & Support in the left-hand menu. On the sign-in page, the EX Hub button next to the title lets you report a problem before you are signed in.' },
    { t: 'h', text: 'Finding an answer: FAQ' },
    { t: 'ol', items: [
      'Click FAQ at the top right of the EX Hub window.',
      'Type a word such as "password" or "duplicate" in the search box, or browse by section.',
      'Click a question to see what to do.',
      'Click Report to return to the report form.',
    ] },
    { t: 'h', text: 'Reporting a problem: Create Ticket' },
    { t: 'ol', items: [
      'Paste the error message or describe what you see. Passwords, tokens, email addresses and phone numbers are removed automatically before anything is sent, but please do not type them on purpose.',
      'Optional: add an email or phone number. If you leave it blank, your sign-in email is used so an administrator can reply.',
      'Optional: attach up to 3 screenshots with + Attach screenshot, by pasting an image (Ctrl+V), or by dropping it onto the box. Screenshots cannot be cleaned automatically, so crop out passwords, client details and anything private.',
      'Click Create Ticket. You receive a ticket number such as HD-2027-0002, and administrators are emailed. Quote the number when you follow up.',
    ] },
    { t: 'p', text: 'Before creating a ticket, click Check known fixes. It finds related answers in the FAQ and links you straight to them. Reporting the same error twice within 10 minutes returns your existing ticket instead of creating a new one.' },
  ] },
  { title: '10. Good practice and keeping data safe', blocks: [
    { t: 'ul', items: [
      'Never share your password, reset links or codes, and never paste them into a ticket, a comment or an email. Nobody on the team will ask for them.',
      'Sign out on shared computers, and lock your screen when you step away.',
      'Copy codes exactly: Master Code (blue) above Smart Code (green chip). Do not edit codes by hand to fix a duplicate; raise a ticket instead.',
      'Fix data at the source. If a unit already exists, correct it in Inventory rather than importing it again.',
      'Check every default. Anything marked "Please Cross Check" needs a person to confirm it.',
      'Crop screenshots before attaching them to a ticket.',
      'Use @mentions sparingly and only for people who need to act.',
      'Ask when unsure. If a warning, a red flag or a permission message is unclear, stop and open EX Hub.',
      'This copy is issued to you personally and is marked with your name. Do not forward or share it; colleagues can request their own.',
    ] },
  ] },
  { title: '11. Quick reference', blocks: [
    { t: 'table', head: ['I want to...', 'Go to', 'Who'], rows: [
      ['Find or filter units', 'Portfolio > Units Inventory', 'Roles with inventory access'],
      ['Activate a listing', 'Portfolio > Properties (needs a valid listing link)', 'Roles with Properties access'],
      ['Log or work an inquiry', 'Operations > Synergy Center', 'Roles with Synergy access'],
      ['Bring in an availability list', 'Axiom > Axiom Queue', 'Administrators, superusers'],
      ['Add a user or change a role', 'Administration > User Management', 'Administrators (superusers for add and delete)'],
      ['Find an answer', 'EX Hub > FAQ', 'Everyone signed in'],
      ['Report a problem', 'EX Hub > Create Ticket', 'Everyone'],
      ['Reset my password', 'Sign-in page > Forgot password', 'Everyone'],
    ] },
  ] },
];
