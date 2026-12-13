// Built-in permission defaults — used by the client (AuthContext) and the server.
// The DB role_permissions matrix overrides these per (permission, role).
export type PermRole = 'superuser' | 'administrator' | 'staff' | 'agent' | 'broker' | 'third_party' | 'public';

export const PERMISSIONS: Record<string, PermRole[]> = {
  // Units Inventory
  'units.view':              ['superuser','administrator','staff','agent','broker','third_party'],
  'units.view_all':          ['superuser','administrator','staff'],
  'units.view_financials':   ['superuser','administrator','staff'],
  'units.view_remarks':      ['superuser','administrator','staff'],
  'units.add':               ['superuser','administrator'],
  'units.edit':              ['superuser','administrator','staff'],
  'units.delete':            ['superuser','administrator'],
  'units.bulk_edit':         ['superuser','administrator','staff'],
  // PDF Reports
  'report.generate':         ['superuser','administrator','staff','agent','broker'],
  'report.download':         ['superuser','administrator','staff','agent','broker'],
  'report.share_internal':   ['superuser','administrator','staff'],
  'report.share_public':     ['superuser','administrator','staff','agent','broker'],
  // Synergy Center
  'synergy.view':            ['superuser','administrator','staff','agent','broker','third_party'],
  'synergy.rerun':           ['superuser','administrator','staff','agent','broker'],
  'synergy.reasons':         ['superuser','administrator','staff','agent','broker'],
  'synergy.unit_code':       ['superuser','administrator','staff'],
  // Code Registry
  'registry.view':           ['superuser','administrator','staff'],
  'registry.smart_codes':    ['superuser','administrator','staff'],
  // Synergy: who appears in the CONSULTANT selector, and who may register a new agent from it
  'synergy.consultant_eligible': ['superuser','administrator','staff','agent','broker'],
  'synergy.register_agent':  ['superuser'],
  // Code Registry > Register tab (generate a Smart Code, add entities and configurations): superuser only unless the matrix grants it
  'registry.register':       ['superuser'],
  'registry.realtors.view':  ['superuser','administrator','staff'],
  'registry.realtors.write': ['superuser','administrator'],
  'registry.realtors.delete':['superuser','administrator'],
  'registry.zones.view':     ['superuser','administrator','staff'],
  'registry.zones.write':    ['superuser','administrator'],
  'registry.zones.delete':   ['superuser'],
  // Neighborhood Guide
  'neighborhood.view':       ['superuser','administrator','staff','agent','broker'],
  'neighborhood.edit':       ['superuser','administrator','staff'],
  // Admin
  'admin.access':            ['superuser','administrator'],
  'admin.users':             ['superuser','administrator'],
  'admin.aliases':           ['superuser','administrator','staff'],
  'admin.settings':          ['superuser'],
  // Properties & marketing (matrix-assignable)
  'properties.view':         ['superuser','administrator'],
  'properties.manage':       ['superuser','administrator'],
  'properties.demand':       ['superuser','administrator'],
  // Executive reports
  'reports.executive':       ['superuser','administrator'],
  // User management actions
  'admin.users.add':         ['superuser'],
  'admin.users.delete':      ['superuser'],
  // Synergy reassignment (staff still limited to tickets they own or handle)
  'synergy.reassign':        ['superuser','administrator','staff'],
  // dInges (server-side gate — these are checked in dInges middleware too)
  'dinges.access':           ['superuser','administrator'],
};
