'use client';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import TopBar from './TopBar';
import UnitDetailsModal from './UnitDetailsModal';
import { supabase } from '../lib/supabase/client';
import { authedFetch } from '../lib/authedFetch';
import { isInquiryParty, canReassignInquiry } from '../lib/inquiryAccess';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from 'next/navigation';
import { generatePublicShareText } from '../lib/shareUtils';
import {
  UnitListing, UnitType, Furnishing, Status,
  ListingType, KitchenType, MociContractStatus,
} from '../types/inventory';

// ─── Types ────────────────────────────────────────────────────────────────────

interface AssignedUnit {
  id: string;
  unit_code: string;
  unit_no: string;
  property: string;
  smart_code?: string | null;
}

interface Inquiry {
  id: string;
  ref_no: string;
  client_name: string;
  client_phone?: string;
  client_email?: string;
  client_nationality?: string;
  source?: string;
  listing_type?: string;
  property_type?: string;
  config?: string;
  bathrooms_min?: number;
  budget_min?: number;
  budget_max?: number;
  preferred_zones?: string[];
  furnishing?: string;
  status: 'new' | 'contacted' | 'viewing' | 'negotiating' | 'won' | 'lost' | 'cancelled' | 'closed';
  status_changed_at?: string | null;
  assigned_agent?: string;
  staff_email?: string | null;
  staff_name?: string | null;
  staff_assigned_at?: string | null;
  assigned_unit_id?: string | null;
  assigned_unit?: AssignedUnit | null;
  assigned_unit_id_2?: string | null;
  assigned_unit2?: AssignedUnit | null;
  assigned_unit_id_3?: string | null;
  assigned_unit3?: AssignedUnit | null;
  move_in_date?: string | null;
  bills_included?: string | null;
  size?: number | null;
  follow_up_date?: string;
  notes?: string;
  last_matched_at?: string;
  last_matched_by_name?: string | null;
  last_matched_by_email?: string | null;
  match_count: number;
  created_at: string;
  created_by_name?: string | null;
  created_by_email?: string | null;
}

interface InquiryMatch {
  id: string;
  inquiry_id: string;
  unit_id: string;
  unit_code: string | null;
  unit_snapshot: {
    smart_code?: string | null;
    property?: string; unit_no?: string; zone?: string; zone_code?: number;
    type?: string; config?: string; rent?: number; bathrooms?: number;
    furnishing?: string; status?: string; listing_type?: string;
  } | null;
  match_tier: 1 | 2 | 3;
  match_score: number;
  match_priority?: number;
  match_reasons: {
    budget:     'exact' | 'flex' | false;
    budget_fit: 'within' | 'over' | null;
    type:       boolean | null;
    config:     'exact' | 'partial' | false | null;
    bathrooms:  boolean | null;
    zone:       'exact' | 'adjacent' | false | null;
    furnishing: boolean | null;
  } | null;
  is_shortlisted: boolean;
  shortlisted_at?: string;
  computed_at: string;
}

interface Notification {
  id: string;
  type: string;
  title: string;
  body?: string;
  inquiry_id?: string;
  ref_no?: string | null;
  comment_id?: string | null;
  is_read: boolean;
  created_at: string;
}

interface AgentProfile {
  agent_code: string;
  full_name: string;
  email?: string | null;
}

interface StaffProfile {
  email: string;
  full_name: string | null;
  role?: string;
}

const ROLE_BADGE: Record<string, string> = { superuser: 'Superuser', administrator: 'Admin', staff: 'Staff', agent: 'Agent', broker: 'Broker' };

// ─── Helpers ──────────────────────────────────────────────────────────────────

const fmt = (n: number) => n.toLocaleString('en-QA');

const STATUS_META: Record<string, { label: string; color: string; bg: string }> = {
  new:          { label: 'New',          color: '#94a3b8', bg: '#1e293b' },
  contacted:    { label: 'Contacted',    color: '#38bdf8', bg: '#0c1a26' },
  viewing:      { label: 'Viewing',      color: '#fbbf24', bg: '#1a1500' },
  negotiating:  { label: 'Negotiating', color: '#fb923c', bg: '#1a0f00' },
  won:          { label: 'Won',          color: '#4ade80', bg: '#0a1a0a' },
  lost:         { label: 'Lost',         color: '#f87171', bg: '#1a0a0a' },
  cancelled:    { label: 'Cancelled',    color: '#6b7280', bg: '#111827' },
  closed:       { label: 'Closed',       color: '#a78bfa', bg: '#1e1b4b' },
};

const TIER_META = {
  1: { label: 'T1', color: '#4ade80', title: 'Strong Match — score ≥ 70, budget exact'  },
  2: { label: 'T2', color: '#fbbf24', title: 'Partial Match — score 45–69'               },
  3: { label: 'T3', color: '#94a3b8', title: 'Weak Match — score < 45'                   },
};

const SOURCES = ['Walk-in','WhatsApp','Website','Referral','Bayut','Property Finder','Qatar Living','Phone','Other'];
const STATUSES = ['new','contacted','viewing','negotiating','won','lost','cancelled','closed'];
const PROPERTY_TYPES = ['Apartment','Villa','Townhouse','Penthouse','Studio','Duplex','Office'];
const FURNISHING_OPTS = ['Fully Furnished','Semi-Furnished','Unfurnished'];

function Badge({ label, color, bg }: { label: string; color: string; bg?: string }) {
  return (
    <span style={{ color, background: bg ?? `${color}22`, border: `1px solid ${color}44` }}
      className="text-[10px] font-bold px-2 py-0.5 rounded-full">
      {label}
    </span>
  );
}

function ScoreBar({ score }: { score: number }) {
  const color = score >= 70 ? '#4ade80' : score >= 40 ? '#fbbf24' : '#f87171';
  return (
    <div className="flex items-center gap-2">
      <div className="w-16 h-1.5 bg-[#222] rounded-full overflow-hidden">
        <div style={{ width: `${score}%`, background: color }} className="h-full rounded-full" />
      </div>
      <span style={{ color }} className="text-[10px] font-bold">{score}%</span>
    </div>
  );
}

// Per-status escalation thresholds (days)
const ESCALATION: Record<string, { warn: number; crit: number } | null> = {
  new:         { warn: 1,  crit: 2  },
  contacted:   { warn: 3,  crit: 7  },
  viewing:     { warn: 7,  crit: 14 },
  negotiating: { warn: 14, crit: 30 },
  won:         null,
  lost:        null,
  cancelled:   null,
  closed:      null,
};

function useElapsed(since: string) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const ms   = now - new Date(since).getTime();
  const days = Math.floor(ms / 86_400_000);
  const hrs  = Math.floor((ms % 86_400_000) / 3_600_000);
  const mins = Math.floor((ms % 3_600_000)  / 60_000);
  return { ms, days, hrs, mins };
}

// Compact pill shown in the card header beside the status badge
function EscalationPill({ since, status }: { since: string; status: string }) {
  const { days, hrs, mins } = useElapsed(since);
  const thresholds = ESCALATION[status];
  if (!thresholds) return null; // terminal status — no escalation

  const tier = days >= thresholds.crit ? 'critical'
    : days >= thresholds.warn           ? 'warning'
    : 'healthy';

  if (tier === 'healthy') return null; // within normal window — no pill shown

  const label = days > 0 ? `${days}d` : hrs > 0 ? `${hrs}h` : `${mins}m`;
  const isCrit = tier === 'critical';

  return (
    <span
      className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full tabular-nums"
      style={{
        background: isCrit ? '#ef444420' : '#f59e0b18',
        border:     `1px solid ${isCrit ? '#ef444450' : '#f59e0b40'}`,
        color:      isCrit ? '#ef4444'   : '#f59e0b',
      }}
    >
      {isCrit && (
        <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse shrink-0" />
      )}
      {label}
      {isCrit ? ' !!' : ' ⚑'}
    </span>
  );
}

// Footer label — shows full elapsed time in stage; color matches escalation tier
function ElapsedCounter({ since, status }: { since: string; status: string }) {
  const { days, hrs, mins } = useElapsed(since);
  const thresholds = ESCALATION[status];
  const terminal   = !thresholds;
  const tier = !terminal && days >= thresholds!.crit ? 'critical'
    : !terminal && days >= thresholds!.warn           ? 'warning'
    : 'healthy';
  const color = terminal ? '#2a2a2a'
    : tier === 'critical' ? '#ef4444'
    : tier === 'warning'  ? '#f59e0b'
    : '#444';
  const label = days > 0 ? `${days}d ${hrs}h in stage`
    : hrs  > 0 ? `${hrs}h ${mins}m in stage`
    : `${mins}m in stage`;
  return <span style={{ color }} className="text-[9px] font-mono tabular-nums">{label}</span>;
}

// ─── Agent Search (mirrors CodeRegistry AgentSearch) ─────────────────────────

function AgentSearch({
  agents, value, onSelect, onNewAgent,
}: {
  agents: AgentProfile[];
  value: string;
  onSelect: (code: string) => void;
  onNewAgent: (a: AgentProfile) => void;
}) {
  const { can: canRegisterAgent } = useAuth();
  const [open,     setOpen]     = useState(false);
  const [q,        setQ]        = useState('');
  const [showForm, setShowForm] = useState(false);
  const [newName,  setNewName]  = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [adding,   setAdding]   = useState(false);
  const [addErr,   setAddErr]   = useState('');
  const ref = useRef<HTMLDivElement>(null);

  const selected = agents.find(a => a.agent_code === value);
  const filtered = q
    ? agents.filter(a =>
        a.full_name.toLowerCase().includes(q.toLowerCase()) ||
        a.agent_code.toLowerCase().includes(q.toLowerCase()))
    : agents;

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  async function handleAdd() {
    if (!newName.trim()) return;
    setAdding(true); setAddErr('');
    try {
      const res  = await fetch('/api/code-registry/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: newName.trim(), email: newEmail.trim() || undefined }),
      });
      const json = await res.json();
      if (!res.ok || json.error) { setAddErr('Failed to register agent. Try again.'); return; }
      const a: AgentProfile = { agent_code: json.agentCode, full_name: json.fullName };
      onNewAgent(a);
      onSelect(json.agentCode);
      setShowForm(false); setNewName(''); setNewEmail(''); setOpen(false);
    } finally { setAdding(false); }
  }

  return (
    <div ref={ref} className="relative">
      <div
        onClick={() => setOpen(o => !o)}
        className="w-full bg-[#1a1a1a] border border-[#2a2a2a] text-sm rounded-lg px-3 py-2.5 cursor-pointer flex items-center justify-between hover:border-[#3a3a3a] transition-colors"
      >
        <span className={selected ? 'text-[#e0e0e0]' : 'text-[#555]'}>
          {selected
            ? <><span className="font-mono text-[#22c55e] mr-2">{selected.agent_code}</span>{selected.full_name}</>
            : 'Select agent…'}
        </span>
        <svg className="w-4 h-4 text-[#555] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </div>

      {open && (
        <div className="absolute z-50 w-full mt-1 bg-[#161616] border border-[#2a2a2a] rounded-xl shadow-2xl overflow-hidden">
          <div className="p-2 border-b border-[#1e1e1e]">
            <input
              autoFocus
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Search agent name or code…"
              className="w-full bg-[#1a1a1a] border border-[#2a2a2a] text-[#e0e0e0] text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-[#c9a84c]/60 placeholder-[#555]"
            />
          </div>
          <div className="max-h-48 overflow-y-auto">
            {filtered.map(a => (
              <div
                key={a.agent_code}
                onClick={() => { onSelect(a.agent_code); setOpen(false); setQ(''); }}
                className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-[#1e1e1e] transition-colors ${value === a.agent_code ? 'bg-[#1e1e1e]' : ''}`}
              >
                <span className="font-mono text-xs text-[#22c55e] w-6 shrink-0">{a.agent_code}</span>
                <p className="text-sm text-[#e0e0e0] truncate">{a.full_name}</p>
              </div>
            ))}
            {filtered.length === 0 && (
              <p className="px-3 py-3 text-sm text-[#555] text-center">No agents found</p>
            )}
          </div>
          {canRegisterAgent('synergy.register_agent') && <div className="border-t border-[#1e1e1e] p-2">
            {!showForm ? (
              <button
                onClick={() => { setShowForm(true); setAddErr(''); }}
                className="w-full text-sm text-[#c9a84c] hover:text-[#dfc070] py-2 flex items-center justify-center gap-2 transition-colors"
              >
                <span className="text-lg leading-none">+</span> Register New Agent
              </button>
            ) : (
              <div className="space-y-2 p-1">
                <input
                  autoFocus
                  value={newName}
                  onChange={e => { setNewName(e.target.value); setAddErr(''); }}
                  onKeyDown={e => { if (e.key === 'Enter') handleAdd(); if (e.key === 'Escape') { setShowForm(false); setNewName(''); setNewEmail(''); } }}
                  placeholder="Full name (e.g. Mohammed Al-Rashid)…"
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] text-[#e0e0e0] text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-[#c9a84c]/60 placeholder-[#555]"
                />
                <input
                  type="email"
                  value={newEmail}
                  onChange={e => setNewEmail(e.target.value)}
                  placeholder="Email for assignment notifications (optional)…"
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] text-[#e0e0e0] text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-[#c9a84c]/60 placeholder-[#555]"
                />
                {addErr && <p className="text-[11px] text-[#ef4444]">{addErr}</p>}
                <div className="flex gap-2">
                  <button
                    onClick={handleAdd}
                    disabled={adding || !newName.trim()}
                    className="flex-1 bg-[#c9a84c] hover:bg-[#dfc070] disabled:opacity-40 text-[#0f0f0f] text-sm font-bold py-2 rounded-lg transition-colors"
                  >
                    {adding ? 'Registering…' : 'Register'}
                  </button>
                  <button
                    onClick={() => { setShowForm(false); setNewName(''); setNewEmail(''); setAddErr(''); }}
                    className="px-3 text-[#888] hover:text-[#e0e0e0] text-sm transition-colors"
                  >
                    Cancel
                  </button>
                </div>
                <p className="text-[10px] text-[#555]">Agent code auto-assigned from initials.</p>
              </div>
            )}
          </div>}
        </div>
      )}
    </div>
  );
}

// ─── Staff Search (handler assignment for admins) ────────────────────────────

function StaffSearch({
  value, staffName, onSelect, startOpen = false,
}: {
  value: string;
  staffName: string | null;
  onSelect: (email: string, name: string) => void;
  startOpen?: boolean;
}) {
  const [open,  setOpen]  = useState(startOpen);
  const [q,     setQ]     = useState('');
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    authedFetch('/api/staff?for=handler').then(r => r.json()).then(d => {
      setStaff((d.staff ?? []) as StaffProfile[]);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = q
    ? staff.filter(s =>
        (s.full_name ?? '').toLowerCase().includes(q.toLowerCase()) ||
        s.email.toLowerCase().includes(q.toLowerCase()))
    : staff;

  if (!open) {
    return (
      <button
        onClick={() => { setQ(''); setOpen(true); }}
        className="w-full flex items-center gap-2 px-2 py-1 rounded-lg bg-[#0f0f0f] border border-[#1e1e1e] hover:border-[#c9a84c44] transition-colors text-left"
      >
        {value ? (
          <>
            <div className="w-5 h-5 rounded-full bg-[#c9a84c22] border border-[#c9a84c44] flex items-center justify-center shrink-0">
              <span className="text-[8px] font-bold text-[#c9a84c]">S</span>
            </div>
            <span className="text-xs text-[#ccc] truncate">{staffName ?? value}</span>
          </>
        ) : (
          <span className="text-[11px] text-[#444]">Assign handler…</span>
        )}
      </button>
    );
  }

  return (
    <div ref={ref} className="border border-[#333] rounded-lg bg-[#0a0a0a] overflow-hidden">
      <input
        autoFocus
        value={q}
        onChange={e => setQ(e.target.value)}
        placeholder="Search administrators and superusers…"
        className="w-full px-3 py-2 bg-transparent text-xs text-[#e0e0e0] outline-none border-b border-[#1a1a1a] placeholder-[#444]"
      />
      <div className="max-h-32 overflow-y-auto">
        {filtered.length === 0 ? (
          <p className="text-[11px] text-[#444] px-3 py-2">No staff found</p>
        ) : filtered.map(s => (
          <button
            key={s.email}
            onClick={() => { onSelect(s.email, s.full_name ?? s.email); setOpen(false); setQ(''); }}
            className="w-full flex items-center gap-2 px-3 py-2 hover:bg-[#111] text-left transition-colors"
          >
            <div className="w-5 h-5 rounded-full bg-[#c9a84c22] border border-[#c9a84c44] flex items-center justify-center shrink-0">
              <span className="text-[8px] font-bold text-[#c9a84c]">S</span>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[#ccc] truncate">{s.full_name ?? s.email}{s.role && <span className="ml-1.5 text-[9px] uppercase tracking-wider text-[#c9a84c]">{ROLE_BADGE[s.role] ?? s.role}</span>}</p>
              <p className="text-[10px] text-[#555] truncate">{s.email}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── Unit Search (searchable relational picker for inquiries) ────────────────

function UnitSearch({
  value, onSelect,
}: {
  value: AssignedUnit | null;
  onSelect: (unit: AssignedUnit | null) => void;
}) {
  const [open,    setOpen]    = useState(false);
  const [q,       setQ]       = useState('');
  const [results, setResults] = useState<AssignedUnit[]>([]);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    if (!open) return;
    const term = q.trim();
    if (!term) { setResults([]); return; }

    const timer = setTimeout(async () => {
      setLoading(true);
      const { data } = await supabase
        .from('units')
        .select('id, unit_code, unit_no, property, smart_code')
        .or(`unit_no.ilike.%${term}%,unit_code.ilike.%${term}%,property.ilike.%${term}%,smart_code.ilike.%${term}%`)
        .eq('status', 'Available')
        .limit(10);
      setResults((data ?? []) as AssignedUnit[]);
      setLoading(false);
    }, 280);

    return () => clearTimeout(timer);
  }, [q, open]);

  return (
    <div ref={ref} className="relative">
      <div
        onClick={() => { setOpen(o => !o); setQ(''); setResults([]); }}
        className="w-full bg-[#1a1a1a] border border-[#2a2a2a] text-sm rounded-lg px-3 py-2.5 cursor-pointer flex items-center justify-between hover:border-[#3a3a3a] transition-colors"
      >
        <span className={value ? 'text-[#e0e0e0]' : 'text-[#555]'}>
          {value
            ? <><span className="font-mono text-[#c9a84c] mr-2">{value.smart_code ?? value.unit_code}</span>{value.unit_no} · {value.property}</>
            : 'Search by unit no., code or property…'}
        </span>
        <svg className="w-4 h-4 text-[#555] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
      </div>

      {open && (
        <div className="absolute z-50 w-full mt-1 bg-[#161616] border border-[#2a2a2a] rounded-xl shadow-2xl overflow-hidden">
          <div className="p-2 border-b border-[#1e1e1e]">
            <input
              autoFocus
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Type unit no., asset code or property…"
              className="w-full bg-[#1a1a1a] border border-[#2a2a2a] text-[#e0e0e0] text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-[#c9a84c]/60 placeholder-[#555]"
            />
          </div>
          <div className="max-h-52 overflow-y-auto">
            {loading ? (
              <div className="flex justify-center py-4">
                <span className="w-4 h-4 border-2 border-[#c9a84c] border-t-transparent rounded-full animate-spin" />
              </div>
            ) : results.length > 0 ? results.map(u => (
              <div
                key={u.id}
                onClick={() => { onSelect(u); setOpen(false); setQ(''); }}
                className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-[#1e1e1e] transition-colors"
              >
                <span className="font-mono text-xs text-[#c9a84c] shrink-0 w-20 truncate">{u.smart_code ?? u.unit_code}</span>
                <div className="min-w-0">
                  <p className="text-sm text-[#e0e0e0] truncate">{u.unit_no}</p>
                  <p className="text-[10px] text-[#555] truncate">{u.property}</p>
                </div>
              </div>
            )) : q.trim() ? (
              <p className="px-3 py-3 text-sm text-[#555] text-center">No available units found</p>
            ) : (
              <p className="px-3 py-3 text-sm text-[#555] text-center">Start typing to search…</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Unit row mapper (mirrors UnitsInventory mapping) ────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapDbRowToUnit(row: any): UnitListing {
  return {
    id:                  row.unit_code ?? '',
    uuid:                row.id        ?? '',
    realtorName:         row.realtor_name        ?? '',
    realtorMOCI:         row.realtor_moci         ?? '',
    property:            row.property             ?? '',
    unitNo:              row.unit_no              ?? '',
    zoneCode:            Number(row.zone_code)    || 0,
    zone:                row.zone                 ?? '',
    type:                (row.type                ?? 'Apartment') as UnitType,
    config:              row.config               ?? '',
    bathrooms:           Number(row.bathrooms)    || 0,
    parking:             row.parking              ?? false,
    amenities:           row.amenities            ?? [],
    viewTypes:           row.view_types           ?? [],
    kitchen:             (row.kitchen             ?? 'Open') as KitchenType,
    furnishing:          (row.furnishing          ?? 'Unfurnished') as Furnishing,
    listingType:         (row.listing_type        ?? 'Rent') as ListingType,
    status:              (row.status              ?? 'Available') as Status,
    rent:                Number(row.rent)         || 0,
    serviceCharges:      Number(row.service_charges) || 0,
    depositAmount:       Number(row.deposit_amount)  || 0,
    agencyFee:           Number(row.agency_fee)      || 0,
    kahramaaApplicable:  row.kahramaa_applicable   ?? true,
    kahramaaAmount:      Number(row.kahramaa_amount) || 2000,
    qatarCoolApplicable: row.qatar_cool_applicable ?? true,
    qatarCoolAmount:     Number(row.qatar_cool_amount) || 3000,
    marafeqApplicable:   row.marafeq_applicable    ?? true,
    marafeqAmount:       Number(row.marafeq_amount)   || 3000,
    mociContractStatus:  (row.moci_contract_status ?? '') as MociContractStatus,
    mociContractNumber:  row.moci_contract_number  ?? '',
    legalDuration:       row.legal_duration        ?? '',
    contractStartDate:   row.contract_start_date   ?? '',
    contractEndDate:     row.contract_end_date      ?? '',
    maintenanceNotes:    row.unit_operational?.[0]?.maintenance_notes ?? '',
    accessLockbox:       row.unit_operational?.[0]?.access_lockbox    ?? '',
    assetHistoryLinks:   row.asset_history_links   ?? [],
    locationMapUrl:      row.location_map_url       ?? '',
    mediaUrl:            row.media_url              ?? '',
    listedDate:          row.listed_date            ?? '',
    lastUpdated:         row.updated_at             ?? '',
    smartCode:           row.smart_code              ?? undefined,
  };
}

// ─── AI Extract Panel ─────────────────────────────────────────────────────────

function AIExtractPanel({ onExtract }: { onExtract: (data: Record<string, string>) => void }) {
  const [mode,         setMode]         = useState<'text' | 'image'>('text');
  const [text,         setText]         = useState('');
  const [imageFile,    setImageFile]    = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [loading,      setLoading]      = useState(false);
  const [error,        setError]        = useState<string | null>(null);
  const [fieldCount,   setFieldCount]   = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file?.type.startsWith('image/')) {
      setImageFile(file);
      setImagePreview(URL.createObjectURL(file));
      setFieldCount(null);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setImageFile(file);
      setImagePreview(URL.createObjectURL(file));
      setFieldCount(null);
    }
  };

  const handleExtract = async () => {
    setLoading(true);
    setError(null);
    setFieldCount(null);
    try {
      let res: Response;
      if (mode === 'text') {
        res = await authedFetch('/api/inquiries/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        });
      } else {
        if (!imageFile) { setError('Please select an image first.'); setLoading(false); return; }
        const form = new FormData();
        form.append('image', imageFile);
        res = await authedFetch('/api/inquiries/extract', { method: 'POST', body: form });
      }
      const data = await res.json();
      if (!res.ok || data.error) { setError(data.error ?? 'Extraction failed'); return; }
      const count = Object.keys(data.extracted ?? {}).length;
      setFieldCount(count);
      onExtract(data.extracted ?? {});
    } catch {
      setError('Network error — check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const canExtract = mode === 'text' ? text.trim().length > 0 : imageFile !== null;

  return (
    <div className="mb-5 border border-[#1e3a2a] bg-[#080f0a] rounded-xl overflow-hidden">
      {/* Panel header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1e3a2a]">
        <div className="flex items-center gap-2">
          <svg viewBox="0 0 24 24" fill="none" stroke="#4ade80" strokeWidth={2} className="w-3.5 h-3.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
          <span className="text-xs font-bold text-[#4ade80]">AI Extract</span>
          <span className="text-[9px] text-[#2a5a3a] bg-[#122018] border border-[#1e3a2a] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wide">Beta</span>
        </div>
        <div className="flex bg-[#111] border border-[#222] rounded-lg overflow-hidden text-[11px]">
          {(['text', 'image'] as const).map(m => (
            <button key={m} onClick={() => setMode(m)}
              className={`px-3 py-1.5 font-semibold capitalize transition-colors ${mode === m ? 'bg-[#4ade80] text-[#0a0a0a]' : 'text-[#555] hover:text-[#aaa]'}`}>
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Panel body */}
      <div className="p-4 space-y-3">
        {mode === 'text' ? (
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder="Paste WhatsApp conversation or client message here…"
            rows={4}
            className="w-full bg-[#0d0d0d] border border-[#2a2a2a] text-[#e0e0e0] text-sm rounded-lg px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-[#4ade8066] placeholder-[#383838] resize-none"
          />
        ) : (
          <div>
            <div
              onDragOver={e => e.preventDefault()}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-[#2a2a2a] rounded-xl p-6 text-center cursor-pointer hover:border-[#4ade8044] hover:bg-[#0d1a0f] transition-colors"
            >
              {imagePreview ? (
                <img src={imagePreview} alt="Preview" className="max-h-28 mx-auto rounded-lg object-contain" />
              ) : (
                <>
                  <svg viewBox="0 0 24 24" fill="none" stroke="#3a5a48" strokeWidth={1.5} className="w-8 h-8 mx-auto mb-2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 16M14 8h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <p className="text-xs text-[#555]">Drag & drop screenshot or click to browse</p>
                  <p className="text-[10px] text-[#333] mt-0.5">PNG · JPG · WEBP</p>
                </>
              )}
            </div>
            <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileSelect} className="hidden" />
            {imageFile && (
              <button onClick={() => { setImageFile(null); setImagePreview(null); setFieldCount(null); }}
                className="mt-1.5 text-[10px] text-[#555] hover:text-[#f87171] transition-colors">
                Remove image
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0">
            {error    && <p className="text-xs text-[#f87171] truncate">{error}</p>}
            {!error && fieldCount !== null && (
              <p className="text-xs text-[#4ade80]">
                {fieldCount} field{fieldCount !== 1 ? 's' : ''} extracted — review below before saving
              </p>
            )}
          </div>
          <button
            onClick={handleExtract}
            disabled={loading || !canExtract}
            className="flex items-center gap-1.5 px-4 py-2 bg-[#4ade80] text-[#0a0a0a] text-xs font-bold rounded-lg hover:bg-[#22c55e] disabled:opacity-40 transition-colors shrink-0"
          >
            {loading ? (
              <>
                <span className="w-3 h-3 border-2 border-[#0a0a0a] border-t-transparent rounded-full animate-spin" />
                Extracting…
              </>
            ) : (
              <>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} className="w-3 h-3">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                Extract & Fill
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Inquiry Form ─────────────────────────────────────────────────────────────

function FieldWrapper({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
  return (
    <div>
      <label className="block text-xs text-[#888] mb-1">{label}{required && <span className="text-rose-400 ml-0.5">*</span>}</label>
      {children}
    </div>
  );
}

const INP_CLS = "w-full bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-[#f43f5e] placeholder-[#444]";
const SEL_CLS = `${INP_CLS} cursor-pointer`;

const EMPTY_FORM = {
  client_name: '', client_phone: '', client_email: '', client_nationality: '',
  source: '', listing_type: 'Rent', property_type: '', config: '',
  bathrooms_min: '', budget_min: '', budget_max: '', size: '',
  preferred_zones: '', furnishing: '',
  follow_up_date: '', move_in_date: '', bills_included: '', notes: '',
};

// ── Zone multi-select ─────────────────────────────────────────────────────────

function ZoneMultiSelect({ value, onChange }: {
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [allZones, setAllZones] = useState<string[]>([]);
  const [query,    setQuery]    = useState('');
  const [open,     setOpen]     = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef    = useRef<HTMLInputElement>(null);

  useEffect(() => {
    authedFetch('/api/zones').then(r => r.json()).then(d => {
      const names: string[] = (d.zones ?? []).map((z: { district_name: string }) => z.district_name);
      // Deduplicate — DB has multiple zone rows sharing the same district_name
      setAllZones(Array.from(new Set(names)).sort());
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const openDropdown = () => {
    setOpen(true);
    setTimeout(() => searchRef.current?.focus(), 0);
  };

  const toggle = (zone: string) => {
    onChange(value.includes(zone) ? value.filter(z => z !== zone) : [...value, zone]);
  };

  const filtered = allZones.filter(z =>
    !value.includes(z) && z.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div ref={containerRef} className="relative">
      {/* Selected chips */}
      <div
        className="min-h-[38px] flex flex-wrap gap-1.5 bg-[#111] border border-[#2a2a2a] rounded-lg px-2.5 py-1.5 cursor-pointer"
        onClick={openDropdown}
      >
        {value.length === 0 && (
          <span className="text-[#444] text-sm self-center">Select zones…</span>
        )}
        {value.map(z => (
          <span key={z} className="inline-flex items-center gap-1 bg-[#0d2137] text-[#38bdf8] border border-[#1a4a6b] text-xs rounded-md px-2 py-0.5">
            {z}
            <button
              type="button"
              onClick={e => { e.stopPropagation(); toggle(z); }}
              className="text-[#38bdf8] hover:text-white transition-colors leading-none"
            >×</button>
          </span>
        ))}
      </div>
      {/* Dropdown — search input at top, list below */}
      {open && (
        <div className="absolute z-50 mt-1 w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-lg shadow-2xl">
          <div className="p-2 border-b border-[#2a2a2a]">
            <input
              ref={searchRef}
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Type to filter zones…"
              className="w-full bg-[#111] border border-[#333] rounded-md px-3 py-1.5 text-sm text-[#e0e0e0] outline-none placeholder-[#444] focus:border-[#38bdf8] transition-colors"
            />
          </div>
          <div className="max-h-44 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-sm text-[#555]">No zones found</div>
            ) : filtered.map(z => (
              <button
                key={z}
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => toggle(z)}
                className="w-full text-left px-3 py-2 text-sm text-[#ccc] hover:bg-[#252525] hover:text-white transition-colors"
              >
                {z}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Phone format: +[country code] [contact number], e.g. +974 1234 5678
// Country code: 1–4 digits. Contact number: 4–14 digits (spaces allowed within).
const PHONE_RE = /^\+\d{1,4}\s[\d\s]{4,14}$/;

function formatPhoneInput(raw: string): string {
  // Strip everything except digits, +, spaces
  let v = raw.replace(/[^\d+\s]/g, '');
  // Auto-prepend + if user started with digits
  if (v.length > 0 && v[0] !== '+') v = '+' + v;
  // Collapse multiple spaces
  v = v.replace(/\s{2,}/g, ' ');
  return v;
}

function InquiryForm({ onSave, onCancel, initial, formError, mergeFields, mergeRevision }: {
  onSave: (data: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
  initial?: Partial<typeof EMPTY_FORM>;
  formError?: string | null;
  mergeFields?: Record<string, string>;
  mergeRevision?: number;
}) {
  const [form, setForm]       = useState({ ...EMPTY_FORM, ...initial });
  const [saving, setSaving]   = useState(false);
  const [phoneErr, setPhoneErr] = useState('');
  const [selectedZones, setSelectedZones] = useState<string[]>(
    initial?.preferred_zones
      ? initial.preferred_zones.split(',').map(z => z.trim()).filter(Boolean)
      : []
  );
  const prevRevision = useRef<number | undefined>(mergeRevision);

  useEffect(() => {
    if (mergeRevision !== undefined && mergeRevision !== prevRevision.current && mergeFields) {
      prevRevision.current = mergeRevision;
      setForm(p => ({ ...p, ...mergeFields }));
    }
  }, [mergeRevision, mergeFields]);

  const set = (k: string, v: string) => setForm(p => ({ ...p, [k]: v }));

  const handlePhoneChange = (raw: string) => {
    const formatted = formatPhoneInput(raw);
    set('client_phone', formatted);
    if (phoneErr && PHONE_RE.test(formatted.trim())) setPhoneErr('');
  };

  const validatePhone = () => {
    const v = form.client_phone.trim();
    if (!v) { setPhoneErr('Phone is required.'); return false; }
    if (!PHONE_RE.test(v)) {
      setPhoneErr('Use format: +[country code] [number] — e.g. +974 1234 5678');
      return false;
    }
    setPhoneErr('');
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validatePhone()) return;
    // Belt-and-suspenders: verify all required fields before saving
    if (!form.client_name.trim() || !form.property_type || !form.config.trim() || !form.budget_min || !form.budget_max) {
      return;
    }
    setSaving(true);
    const payload: Record<string, unknown> = {
      client_name:        form.client_name.trim(),
      client_phone:       form.client_phone        || null,
      client_email:       form.client_email        || null,
      client_nationality: form.client_nationality  || null,
      source:             form.source              || null,
      listing_type:       form.listing_type        || null,
      property_type:      form.property_type       || null,
      config:             form.config              || null,
      bathrooms_min:      form.bathrooms_min  ? Number(form.bathrooms_min)  : null,
      budget_min:         form.budget_min     ? Number(form.budget_min)     : null,
      budget_max:         form.budget_max     ? Number(form.budget_max)     : null,
      preferred_zones:    selectedZones,
      furnishing:         form.furnishing          || null,
      follow_up_date:     form.follow_up_date      || null,
      move_in_date:       form.move_in_date        || null,
      bills_included:     form.bills_included      || null,
      size:               form.size ? Number(form.size) : null,
      notes:              form.notes               || null,
      // assigned_agent is not collected here; set by admin after matching
    };
    await onSave(payload);
    setSaving(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="grid grid-cols-2 gap-4">
        <FieldWrapper label="Client Name" required>
          <input required value={form.client_name} onChange={e => set('client_name', e.target.value)} className={INP_CLS} placeholder="Full name" />
        </FieldWrapper>
        <FieldWrapper label="Phone" required>
          <input
            required
            type="tel"
            value={form.client_phone}
            onChange={e => handlePhoneChange(e.target.value)}
            onBlur={validatePhone}
            className={`${INP_CLS} ${phoneErr ? 'border-rose-500 focus:ring-rose-500' : ''}`}
            placeholder="+974 1234 5678"
            inputMode="tel"
          />
          {phoneErr && (
            <p className="mt-1 text-[10px] text-rose-400 flex items-center gap-1">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3 h-3 shrink-0">
                <circle cx="12" cy="12" r="10"/><path strokeLinecap="round" d="M12 8v4M12 16h.01"/>
              </svg>
              {phoneErr}
            </p>
          )}
        </FieldWrapper>
        <FieldWrapper label="Email">
          <input type="email" value={form.client_email} onChange={e => set('client_email', e.target.value)} className={INP_CLS} placeholder="email@example.com" />
        </FieldWrapper>
        <FieldWrapper label="Nationality">
          <input value={form.client_nationality} onChange={e => set('client_nationality', e.target.value)} className={INP_CLS} placeholder="e.g. Qatari" />
        </FieldWrapper>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <FieldWrapper label="Source">
          <select value={form.source} onChange={e => set('source', e.target.value)} className={SEL_CLS}>
            <option value="">Select source</option>
            {SOURCES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </FieldWrapper>
        <FieldWrapper label="Listing Type">
          <select value={form.listing_type} onChange={e => set('listing_type', e.target.value)} className={SEL_CLS}>
            <option value="Rent">Rent</option>
            <option value="Sale">Sale</option>
            <option value="Buy">Buy</option>
          </select>
        </FieldWrapper>
      </div>

      <div className="border-t border-[#1e1e1e] pt-4">
        <p className="text-xs font-semibold text-[#666] uppercase tracking-wider mb-3">Requirements</p>
        <div className="grid grid-cols-2 gap-4">
          <FieldWrapper label="Property Type" required>
            <select required value={form.property_type} onChange={e => set('property_type', e.target.value)} className={SEL_CLS}>
              <option value="">Select type</option>
              {PROPERTY_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </FieldWrapper>
          <FieldWrapper label="Configuration" required>
            <input required value={form.config} onChange={e => set('config', e.target.value)} className={INP_CLS} placeholder="e.g. 2 BHK, Studio" />
          </FieldWrapper>
          <FieldWrapper label="Min Bathrooms">
            <input type="number" min={0} value={form.bathrooms_min} onChange={e => set('bathrooms_min', e.target.value)} className={INP_CLS} placeholder="e.g. 2" />
          </FieldWrapper>
          <FieldWrapper label="Furnishing">
            <select value={form.furnishing} onChange={e => set('furnishing', e.target.value)} className={SEL_CLS}>
              <option value="">Any</option>
              {FURNISHING_OPTS.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
          </FieldWrapper>
          <FieldWrapper label="Budget Min (QAR)" required>
            <input required type="number" min={0} value={form.budget_min} onChange={e => set('budget_min', e.target.value)} className={INP_CLS} placeholder="e.g. 5000" />
          </FieldWrapper>
          <FieldWrapper label="Budget Max (QAR)" required>
            <input required type="number" min={0} value={form.budget_max} onChange={e => set('budget_max', e.target.value)} className={INP_CLS} placeholder="e.g. 8000" />
          </FieldWrapper>
          <FieldWrapper label="Size (sqm)">
            <input type="number" min={0} value={form.size} onChange={e => set('size', e.target.value)} className={INP_CLS} placeholder="e.g. 120" />
          </FieldWrapper>
          <FieldWrapper label="Bills">
            <select value={form.bills_included} onChange={e => set('bills_included', e.target.value)} className={SEL_CLS}>
              <option value="">Any</option>
              <option value="Including">Including</option>
              <option value="Excluding">Excluding</option>
              <option value="Negotiable">Negotiable</option>
            </select>
          </FieldWrapper>
        </div>
        <div className="mt-4">
          <FieldWrapper label="Preferred Zones">
            <ZoneMultiSelect value={selectedZones} onChange={setSelectedZones} />
          </FieldWrapper>
        </div>
      </div>

      <div className="border-t border-[#1e1e1e] pt-4">
        <p className="text-xs font-semibold text-[#666] uppercase tracking-wider mb-3">Scheduling</p>
        <div className="grid grid-cols-2 gap-4">
          <FieldWrapper label="Follow-up Date">
            <input type="date" value={form.follow_up_date} onChange={e => set('follow_up_date', e.target.value)} className={INP_CLS} />
          </FieldWrapper>
          <FieldWrapper label="Move-in Date">
            <input type="date" value={form.move_in_date} onChange={e => set('move_in_date', e.target.value)} className={INP_CLS} />
          </FieldWrapper>
        </div>
        <div className="mt-4">
          <FieldWrapper label="Notes">
            <textarea rows={3} value={form.notes} onChange={e => set('notes', e.target.value)} className={`${INP_CLS} resize-none`} placeholder="Additional notes..." />
          </FieldWrapper>
        </div>
      </div>

      {/* Agent assignment happens post-matching — a note to set expectations */}
      <p className="text-[11px] text-[#444] border border-[#1e1e1e] rounded-lg px-3 py-2">
        Agent assignment is available in the inquiry drawer after a property match is confirmed.
      </p>

      {formError && (
        <div className="px-3 py-2 rounded-lg bg-[#f43f5e15] border border-[#f43f5e44] text-xs text-[#f87171]">
          {formError}
        </div>
      )}

      <div className="flex justify-end gap-3 pt-2">
        <button type="button" onClick={onCancel} className="px-4 py-2 text-sm text-[#888] hover:text-[#ccc] transition-colors">Cancel</button>
        <button type="submit" disabled={saving} className="px-5 py-2 bg-[#f43f5e] text-white text-sm font-semibold rounded-lg hover:bg-[#e11d48] disabled:opacity-40 transition-colors">
          {saving ? 'Saving…' : 'Save Inquiry'}
        </button>
      </div>
    </form>
  );
}

// ─── Unit Diary / Activity Ledger ────────────────────────────────────────────

interface UnitLogEntry {
  id: string;
  unit_code?: string;
  smart_code?: string | null;
  author_name: string;
  pipeline_stage: string;
  note: string;
  created_at: string;
}

function UnitDiary({
  unitCode, leadId, pipelineStage, authFetch,
}: {
  unitCode: string;
  leadId: string;
  pipelineStage: string;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
}) {
  const [open,    setOpen]    = useState(false);
  const [logs,    setLogs]    = useState<UnitLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [note,    setNote]    = useState('');
  const [saving,  setSaving]  = useState(false);
  const [err,     setErr]     = useState<string | null>(null);
  const loadedRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const res  = await authFetch(
        `/api/synergy/unit-logs?unit_code=${encodeURIComponent(unitCode)}&lead_id=${encodeURIComponent(leadId)}`,
      );
      const data = await res.json();
      setLogs(data.logs ?? []);
    } catch {
      setErr('Failed to load diary.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpen = () => {
    setOpen(o => !o);
    if (!loadedRef.current) {
      loadedRef.current = true;
      loadLogs();
    }
  };

  const handleSave = async () => {
    if (!note.trim()) return;
    setSaving(true);
    setErr(null);
    try {
      const res  = await authFetch('/api/synergy/unit-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unit_code: unitCode, lead_id: leadId, pipeline_stage: pipelineStage, note: note.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Save failed');
      setLogs(prev => [...prev, data.log]);
      setNote('');
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res  = await authFetch(`/api/synergy/unit-logs?id=${id}`, { method: 'DELETE' });
    if (res.ok) setLogs(prev => prev.filter(l => l.id !== id));
  };

  function fmtTs(iso: string) {
    const d = new Date(iso);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${dd}${mm} ${hh}:${mi}`;
  }

  const autoResize = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setNote(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  return (
    <div>
      {/* Diary trigger icon */}
      <button
        onClick={handleOpen}
        title={`Unit Diary — ${unitCode} / ${leadId}`}
        className={`p-1.5 rounded-lg transition-colors ${
          open
            ? 'text-[#c9a84c] bg-[#c9a84c15] border border-[#c9a84c44]'
            : 'text-[#444] hover:text-[#c9a84c] hover:bg-[#c9a84c10]'
        } ${logs.length > 0 && !open ? 'text-[#c9a84c88]' : ''}`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="w-3.5 h-3.5">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
        </svg>
      </button>

      {/* Collapsible diary drawer */}
      {open && (
        <div className="mt-2.5 border border-[#c9a84c22] rounded-xl overflow-hidden bg-[#0d0b06]">
          {/* Drawer header */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-[#1a1500] bg-[#0f0d08]">
            <div className="flex items-center gap-2">
              <svg viewBox="0 0 24 24" fill="none" stroke="#c9a84c" strokeWidth={1.75} className="w-3 h-3 shrink-0">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
              </svg>
              <span className="text-[10px] font-bold text-[#c9a84c] uppercase tracking-wider">Unit Diary</span>
              <span className="font-mono text-[9px] text-[#6a5a2a] bg-[#1a1500] px-1.5 py-0.5 rounded">{unitCode}</span>
            </div>
            <span className="text-[9px] font-semibold text-[#6a5a2a] uppercase tracking-wide border border-[#2a1f00] px-1.5 py-0.5 rounded-full">
              {pipelineStage}
            </span>
          </div>

          {/* Log entries */}
          <div className="max-h-48 overflow-y-auto px-3 py-2 space-y-2">
            {loading && (
              <div className="flex justify-center py-4">
                <span className="w-3.5 h-3.5 border border-[#c9a84c] border-t-transparent rounded-full animate-spin" />
              </div>
            )}
            {!loading && logs.length === 0 && (
              <p className="text-[11px] text-[#3a3020] text-center py-3 italic">No entries yet — add the first note below.</p>
            )}
            {logs.map(log => (
              <div key={log.id} className="group flex gap-2.5 items-start">
                <div className="w-1.5 h-1.5 rounded-full bg-[#c9a84c44] mt-1.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] text-[#c8b878] leading-snug break-words">{log.note}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[9px] font-mono text-[#4a3a18]">{fmtTs(log.created_at)}</span>
                    <span className="text-[9px] text-[#3a3020]">{log.author_name}</span>
                    <span className="text-[9px] text-[#2a2010] border border-[#2a1f00] px-1 rounded">{log.pipeline_stage}</span>
                  </div>
                </div>
                <button
                  onClick={() => handleDelete(log.id)}
                  title="Delete entry"
                  className="opacity-0 group-hover:opacity-100 text-[#4a3a18] hover:text-[#f87171] transition-all p-0.5 shrink-0"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3 h-3">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}
          </div>

          {/* New entry composer */}
          <div className="border-t border-[#1a1500] px-3 py-2.5 bg-[#0b0900]">
            {err && <p className="text-[10px] text-[#f87171] mb-1.5">{err}</p>}
            <div className="flex gap-2 items-end">
              <textarea
                ref={textareaRef}
                value={note}
                onChange={autoResize}
                onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleSave(); }}
                placeholder="Log observation, viewing outcome, negotiation note…"
                rows={1}
                className="flex-1 bg-[#0f0d08] border border-[#2a1f00] text-[#c8b878] text-[11px] rounded-lg px-2.5 py-2 placeholder-[#3a2f10] focus:outline-none focus:border-[#c9a84c44] resize-none leading-snug"
              />
              <button
                onClick={handleSave}
                disabled={saving || !note.trim()}
                title="Save note (Ctrl+Enter)"
                className="flex items-center gap-1 px-2.5 py-2 bg-[#c9a84c] hover:bg-[#dfc070] disabled:opacity-40 disabled:cursor-not-allowed text-[#0a0800] text-[10px] font-bold rounded-lg transition-colors shrink-0"
              >
                {saving
                  ? <span className="w-3 h-3 border-2 border-[#0a0800] border-t-transparent rounded-full animate-spin" />
                  : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>
                }
              </button>
            </div>
            <p className="text-[9px] text-[#3a2f10] mt-1">Ctrl+Enter to save</p>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Stage Transition Modal ───────────────────────────────────────────────────

function StageTransitionModal({
  inquiryId, fromStatus, toStatus, onConfirm, onCancel,
}: {
  inquiryId: string;
  fromStatus: string;
  toStatus: string;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}) {
  type UnitCard = { unit_code: string; smart_code?: string | null; snap: InquiryMatch['unit_snapshot'] };
  const [units,   setUnits]   = useState<UnitCard[]>([]);
  const [notes,   setNotes]   = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState(false);
  const [err,     setErr]     = useState<string | null>(null);

  useEffect(() => {
    authedFetch(`/api/inquiries/${inquiryId}/match`)
      .then(r => r.json())
      .then(d => {
        const cards: UnitCard[] = (d.matches ?? [])
          .filter((m: InquiryMatch) => m.unit_code)
          .map((m: InquiryMatch) => ({
            unit_code:  m.unit_code!,
            smart_code: m.unit_snapshot?.smart_code ?? null,
            snap:       m.unit_snapshot,
          }));
        setUnits(cards);
      })
      .finally(() => setLoading(false));
  }, [inquiryId]);

  const handleConfirm = async () => {
    setSaving(true);
    setErr(null);
    try {
      for (const unit of units) {
        const note = (notes[unit.unit_code] ?? '').trim();
        if (!note) continue;
        await authedFetch('/api/synergy/unit-logs', {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            unit_code:      unit.unit_code,
            lead_id:        inquiryId,
            pipeline_stage: toStatus,
            smart_code:     unit.smart_code ?? null,
            note,
          }),
        });
      }
      await onConfirm();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save');
      setSaving(false);
    }
  };

  const from = STATUS_META[fromStatus]?.label ?? fromStatus;
  const to   = STATUS_META[toStatus]?.label   ?? toStatus;
  const toColor = STATUS_META[toStatus]?.color ?? '#e0e0e0';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={saving ? undefined : onCancel} />
      <div className="relative w-full max-w-md bg-[#111] border border-[#2a2a2a] rounded-2xl shadow-2xl flex flex-col max-h-[80vh]">

        {/* Header */}
        <div className="px-5 py-4 border-b border-[#1e1e1e] shrink-0">
          <p className="text-[10px] text-[#555] uppercase tracking-wider mb-1">Stage Transition</p>
          <h3 className="text-sm font-semibold text-[#e0e0e0]">
            <span className="text-[#f43f5e]">{from}</span>
            <span className="text-[#555] mx-2">→</span>
            <span style={{ color: toColor }}>{to}</span>
          </h3>
          <p className="text-xs text-[#666] mt-1.5">Log observations against matched units before confirming the stage change.</p>
        </div>

        {/* Unit cards */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <div className="w-6 h-6 border-2 border-[#c9a84c] border-t-transparent rounded-full animate-spin" />
            </div>
          ) : units.length === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="text-sm text-[#555]">No matched units.</p>
              <p className="text-xs text-[#444]">Stage will advance without a diary entry.</p>
            </div>
          ) : (
            units.map(unit => (
              <div key={unit.unit_code} className="bg-[#0d0d0d] border border-[#1e1e1e] rounded-xl p-3">
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-[#c9a84c]">{unit.unit_code}</span>
                    {unit.smart_code && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#c9a84c12] text-[#c9a84c88] border border-[#c9a84c22]">{unit.smart_code}</span>
                    )}
                  </div>
                  {unit.snap?.rent != null && (
                    <span className="text-xs text-[#c9a84c]">QAR {fmt(unit.snap.rent)}</span>
                  )}
                </div>
                {unit.snap && (
                  <p className="text-[10px] text-[#555] mb-2">{[unit.snap.zone, unit.snap.config].filter(Boolean).join(' · ')}</p>
                )}
                <textarea
                  value={notes[unit.unit_code] ?? ''}
                  onChange={e => setNotes(prev => ({ ...prev, [unit.unit_code]: e.target.value }))}
                  placeholder="Log observation, viewing outcome, negotiation note…"
                  rows={2}
                  className="w-full bg-[#0f0d08] border border-[#2a1f00] text-[#c8b878] text-[11px] rounded-lg px-2.5 py-2 placeholder-[#3a2f10] focus:outline-none focus:border-[#c9a84c44] resize-none leading-snug"
                />
              </div>
            ))
          )}
          {err && <p className="text-xs text-[#f87171] mt-1">{err}</p>}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-[#1e1e1e] flex gap-3 justify-end shrink-0">
          <button onClick={onCancel} disabled={saving}
            className="px-4 py-2 text-xs text-[#555] hover:text-[#ccc] transition-colors disabled:opacity-40">
            Cancel
          </button>
          <button onClick={handleConfirm} disabled={saving}
            className="px-5 py-2 bg-[#f43f5e] hover:bg-[#e11d48] disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors">
            {saving ? 'Saving…' : `Confirm → ${to}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Matching Units Grid ───────────────────────────────────────────────────────

const SCORE_THRESHOLD_ACTIONS  = 50;   // "View Details" deep-link
const SCORE_THRESHOLD_PREMIUM  = 80;   // Full sharing suite

function MatchingGrid({ inquiryId, clientEmail, pipelineStage, stale, onRerun }: {
  inquiryId:      string;
  clientEmail?:   string;
  pipelineStage?: string;
  stale?:         boolean;
  onRerun?:       () => void;
}) {
  const { role: userRole, can } = useAuth();
  const extRole     = userRole ?? 'staff';
  const isExt       = ['agent','broker','third_party'].includes(extRole);
  const isTP        = extRole === 'third_party';
  const canRerun    = can('synergy.rerun');
  const canReasons  = can('synergy.reasons');
  const canUnitCode = can('synergy.unit_code');

  const [matches,     setMatches]     = useState<InquiryMatch[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [running,     setRunning]     = useState(false);
  const [filter,      setFilter]      = useState<'all' | 1 | 2 | 3>('all');
  const [viewMode,    setViewMode]    = useState<'card' | 'table'>('card');
  const [previewUnit, setPreviewUnit] = useState<UnitListing | null>(null);
  const [fetchingId,  setFetchingId]  = useState<string | null>(null);

  const unitCache = useRef<Map<string, UnitListing>>(new Map());

  // Authenticated fetch — injects the Supabase session Bearer token on every API call
  const authFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    const { data: { session } } = await supabase.auth.getSession();
    const headers = new Headers(init.headers ?? {});
    if (session?.access_token) headers.set('Authorization', `Bearer ${session.access_token}`);
    headers.set('Content-Type', (init.headers as Record<string, string>)?.['Content-Type'] ?? 'application/json');
    return fetch(url, { ...init, headers });
  }, []);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    const res  = await authFetch(`/api/inquiries/${inquiryId}/match`);
    const data = await res.json();
    setMatches(data.matches ?? []);
    setLoading(false);
  }, [inquiryId, authFetch]);

  useEffect(() => { loadMatches(); }, [loadMatches]);

  const rerun = async () => {
    setRunning(true);
    await authFetch(`/api/inquiries/${inquiryId}/match`, { method: 'POST' });
    await loadMatches();
    setRunning(false);
    onRerun?.();
  };

  const toggleShortlist = async (match: InquiryMatch) => {
    const res  = await authFetch(`/api/inquiries/${inquiryId}/shortlist`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matchId: match.id, shortlisted: !match.is_shortlisted }),
    });
    const data = await res.json();
    if (data.match) {
      setMatches(prev => prev.map(m => m.id === match.id ? { ...m, is_shortlisted: data.match.is_shortlisted } : m));
    }
  };

  // Fetch full unit from DB, cache by unitId to avoid repeat fetches
  const fetchUnit = useCallback(async (unitId: string): Promise<UnitListing | null> => {
    if (unitCache.current.has(unitId)) return unitCache.current.get(unitId)!;
    setFetchingId(unitId);
    const { data, error } = await supabase
      .from('units')
      .select('*, unit_operational (maintenance_notes, access_lockbox)')
      .eq('id', unitId)
      .single();
    setFetchingId(null);
    if (error || !data) return null;
    const unit = mapDbRowToUnit(data);
    unitCache.current.set(unitId, unit);
    return unit;
  }, []);

  const handleViewDetails = async (unitId: string | null) => {
    if (!unitId) return;
    const unit = await fetchUnit(unitId);
    if (unit) setPreviewUnit(unit);
  };

  const handleWhatsApp = async (unitId: string | null) => {
    if (!unitId) return;
    const unit = await fetchUnit(unitId);
    if (!unit) return;
    window.open(`https://wa.me/?text=${encodeURIComponent(generatePublicShareText(unit))}`, '_blank');
  };

  const handlePdf = (unitId: string | null) => {
    if (!unitId) return;
    window.open(`/report/${unitId}`, '_blank');
  };

  const handleEmail = async (unitId: string | null) => {
    if (!unitId) return;
    const unit = await fetchUnit(unitId);
    if (!unit) return;
    const subject = unit.smartCode
      ? encodeURIComponent(`Match Found — ${unit.smartCode} · Privé Group Real Estate`)
      : encodeURIComponent(`Property Details: ${unit.property} – Unit ${unit.unitNo}`);
    const body = encodeURIComponent(generatePublicShareText(unit));
    window.open(`mailto:?subject=${subject}&body=${body}`);
  };

  const visible    = filter === 'all' ? matches : matches.filter(m => m.match_tier === filter);
  const shortlisted = matches.filter(m => m.is_shortlisted).length;
  const tier1      = matches.filter(m => m.match_tier === 1).length;
  const tier2      = matches.filter(m => m.match_tier === 2).length;
  const tier3      = matches.filter(m => m.match_tier === 3).length;

  return (
    <>
    <style>{`
      /* ── Primary flash: score ≥ 70% — amber/gold pulse ── */
      @keyframes score-flash {
        0%, 100% { border-color: #c9a84c44; box-shadow: 0 0 0px  #c9a84c00; }
        50%       { border-color: #c9a84ccc; box-shadow: 0 0 14px #c9a84c55; }
      }
      .score-flash { animation: score-flash 2.2s ease-in-out infinite; }

      /* ── Criteria flash: config + budget both matched — emerald pulse ── */
      @keyframes criteria-flash {
        0%, 100% { border-color: #10b98144; box-shadow: 0 0 0px  #10b98100; }
        50%       { border-color: #10b981cc; box-shadow: 0 0 14px #10b98155; }
      }
      .criteria-flash { animation: criteria-flash 2.8s ease-in-out infinite; }

      /* ── Dual flash: score ≥ 70% AND config + budget matched — alternates ── */
      @keyframes dual-flash {
        0%   { border-color: #c9a84c66; box-shadow: 0 0 12px #c9a84c44; }
        45%  { border-color: #10b98166; box-shadow: 0 0 12px #10b98144; }
        50%  { border-color: #10b981cc; box-shadow: 0 0 20px #10b98166; }
        95%  { border-color: #c9a84ccc; box-shadow: 0 0 20px #c9a84c66; }
        100% { border-color: #c9a84c66; box-shadow: 0 0 12px #c9a84c44; }
      }
      .dual-flash { animation: dual-flash 3.6s ease-in-out infinite; }

      /* ── Legacy: premium at > 80 — kept for the action row trigger ── */
      @keyframes premium-flash {
        0%, 100% { border-color: #c9a84c55; box-shadow: 0 0 0px #c9a84c00; }
        50%       { border-color: #c9a84c;   box-shadow: 0 0 10px #c9a84c66; }
      }
      .premium-tile { animation: premium-flash 2s ease-in-out infinite; }
    `}</style>
    <div className="flex flex-col h-full">
      {/* Grid header */}
      {/* ── Single-line header: label · tier counts · divider · filters · re-run ── */}
      <div className="flex items-center gap-2 mb-4 min-w-0">
        {/* Label — fixed, never shrinks */}
        <h3 className="text-sm font-semibold text-[#e0e0e0] whitespace-nowrap shrink-0">Matching Units</h3>

        {/* Divider */}
        <span className="w-px h-3.5 bg-[#2a2a2a] shrink-0" />

        {/* Tier count badges */}
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#4ade8022] text-[#4ade80] border border-[#4ade8044] whitespace-nowrap">T1 = &quot;{tier1}&quot;</span>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#fbbf2422] text-[#fbbf24] border border-[#fbbf2444] whitespace-nowrap">T2 = &quot;{tier2}&quot;</span>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#94a3b822] text-[#94a3b8] border border-[#94a3b844] whitespace-nowrap">T3 = &quot;{tier3}&quot;</span>
          {shortlisted > 0 && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#f43f5e22] text-[#f43f5e] border border-[#f43f5e44] whitespace-nowrap">⭐ {shortlisted}</span>
          )}
        </div>

        {/* Spacer pushes controls to the right */}
        <div className="flex-1 min-w-0" />

        {/* Filter tabs */}
        <div className="flex items-center bg-[#111] border border-[#222] rounded-lg overflow-hidden text-xs shrink-0">
          {(['all', 1, 2, 3] as const).map(t => (
            <button key={t} onClick={() => setFilter(t)}
              className={`px-2.5 py-1.5 font-medium transition-colors ${filter === t ? 'bg-[#f43f5e] text-white' : 'text-[#666] hover:text-[#ccc]'}`}>
              {t === 'all' ? 'All' : `T${t}`}
            </button>
          ))}
        </div>

        {/* View toggle: Card / Table */}
        <div className="flex items-center bg-[#111] border border-[#222] rounded-lg overflow-hidden shrink-0">
          <button onClick={() => setViewMode('card')} title="Card View"
            className={`p-1.5 transition-colors ${viewMode === 'card' ? 'bg-[#c9a84c22] text-[#c9a84c]' : 'text-[#555] hover:text-[#aaa]'}`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5">
              <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
            </svg>
          </button>
          <button onClick={() => setViewMode('table')} title="Table View"
            className={`p-1.5 transition-colors ${viewMode === 'table' ? 'bg-[#c9a84c22] text-[#c9a84c]' : 'text-[#555] hover:text-[#aaa]'}`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M3 14h18M3 6h18M3 18h18" />
            </svg>
          </button>
        </div>

        {/* Re-run */}
        {canRerun && (
          <button onClick={rerun} disabled={running} title={running ? 'Running…' : 'Re-run matching'}
            className="flex items-center gap-1 px-2.5 py-1.5 bg-[#1a1a1a] border border-[#333] text-[#aaa] text-xs rounded-lg hover:border-[#f43f5e] hover:text-[#f43f5e] transition-colors disabled:opacity-40 shrink-0 whitespace-nowrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={`w-3 h-3 shrink-0 ${running ? 'animate-spin' : ''}`}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            {running ? 'Running…' : 'Re-run'}
          </button>
        )}
      </div>

      {/* Stale banner — shown after Details are saved */}
      {stale && canRerun && (
        <div className="flex items-center justify-between gap-3 mb-3 px-3 py-2 bg-[#2a1f00] border border-[#c9a84c44] rounded-lg">
          <span className="text-xs text-[#c9a84c]">⚠ Requirements were updated — results may not reflect the latest criteria.</span>
          <button
            onClick={rerun}
            disabled={running}
            className="shrink-0 text-xs font-semibold px-3 py-1 bg-[#c9a84c22] border border-[#c9a84c66] text-[#c9a84c] rounded-md hover:bg-[#c9a84c33] transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            {running ? 'Running…' : 'Re-run Now →'}
          </button>
        </div>
      )}

      {/* Grid body */}
      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="w-6 h-6 border-2 border-[#f43f5e] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : visible.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-12">
          <div className="text-3xl mb-3">🔍</div>
          <p className="text-sm text-[#666]">{matches.length === 0 ? 'No matches yet — click Re-run to search.' : 'No matches in this tier.'}</p>
        </div>
      ) : viewMode === 'table' ? (
        /* ── Table View ─────────────────────────────────────── */
        <div className="flex-1 overflow-auto">
          <table className="w-full text-xs border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-[#1e1e1e] text-[#555] uppercase tracking-wider">
                <th className="py-2 px-2 text-left font-semibold w-6">#</th>
                <th className="py-2 px-2 text-left font-semibold">Tier</th>
                <th className="py-2 px-2 text-left font-semibold">Code</th>
                <th className="py-2 px-2 text-left font-semibold">Property · Unit</th>
                <th className="py-2 px-2 text-left font-semibold">Zone</th>
                <th className="py-2 px-2 text-left font-semibold">Type</th>
                <th className="py-2 px-2 text-left font-semibold">Config</th>
                <th className="py-2 px-2 text-left font-semibold">Furn.</th>
                <th className="py-2 px-2 text-right font-semibold">Rent</th>
                <th className="py-2 px-2 text-center font-semibold">Score</th>
                <th className="py-2 px-2 text-center font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((m, idx) => {
                const snap  = m.unit_snapshot;
                const tier  = TIER_META[m.match_tier];
                const score = Math.round(m.match_score);
                const isFetching = fetchingId === m.unit_id;
                const showActions = score >= SCORE_THRESHOLD_ACTIONS;
                return (
                  <tr key={m.id} className={`border-b border-[#111] hover:bg-[#151515] transition-colors ${m.is_shortlisted ? 'bg-[#f43f5e06]' : ''}`}>
                    <td className="py-2 px-2 text-[#444]">{idx + 1}</td>
                    <td className="py-2 px-2">
                      <span style={{ color: tier.color, background: `${tier.color}22`, border: `1px solid ${tier.color}44` }}
                        className="text-[9px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap">
                        {tier.label}
                      </span>
                    </td>
                    <td className="py-2 px-2 font-mono text-[#c9a84c] whitespace-nowrap">
                      {snap?.smart_code ?? m.unit_code ?? '—'}
                    </td>
                    <td className="py-2 px-2 text-[#e0e0e0] max-w-[180px]">
                      <span className="truncate block">{snap ? `${snap.property} · ${snap.unit_no}` : '—'}</span>
                    </td>
                    <td className="py-2 px-2 text-[#888]">{snap?.zone ?? '—'}</td>
                    <td className="py-2 px-2 text-[#888]">{snap?.type ?? '—'}</td>
                    <td className="py-2 px-2 text-[#888]">{snap?.config ?? '—'}</td>
                    <td className="py-2 px-2 text-[#666]">{snap?.furnishing ?? '—'}</td>
                    <td className="py-2 px-2 text-right text-[#c9a84c] font-semibold whitespace-nowrap">
                      {snap?.rent != null ? `QAR ${fmt(snap.rent)}` : '—'}
                    </td>
                    <td className="py-2 px-2 text-center">
                      <span className={`font-bold tabular-nums ${score >= 70 ? 'text-[#4ade80]' : score >= 50 ? 'text-[#fbbf24]' : 'text-[#666]'}`}>
                        {score}%
                      </span>
                    </td>
                    <td className="py-2 px-2">
                      <div className="flex items-center justify-center gap-1">
                        {showActions && (
                          <button onClick={() => handleViewDetails(m.unit_id)} disabled={isFetching}
                            title="View Details"
                            className="p-1 rounded text-[#555] hover:text-[#c9a84c] hover:bg-[#c9a84c10] disabled:opacity-40 transition-colors">
                            {isFetching
                              ? <span className="w-3 h-3 border border-[#555] border-t-transparent rounded-full animate-spin block" />
                              : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                            }
                          </button>
                        )}
                        <button onClick={() => toggleShortlist(m)}
                          title={m.is_shortlisted ? 'Remove from shortlist' : 'Add to shortlist'}
                          className={`p-1 rounded transition-colors ${m.is_shortlisted ? 'text-[#f43f5e] bg-[#f43f5e15]' : 'text-[#444] hover:text-[#f43f5e] hover:bg-[#f43f5e10]'}`}>
                          <svg viewBox="0 0 24 24" fill={m.is_shortlisted ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                          </svg>
                        </button>
                        {m.unit_code && (
                          <UnitDiary unitCode={m.unit_code} leadId={inquiryId} pipelineStage={pipelineStage ?? 'new'} authFetch={authFetch} />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        /* ── Card View ──────────────────────────────────────── */
        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {visible.map(m => {
            const snap    = m.unit_snapshot;
            const tier    = TIER_META[m.match_tier];
            const score   = Math.round(m.match_score);
            const showActions  = score >= SCORE_THRESHOLD_ACTIONS;
            const showPremium  = score > SCORE_THRESHOLD_PREMIUM;
            const isFetching   = fetchingId === m.unit_id;

            // ── Flash indicator conditions ────────────────────────────────────
            // Primary: strong overall score
            const showScoreFlash    = score >= 70;
            // Criteria: Config (exact or partial) AND Budget (exact or flex) both hit
            const configHit  = m.match_reasons?.config === 'exact' || m.match_reasons?.config === 'partial';
            const budgetHit  = m.match_reasons?.budget === 'exact' || m.match_reasons?.budget === 'flex';
            const showCriteriaFlash = configHit && budgetHit;
            // Dual: both conditions active simultaneously
            const showDualFlash     = showScoreFlash && showCriteriaFlash;

            const tileClass = showDualFlash
              ? 'dual-flash bg-[#0b1a10]'
              : showScoreFlash
              ? 'score-flash bg-[#c9a84c06]'
              : showCriteriaFlash
              ? 'criteria-flash bg-[#10b98106]'
              : showPremium
              ? 'premium-tile bg-[#c9a84c08]'
              : m.is_shortlisted
              ? 'border-[#f43f5e44] bg-[#f43f5e08]'
              : 'border-[#1e1e1e] bg-[#111] hover:border-[#2a2a2a]';

            return (
              <div key={m.id} className={`border rounded-xl p-3 transition-colors ${tileClass}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                      <span style={{ color: tier.color, background: `${tier.color}22`, border: `1px solid ${tier.color}44` }}
                        className="text-[10px] font-bold px-1.5 py-0.5 rounded" title={tier.title}>
                        {tier.label}
                      </span>
                      <span className="text-xs font-mono text-[#c9a84c]">
                        {canUnitCode ? m.unit_code : (snap?.smart_code ?? m.unit_code ?? '—')}
                      </span>
                      <span className="w-1.5 h-1.5 rounded-full bg-[#4ade80] shrink-0" title="Available" />
                      {snap?.smart_code && (
                        <span className="inline-block font-mono text-[10px] font-semibold text-[#1a1a1a] bg-[#4ade80] px-1.5 py-0.5 rounded leading-none tracking-wide shrink-0">
                          {snap.smart_code}
                        </span>
                      )}
                      {/* Flash indicator badges — shown beside tier label */}
                      {showDualFlash && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border"
                          style={{ color: '#10b981', background: '#10b98115', borderColor: '#10b98144' }}
                          title="Top match — score ≥ 70% and Config + Budget both matched">
                          ★ TOP
                        </span>
                      )}
                      {!showDualFlash && showScoreFlash && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border"
                          style={{ color: '#c9a84c', background: '#c9a84c15', borderColor: '#c9a84c44' }}
                          title={`High score match — ${score}%`}>
                          ★ {score}%
                        </span>
                      )}
                      {!showDualFlash && showCriteriaFlash && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border"
                          style={{ color: '#10b981', background: '#10b98115', borderColor: '#10b98144' }}
                          title="Config and Budget criteria both matched">
                          ✦ KEY
                        </span>
                      )}
                      {showPremium && !showDualFlash && !showScoreFlash && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#c9a84c22] text-[#c9a84c] border border-[#c9a84c44]">
                          PREMIUM
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-medium text-[#e0e0e0] truncate">
                      {canUnitCode
                        ? `${snap?.property} · ${snap?.unit_no}`
                        : (snap?.smart_code ?? '—')}
                    </p>
                    {snap && <p className="text-xs text-[#666] mt-0.5">{snap.zone} · {snap.type} · {snap.config}</p>}
                    {!snap && isExt && (
                      <p className="text-xs text-[#444] mt-0.5 italic">Score below visibility threshold</p>
                    )}
                    {snap?.rent != null && <p className="text-sm font-semibold text-[#c9a84c] mt-1">QAR {fmt(snap.rent)}<span className="text-xs font-normal text-[#555]">/mo</span></p>}
                  </div>
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <div className="flex items-center gap-1">
                      {showActions && (
                        <button
                          onClick={() => handleViewDetails(m.unit_id)}
                          disabled={isFetching}
                          title="View Details"
                          className="p-1.5 rounded-lg text-[#555] hover:text-[#c9a84c] hover:bg-[#c9a84c10] disabled:opacity-40 transition-colors"
                        >
                          {isFetching
                            ? <span className="w-3.5 h-3.5 border border-[#555] border-t-transparent rounded-full animate-spin block" />
                            : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                          }
                        </button>
                      )}
                      <button onClick={() => toggleShortlist(m)}
                        title={m.is_shortlisted ? 'Remove from shortlist' : 'Add to shortlist'}
                        className={`p-1.5 rounded-lg transition-colors ${m.is_shortlisted ? 'text-[#f43f5e] bg-[#f43f5e15]' : 'text-[#444] hover:text-[#f43f5e] hover:bg-[#f43f5e10]'}`}>
                        <svg viewBox="0 0 24 24" fill={m.is_shortlisted ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} className="w-4 h-4">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                        </svg>
                      </button>
                      {/* Unit Diary icon */}
                      {m.unit_code && (
                        <UnitDiary
                          unitCode={m.unit_code}
                          leadId={inquiryId}
                          pipelineStage={pipelineStage ?? 'new'}
                          authFetch={authFetch}
                        />
                      )}
                    </div>
                    <ScoreBar score={score} />
                  </div>
                </div>

                {/* Match reason chips */}
                <div className="flex gap-1 mt-2 flex-wrap">
                  {canReasons && m.match_reasons && (
                    <>
                      {m.match_reasons.config === 'exact'   && <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[#fb923c22] text-[#fb923c]">Config ✓</span>}
                      {m.match_reasons.config === 'partial' && <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[#fb923c11] text-[#fb923c99]">Config ~</span>}
                      {m.match_reasons.budget && (
                        <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${m.match_reasons.budget === 'exact' ? 'bg-[#4ade8022] text-[#4ade80]' : 'bg-[#fbbf2422] text-[#fbbf24]'}`}>
                          Budget {m.match_reasons.budget}
                        </span>
                      )}
                      {m.match_reasons.budget_fit === 'within' && <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[#4ade8011] text-[#4ade8088]">Fit ✓</span>}
                      {m.match_reasons.zone === 'exact'    && <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[#38bdf822] text-[#38bdf8]">Zone ✓</span>}
                      {m.match_reasons.zone === 'adjacent' && <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[#fb923c22] text-[#fb923c]" title="Adjacent to a preferred zone">Zone ~</span>}
                      {m.match_reasons.type === true           && <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[#a78bfa22] text-[#a78bfa]">Type ✓</span>}
                      {m.match_reasons.bathrooms === true      && <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[#e879f922] text-[#e879f9]">Bath ✓</span>}
                      {m.match_reasons.furnishing === true     && <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[#818cf822] text-[#818cf8]">Furn ✓</span>}
                    </>
                  )}
                </div>

                {/* ── Premium action row — score > 80, not third_party ── */}
                {showPremium && !isTP && (
                  <div className="flex items-center gap-1.5 mt-2.5 pt-2.5 border-t border-[#1a1a1a]">
                    <>
                        {/* PDF Report */}
                        <button
                          onClick={() => handlePdf(m.unit_id)}
                          title="Download PDF Proposal Report"
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-[#1a1a1a] border border-[#2a2a2a] text-[#aaa] text-[11px] font-medium rounded-lg hover:border-[#f43f5e] hover:text-[#f43f5e] transition-colors"
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3 h-3">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 10v6m0 0l-3-3m3 3l3-3M3 17V7a2 2 0 012-2h6l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
                          </svg>
                          PDF
                        </button>

                        {/* WhatsApp */}
                        <button
                          onClick={() => handleWhatsApp(m.unit_id)}
                          disabled={isFetching}
                          title="Share via WhatsApp"
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-[#1a1a1a] border border-[#2a2a2a] text-[#aaa] text-[11px] font-medium rounded-lg hover:border-[#25d366] hover:text-[#25d366] disabled:opacity-40 transition-colors"
                        >
                          <svg viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3">
                            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                          </svg>
                          WhatsApp
                        </button>

                        {/* Email */}
                        <button
                          onClick={() => handleEmail(m.unit_id)}
                          disabled={isFetching}
                          title="Send email proposal"
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-[#1a1a1a] border border-[#2a2a2a] text-[#aaa] text-[11px] font-medium rounded-lg hover:border-[#c9a84c] hover:text-[#c9a84c] disabled:opacity-40 transition-colors"
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3 h-3">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                          </svg>
                          Email
                        </button>
                    </>
                  </div>
                )}
                {/* ── end action row ────────────────────────────────────── */}
              </div>
            );
          })}
        </div>
      )}
    </div>

    {/* UnitDetailsModal — rendered when View Details is triggered (score > 50) */}
    {previewUnit && (
      <UnitDetailsModal unit={previewUnit} onClose={() => setPreviewUnit(null)} />
    )}

    </>
  );
}

// ─── Attachments ─────────────────────────────────────────────────────────────

const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024; // 10 MB

interface AttachmentEntry {
  id: string;
  file_name: string;
  file_url: string;
  file_size: number | null;
  mime_type: string | null;
  uploaded_by: string | null;
  uploaded_by_name: string | null;
  created_at: string;
}

function attachmentIcon(mime: string | null): string {
  if (!mime) return '📎';
  if (mime.startsWith('image/')) return '🖼';
  if (mime === 'application/pdf') return '📄';
  if (mime.includes('word')) return '📝';
  if (mime.includes('excel') || mime.includes('spreadsheet')) return '📊';
  return '📎';
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Attachments({ inquiryId, isSuperuser, uploaderUid }: {
  inquiryId: string;
  isSuperuser: boolean;
  uploaderUid: string;
}) {
  const [items, setItems]       = useState<AttachmentEntry[]>([]);
  const [loading, setLoading]   = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError]       = useState<string | null>(null);
  const fileInputRef            = useRef<HTMLInputElement>(null);

  useEffect(() => {
    authedFetch(`/api/inquiries/${inquiryId}/attachments`)
      .then(r => r.json())
      .then(d => setItems(d.attachments ?? []))
      .finally(() => setLoading(false));
  }, [inquiryId]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (file.size > MAX_ATTACHMENT_SIZE) {
      setError('File exceeds 10 MB limit.');
      return;
    }

    setError(null);
    setUploading(true);
    const fd = new FormData();
    fd.append('file', file);

    const res = await authedFetch(`/api/inquiries/${inquiryId}/attachments`, {
      method: 'POST',
      body: fd,
    });
    const json = await res.json();
    setUploading(false);

    if (!res.ok) {
      setError(json.error ?? 'Upload failed.');
    } else {
      setItems(prev => [...prev, json.attachment]);
    }
  };

  const handleDelete = async (item: AttachmentEntry) => {
    const canDelete = isSuperuser || item.uploaded_by === uploaderUid;
    if (!canDelete) return;
    const res = await authedFetch(
      `/api/inquiries/${inquiryId}/attachments/${item.id}`,
      { method: 'DELETE' },
    );
    if (res.ok) setItems(prev => prev.filter(a => a.id !== item.id));
  };

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between mb-2">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#555]">Attachments</p>
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="flex items-center gap-1 text-[10px] text-[#888] hover:text-[#ccc] transition-colors disabled:opacity-40"
          title="Attach file (max 10 MB)"
        >
          {uploading ? (
            <span className="w-3 h-3 border border-[#888] border-t-transparent rounded-full animate-spin inline-block" />
          ) : (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
            </svg>
          )}
          Attach
        </button>
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
          onChange={handleFileChange}
        />
      </div>

      {error && (
        <p className="text-[10px] text-[#f43f5e] mb-2">{error}</p>
      )}

      {loading ? (
        <div className="w-3 h-3 border border-[#555] border-t-transparent rounded-full animate-spin" />
      ) : items.length === 0 ? (
        <p className="text-[11px] text-[#444] italic">No attachments yet.</p>
      ) : (
        <div className="space-y-1.5">
          {items.map(item => (
            <div key={item.id} className="flex items-center gap-2 bg-[#111] border border-[#1e1e1e] rounded-lg px-2.5 py-1.5 group">
              <span className="text-sm leading-none">{attachmentIcon(item.mime_type)}</span>
              <a
                href={item.file_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-0 text-[11px] text-[#c9a84c] hover:text-[#e0c070] truncate"
                title={item.file_name}
              >
                {item.file_name}
              </a>
              <span className="text-[10px] text-[#444] shrink-0">{formatBytes(item.file_size)}</span>
              {(isSuperuser || item.uploaded_by === uploaderUid) && (
                <button
                  onClick={() => handleDelete(item)}
                  className="text-[#333] hover:text-[#f43f5e] transition-colors opacity-0 group-hover:opacity-100 shrink-0"
                  title="Delete attachment"
                >
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
                  </svg>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Comment Thread ───────────────────────────────────────────────────────────

interface CommentEntry {
  id: string;
  author_id: string;
  author_name: string;
  body: string;
  mentions: string[];
  created_at: string;
}

interface MentionUser {
  id: string;
  email: string;
  full_name: string | null;
}

function commentInitials(name: string): string {
  return name.split(/\s+/).filter(Boolean).map(w => w[0]?.toUpperCase() ?? '').join('').slice(0, 2);
}

function renderCommentBody(body: string): React.ReactNode {
  const parts = body.split(/(@[A-Za-z]+(?:\s[A-Za-z]+){0,2})(?=[^A-Za-z]|$)/g);
  return parts.map((part, i) =>
    part.startsWith('@')
      ? <span key={i} className="text-[#c9a84c] font-semibold">{part}</span>
      : part,
  );
}

function CommentThread({ inquiryId, currentUserId, isSuperuser, deepLink }: {
  inquiryId: string;
  deepLink?: { key: number; commentId: string | null } | null;
  currentUserId: string;
  isSuperuser: boolean;
}) {
  const [comments,  setComments]  = useState<CommentEntry[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [draft,     setDraft]     = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error,     setError]     = useState<string | null>(null);
  const [notice,    setNotice]    = useState<string | null>(null);
  const [mentionUsers, setMentionUsers] = useState<MentionUser[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const threadRef   = useRef<HTMLDivElement>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const isAdmin = isSuperuser;

  // Opened from a notification: scroll to the mentioned comment (or the thread) and flash it briefly
  useEffect(() => {
    if (!deepLink || loading) return;
    const t = setTimeout(() => {
      const el = deepLink.commentId ? document.getElementById(`comment-${deepLink.commentId}`) : null;
      (el ?? threadRef.current)?.scrollIntoView({ behavior: 'smooth', block: el ? 'center' : 'start' });
      if (el) { setHighlightId(deepLink.commentId); setTimeout(() => setHighlightId(null), 3500); }
    }, 150);
    return () => clearTimeout(t);
  }, [deepLink?.key, loading]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Load comments
  useEffect(() => {
    setLoading(true);
    authedFetch(`/api/inquiries/${inquiryId}/comments`)
      .then(r => r.json())
      .then(d => setComments(d.comments ?? []))
      .finally(() => setLoading(false));
  }, [inquiryId]);

  // Load staff roster for @mention autocomplete
  useEffect(() => {
    authedFetch('/api/staff')
      .then(r => r.json())
      .then(d => setMentionUsers(d.staff ?? []))
      .catch(() => {});
  }, []);

  // Detect @ trigger in textarea
  const handleDraftChange = (val: string) => {
    setDraft(val);
    const cursor = textareaRef.current?.selectionStart ?? val.length;
    const before = val.slice(0, cursor);
    const match  = before.match(/@([A-Za-z\s]*)$/);
    setMentionQuery(match ? match[1] : null);
  };

  const insertMention = (user: MentionUser) => {
    const name    = user.full_name ?? user.email;
    const cursor  = textareaRef.current?.selectionStart ?? draft.length;
    const before  = draft.slice(0, cursor);
    const after   = draft.slice(cursor);
    const trimmed = before.replace(/@([A-Za-z\s]*)$/, '');
    const newDraft = `${trimmed}@${name} ${after}`;
    setDraft(newDraft);
    setMentionQuery(null);
    setTimeout(() => {
      if (textareaRef.current) {
        const pos = trimmed.length + name.length + 2;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(pos, pos);
      }
    }, 0);
  };

  const filteredMentions = mentionQuery !== null
    ? mentionUsers.filter(u =>
        (u.full_name ?? u.email).toLowerCase().includes(mentionQuery.toLowerCase()),
      )
    : [];

  const handleSubmit = async () => {
    if (!draft.trim()) return;
    setError(null);
    setSubmitting(true);
    const res  = await authedFetch(`/api/inquiries/${inquiryId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: draft.trim() }),
    });
    const json = await res.json();
    setSubmitting(false);
    if (!res.ok) {
      setError(json.error ?? 'Failed to post comment.');
    } else {
      setComments(prev => [...prev, json.comment]);
      setDraft('');
      setMentionQuery(null);
      const skipped: string[] = json.skippedMentions ?? [];
      const unresolved: string[] = json.unresolvedMentions ?? [];
      const mailFailed: string[] = json.emailFailed ?? [];
      const parts: string[] = [];
      if (skipped.length)    parts.push(`Not notified — cannot view this inquiry: ${skipped.join(', ')}. Ask an Administrator to assign them first.`);
      if (unresolved.length) parts.push(`No active user found for ${unresolved.join(', ')} — nobody was notified for ${unresolved.length > 1 ? 'these' : 'this'}.`);
      if (mailFailed.length) parts.push(`Notified in the app, but the email failed for: ${mailFailed.join(', ')}.`);
      setNotice(parts.length ? parts.join(' ') : null);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await authedFetch(`/api/inquiries/${inquiryId}/comments/${id}`, { method: 'DELETE' });
    if (res.ok) setComments(prev => prev.filter(c => c.id !== id));
  };

  return (
    <div ref={threadRef} className="mt-4 pt-4 border-t border-[#1a1a1a]">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#555] mb-3">Thread</p>

      {/* Comment list */}
      {loading ? (
        <div className="w-3 h-3 border border-[#555] border-t-transparent rounded-full animate-spin mb-3" />
      ) : comments.length === 0 ? (
        <p className="text-[11px] text-[#444] italic mb-3">No comments yet. Use @Name to notify team members.</p>
      ) : (
        <div className="space-y-3 mb-3 pr-3">
          {comments.map(c => {
            const d   = new Date(c.created_at);
            const ts  = `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
            const canDel = isAdmin || c.author_id === currentUserId;
            return (
              <div key={c.id} id={`comment-${c.id}`} className={`flex gap-2 group rounded-lg transition-colors duration-700 ${highlightId === c.id ? 'bg-[#c9a84c22] ring-1 ring-[#c9a84c66] p-1.5 -m-1.5' : ''}`}>
                <div className="w-6 h-6 rounded-full bg-[#1e1e1e] border border-[#2a2a2a] flex items-center justify-center shrink-0 mt-0.5">
                  <span className="text-[9px] font-bold text-[#c9a84c]">{commentInitials(c.author_name)}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[11px] font-semibold text-[#ccc]">{c.author_name}</span>
                    <span className="text-[9px] text-[#444]">{ts}</span>
                    {canDel && (
                      <button
                        onClick={() => handleDelete(c.id)}
                        className="opacity-0 group-hover:opacity-100 text-[#555] hover:text-[#f43f5e] transition-all ml-auto shrink-0"
                        title="Delete comment"
                      >
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
                        </svg>
                      </button>
                    )}
                  </div>
                  <p className="text-[12px] text-[#aaa] leading-relaxed mt-0.5 break-words">
                    {renderCommentBody(c.body)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Compose */}
      <div className="relative">
        {mentionQuery !== null && filteredMentions.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 mb-1 bg-[#1a1a1a] border border-[#2a2a2a] rounded-lg overflow-y-auto max-h-64 z-10 shadow-xl">
            {filteredMentions.map(u => (
              <button
                key={u.id}
                onMouseDown={e => { e.preventDefault(); insertMention(u); }}
                className="w-full text-left px-3 py-2 text-[11px] text-[#ccc] hover:bg-[#222] flex items-center gap-2"
              >
                <span className="w-5 h-5 rounded-full bg-[#2a2a2a] flex items-center justify-center text-[9px] font-bold text-[#c9a84c] shrink-0">
                  {commentInitials(u.full_name ?? u.email)}
                </span>
                {u.full_name ?? u.email}
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={e => handleDraftChange(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); handleSubmit(); }
            if (e.key === 'Escape') setMentionQuery(null);
          }}
          rows={2}
          placeholder="Comment… use @Name to notify a team member"
          className="w-full bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-xl px-3 py-2.5 focus:outline-none focus:border-[#c9a84c55] placeholder-[#444] resize-none"
        />
        {error && <p className="text-[10px] text-[#f43f5e] mt-1">{error}</p>}
        {notice && !error && <p className="text-[10px] text-amber-400 mt-1">{notice}</p>}
        <div className="flex items-center justify-between mt-1.5">
          <span className="text-[9px] text-[#444]">⌘↵ to send · @Name to mention</span>
          <button
            onClick={handleSubmit}
            disabled={submitting || !draft.trim()}
            className="px-3 py-1 text-[10px] font-bold bg-[#c9a84c] hover:bg-[#e0c070] disabled:opacity-30 text-black rounded-lg transition-colors"
          >
            {submitting ? '…' : 'Post'}
          </button>
        </div>
      </div>
    </div>
  );
}

// "11/23/2026, 8:40:27 AM · by Abdulrahman Muhassin (AM)" — name from the audit record, agent code looked up by email.
function stampWithUser(
  iso: string | null | undefined,
  name: string | null | undefined,
  email: string | null | undefined,
  agents: { email?: string | null; agent_code: string }[],
): string | null {
  if (!iso) return null;
  const when = new Date(iso).toLocaleString();
  if (!name) return when;
  const code = email ? agents.find(a => (a.email ?? '').toLowerCase() === email.toLowerCase())?.agent_code : null;
  return `${when} · by ${name}${code ? ` (${code})` : ''}`;
}

// ─── Ledger ───────────────────────────────────────────────────────────────────

const TERMINAL_STATUSES = new Set(['won', 'lost', 'cancelled', 'closed']);

function ledgerInitials(name: string): string {
  return name.split(/\s+/).filter(Boolean).map(w => w[0]?.toUpperCase() ?? '').join('');
}

function ledgerFmt(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  return {
    date: `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`,
    time: `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}:${String(d.getSeconds()).padStart(2,'0')}`,
  };
}

function Ledger({ inquiryId, status, isSuperuser, refreshKey }: {
  inquiryId: string;
  status: string;
  isSuperuser: boolean;
  refreshKey?: number;
}) {
  const [entries, setEntries] = useState<UnitLogEntry[]>([]);
  const [events,  setEvents]  = useState<{ id: string; event_type: string; actor_name: string | null; actor_code: string | null; details: Record<string, unknown>; created_at: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const isTerminal = TERMINAL_STATUSES.has(status);
  const isLocked   = isTerminal && !isSuperuser;

  useEffect(() => {
    setLoading(true);
    authedFetch(`/api/synergy/unit-logs?lead_id=${encodeURIComponent(inquiryId)}`)
      .then(r => r.json())
      .then(d => setEntries(d.logs ?? []))
      .finally(() => setLoading(false));
    authedFetch(`/api/inquiries/${inquiryId}/events`)
      .then(r => r.json())
      .then(d => setEvents(d.events ?? []))
      .catch(() => setEvents([]));
  }, [inquiryId, refreshKey]);

  const EVENT_LABEL: Record<string, string> = {
    created: 'Inquiry created', match_auto: 'Automatic matching run',
    match_manual: 'Manual matching re-run', match_bulk: 'Scheduled matching re-run',
  };
  const eventLines = events.map(ev => {
    const { date, time } = ledgerFmt(ev.created_at);
    const who = ev.actor_name ? `${ev.actor_name}${ev.actor_code ? ` (${ev.actor_code})` : ''}` : '—';
    const n = typeof ev.details?.matched === 'number' ? ` · ${ev.details.matched} match${ev.details.matched === 1 ? '' : 'es'}` : '';
    const text = typeof ev.details?.text === 'string' ? ev.details.text : `${EVENT_LABEL[ev.event_type] ?? ev.event_type}${n}`;
    return { id: ev.id, at: ev.created_at, line: `—, —, ${who}, ${date}, ${time} : '${text}'` };
  });

  const handleDelete = async (id: string) => {
    const res = await authedFetch(`/api/synergy/unit-logs?id=${id}`, { method: 'DELETE' });
    if (res.ok) setEntries(prev => prev.filter(e => e.id !== id));
  };

  return (
    <div className="mt-4 pt-4 border-t border-[#1a1a1a]">
      <div className="flex items-center justify-between mb-2.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#555]">Ledger</p>
        {isLocked && (
          <span className="text-[9px] px-1.5 py-0.5 rounded border border-[#f59e0b44] text-[#f59e0b]">
            Read-only · {status.charAt(0).toUpperCase() + status.slice(1)}
          </span>
        )}
      </div>
      {loading ? (
        <div className="flex items-center justify-center py-4">
          <div className="w-4 h-4 border-2 border-[#c9a84c] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : entries.length === 0 && eventLines.length === 0 ? (
        <p className="text-[11px] text-[#444] italic">No diary entries yet.</p>
      ) : (
        <div className="space-y-1.5">
          {eventLines.map(e => (
            <p key={`ev-${e.id}`} className="font-mono text-[10px] text-[#5a6a7a] leading-relaxed break-all">{e.line}</p>
          ))}
          {entries.map(e => {
            const { date, time } = ledgerFmt(e.created_at);
            const initials   = ledgerInitials(e.author_name);
            const unitCode   = e.unit_code  ?? '—';
            const smartCode  = e.smart_code ?? '—';
            const line = `${unitCode}, ${smartCode}, ${initials}, ${date}, ${time} : '${e.note}'`;
            const canDelete  = !isLocked && isSuperuser;
            return (
              <div key={e.id} className="group flex items-start gap-2">
                <p className="flex-1 font-mono text-[10px] text-[#777] leading-relaxed break-all">{line}</p>
                {canDelete && (
                  <button
                    onClick={() => handleDelete(e.id)}
                    title="Delete entry (Superuser)"
                    className="opacity-0 group-hover:opacity-100 text-[10px] text-[#444] hover:text-[#f87171] transition-all px-1 py-0.5 rounded shrink-0 mt-0.5"
                  >✕</button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── Inquiry Detail Drawer ────────────────────────────────────────────────────

function InquiryDrawer({ inquiry, onClose, onUpdate, agents, onAgentAdded, deepLink }: {
  inquiry: Inquiry;
  deepLink?: { key: number; commentId: string | null } | null;
  onClose: () => void;
  onUpdate: (updated: Inquiry) => void;
  agents: AgentProfile[];
  onAgentAdded: (a: AgentProfile) => void;
}) {
  const { role, can, user } = useAuth();
  const isAdmin     = role === 'superuser' || role === 'administrator';
  const canUnitCode = can('synergy.unit_code');
  // The owner (creator), the assigned handler and the assigned consultant may reassign the handler and the consultant
  const myAgentCode = agents.find(a => (a.email ?? '').toLowerCase() === (user?.email ?? '').toLowerCase())?.agent_code ?? null;
  // Only admin/superuser, the handler or the owner may reassign; the assigned consultant (staff) may not.
  const canReassign = canReassignInquiry(role ?? '', inquiry, user?.email, myAgentCode) && can('synergy.reassign');

  const [tab, setTab]               = useState<'matches' | 'details'>(deepLink ? 'details' : 'matches');
  useEffect(() => { if (deepLink) setTab('details'); }, [deepLink?.key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [matchingStale, setMatchingStale] = useState(false);
  const [status,        setStatus]  = useState(inquiry.status);
  const [pendingStatus, setPending] = useState(inquiry.status);
  const [saving, setSaving]         = useState(false);
  const [showTransitionModal, setShowTransitionModal] = useState(false);
  const [ledgerRefreshKey,    setLedgerRefreshKey]    = useState(0);
  const [detailSaveStatus, setDetailSaveStatus] = useState<'idle'|'saving'|'saved'|'error'>('idle');
  const [detailError, setDetailError] = useState('');
  const [notifyNotice, setNotifyNotice] = useState('');
  const [notesState, setNotesState] = useState<'idle'|'saving'|'saved'|'error'>('idle');
  const [agentCode, setAgentCode]         = useState(inquiry.assigned_agent ?? '');
  const [staffEmail,      setStaffEmail]      = useState(inquiry.staff_email     ?? '');
  const [staffName,       setStaffName]       = useState<string | null>(inquiry.staff_name ?? null);
  const [assignedUnit1, setAssignedUnit1] = useState<AssignedUnit | null>(inquiry.assigned_unit  ?? null);
  const [assignedUnit2, setAssignedUnit2] = useState<AssignedUnit | null>(inquiry.assigned_unit2 ?? null);
  const [assignedUnit3, setAssignedUnit3] = useState<AssignedUnit | null>(inquiry.assigned_unit3 ?? null);

  // Editable inquiry fields (superuser only)
  const [editName,        setEditName]        = useState(inquiry.client_name);
  const [editPhone,       setEditPhone]       = useState(inquiry.client_phone        ?? '');
  const [editEmail,       setEditEmail]       = useState(inquiry.client_email        ?? '');
  const [editNationality, setEditNationality] = useState(inquiry.client_nationality  ?? '');
  const [editListingType, setEditListingType] = useState(inquiry.listing_type        ?? '');
  const [editPropType,    setEditPropType]    = useState(inquiry.property_type       ?? '');
  const [editConfig,      setEditConfig]      = useState(inquiry.config              ?? '');
  const [editFurnishing,  setEditFurnishing]  = useState(inquiry.furnishing          ?? '');
  const [editBudgetMin,   setEditBudgetMin]   = useState(String(inquiry.budget_min   ?? ''));
  const [editBudgetMax,   setEditBudgetMax]   = useState(String(inquiry.budget_max   ?? ''));
  const [editBathrooms,   setEditBathrooms]   = useState(String(inquiry.bathrooms_min ?? ''));
  const [editZones,       setEditZones]       = useState<string[]>(inquiry.preferred_zones ?? []);
  const [editFollowUp,    setEditFollowUp]    = useState(inquiry.follow_up_date      ?? '');
  const [editMoveIn,      setEditMoveIn]      = useState((inquiry.move_in_date ?? '').slice(0,10));
  const [editNotes,       setEditNotes]       = useState(inquiry.notes               ?? '');

  const notesDirty = editNotes.trim() !== (inquiry.notes ?? '').trim();

  // Save the notes alone when the box loses focus, so typed notes are not lost
  const autosaveNotes = async () => {
    if (!notesDirty) return;
    setNotesState('saving');
    const data = await patch({ notes: editNotes.trim() || null });
    setNotesState(data?.inquiry ? 'saved' : 'error');
    if (data?.inquiry) setTimeout(() => setNotesState('idle'), 2500);
  };

  const saveDetails = async () => {
    setDetailSaveStatus('saving'); setDetailError('');
    const data = await patch({
      client_name:        editName.trim()                                  || null,
      client_phone:       editPhone.trim()                                 || null,
      client_email:       editEmail.trim()                                 || null,
      client_nationality: editNationality.trim()                           || null,
      listing_type:       editListingType                                  || null,
      property_type:      editPropType.trim()                              || null,
      config:             editConfig.trim()                                || null,
      furnishing:         editFurnishing                                   || null,
      budget_min:         editBudgetMin  ? Number(editBudgetMin)           : null,
      budget_max:         editBudgetMax  ? Number(editBudgetMax)           : null,
      bathrooms_min:      editBathrooms  ? Number(editBathrooms)           : null,
      preferred_zones:    editZones,
      follow_up_date:     editFollowUp                                     || null,
      move_in_date:       editMoveIn                                       || null,
      notes:              editNotes.trim()                                 || null,
    });
    if (!data?.inquiry) {
      setDetailSaveStatus('error');
      setDetailError(data?.error ?? 'Could not save — please try again');
      return;
    }
    setDetailSaveStatus('saved');
    setMatchingStale(true);
    setTimeout(() => setDetailSaveStatus('idle'), 2500);
  };

  const patch = async (fields: Record<string, unknown>) => {
    try {
      const res  = await authedFetch(`/api/inquiries/${inquiry.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { error: data?.error ?? `Save failed (${res.status})` };
      if (data.inquiry) onUpdate(data.inquiry);
      if (Array.isArray(data.notifyWarnings)) setNotifyNotice(data.notifyWarnings.join(' · '));
      return data;
    } catch {
      return { error: 'Network error — nothing was saved' };
    }
  };

  const commitStatus = async () => {
    setSaving(true);
    await patch({ status: pendingStatus });
    setStatus(pendingStatus);
    setSaving(false);
  };

  // Handler-first: choosing a consultant on an inquiry with no handler opens a prompt to pick the handler first.
  // Nothing is saved until the handler is chosen; the handler and consultant are then saved together, handler first.
  const [handlerGate, setHandlerGate] = useState<string | null>(null);   // consultant code waiting for a handler

  const assignAgent = async (code: string) => {
    if (code && !staffEmail) { setHandlerGate(code); return; }
    const prev = agentCode;
    setAgentCode(code);
    const r = await patch({ assigned_agent: code || null });
    if (r?.error) { setAgentCode(prev); setNotifyNotice(r.error); }
  };

  const confirmHandlerThenConsultant = async (email: string, name: string) => {
    const code = handlerGate;
    if (!code) return;
    const r = await patch({ staff_email: email, staff_name: name || null, staff_assigned_at: new Date().toISOString(), assigned_agent: code });
    if (r?.error) { setNotifyNotice(r.error); return; }
    setStaffEmail(email); setStaffName(name || null); setAgentCode(code); setHandlerGate(null);
  };

  const assignUnit = async (slot: 1 | 2 | 3, unit: AssignedUnit | null) => {
    const field      = slot === 1 ? 'assigned_unit_id' : `assigned_unit_id_${slot}`;
    const respKey    = slot === 1 ? 'assigned_unit'    : `assigned_unit${slot}`;
    const setFn      = slot === 1 ? setAssignedUnit1 : slot === 2 ? setAssignedUnit2 : setAssignedUnit3;
    setFn(unit);
    const result = await patch({ [field]: unit?.id ?? null });
    if (result.inquiry?.[respKey]) setFn(result.inquiry[respKey]);
    else if (!unit) setFn(null);
  };

  const assignHandler = async (email: string, name: string) => {
    const prevEmail = staffEmail, prevName = staffName;
    setStaffEmail(email);
    setStaffName(name || null);
    const now = email ? new Date().toISOString() : null;
    const r = await patch({ staff_email: email || null, staff_name: name || null, staff_assigned_at: now });
    if (r?.error) { setStaffEmail(prevEmail); setStaffName(prevName); setNotifyNotice(r.error); }   // e.g. a handler cannot be removed while a consultant is assigned
  };

  const sm = STATUS_META[status] ?? STATUS_META.new;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-xl bg-[#0d0d0d] border-l border-[#1e1e1e] flex flex-col shadow-2xl overflow-hidden">
        {/* Drawer header */}
        <div className="flex items-start justify-between px-5 py-4 border-b border-[#1e1e1e] shrink-0">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-mono text-[#f43f5e]">{inquiry.ref_no}</span>
              <Badge label={sm.label} color={sm.color} bg={sm.bg} />
            </div>
            <h2 className="text-base font-semibold text-[#e0e0e0]">{inquiry.client_name}</h2>
            <p className="text-xs text-[#666] mt-0.5">
              {inquiry.client_phone && <span className="mr-3">{inquiry.client_phone}</span>}
              {inquiry.client_email && <span>{inquiry.client_email}</span>}
            </p>
          </div>
          <button onClick={onClose} className="p-2 text-[#555] hover:text-[#ccc] rounded-lg hover:bg-[#1a1a1a] transition-colors">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Requirements bar */}
        <div className="px-5 py-2.5 bg-[#111] border-b border-[#1a1a1a] flex gap-4 text-xs text-[#888] flex-wrap shrink-0">
          {inquiry.listing_type  && <span><span className="text-[#555]">Type</span> <span className="text-[#c9a84c] font-medium">{inquiry.listing_type}</span></span>}
          {inquiry.property_type && <span><span className="text-[#555]">Prop</span> <span className="text-[#aaa]">{inquiry.property_type}</span></span>}
          {inquiry.config        && <span><span className="text-[#555]">Config</span> <span className="text-[#aaa]">{inquiry.config}</span></span>}
          {(inquiry.budget_min || inquiry.budget_max) && (
            <span><span className="text-[#555]">Budget</span> <span className="text-[#4ade80] font-medium">QAR {fmt(inquiry.budget_min ?? 0)}–{fmt(inquiry.budget_max ?? 0)}</span></span>
          )}
          {(inquiry.preferred_zones?.length ?? 0) > 0 && (
            <span><span className="text-[#555]">Zones</span> <span className="text-[#38bdf8]">{inquiry.preferred_zones?.join(', ')}</span></span>
          )}
          {inquiry.match_count > 0 && (
            <span className="ml-auto font-semibold text-[#f43f5e]">{inquiry.match_count} match{inquiry.match_count !== 1 ? 'es' : ''}</span>
          )}
        </div>

        {/* Pipeline status row */}
        <div className="px-5 py-3 border-b border-[#1a1a1a] shrink-0 space-y-2.5">
          <div className="flex gap-1.5 flex-wrap">
            {STATUSES.map(s => {
              const m      = STATUS_META[s];
              const active = s === pendingStatus;
              return (
                <button key={s} onClick={() => setPending(s as Inquiry['status'])} disabled={saving}
                  style={active ? { background: m.bg, borderColor: m.color, color: m.color } : {}}
                  className={`text-xs px-3 py-1 rounded-full border transition-colors ${active ? 'font-semibold' : 'border-[#222] text-[#555] hover:border-[#444] hover:text-[#888]'}`}>
                  {m.label}
                </button>
              );
            })}
          </div>
          {pendingStatus !== status && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowTransitionModal(true)}
                disabled={saving}
                className="px-4 py-1.5 bg-[#f43f5e] text-white text-xs font-semibold rounded-lg hover:bg-[#e11d48] disabled:opacity-40 transition-colors"
              >
                {saving ? 'Updating…' : `Update → ${STATUS_META[pendingStatus]?.label}`}
              </button>
              <button
                onClick={() => setPending(status)}
                disabled={saving}
                className="text-xs text-[#555] hover:text-[#888] px-2 py-1.5 transition-colors"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {notifyNotice && <p className="px-5 py-1.5 text-[10px] text-amber-400 border-b border-[#1a1a1a] shrink-0">{notifyNotice}</p>}

        {handlerGate && (
          <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/70 px-5">
            <div className="w-full max-w-sm rounded-2xl border border-[#c9a84c55] bg-[#0d0d0d] p-5 shadow-2xl">
              <p className="text-sm font-semibold text-[#e0e0e0]">Assign a Handler first</p>
              <p className="mt-1.5 text-xs text-[#888] leading-relaxed">
                {inquiry.ref_no} has no Handler yet. Choose an administrator, superuser or staff member as Handler. They are notified first,
                then the Consultant ({agents.find(a => a.agent_code === handlerGate)?.full_name ?? handlerGate}) is assigned.
              </p>
              <div className="mt-3">
                <StaffSearch value="" staffName={null} onSelect={confirmHandlerThenConsultant} startOpen />
              </div>
              <button onClick={() => setHandlerGate(null)} className="mt-3 text-[11px] text-[#666] hover:text-[#ccc]">Cancel — do not assign a consultant</button>
            </div>
          </div>
        )}

        {/* Persistent consultant reassignment strip */}
        <div className="px-5 py-2.5 border-b border-[#1a1a1a] shrink-0 flex items-center gap-3">
          <span className="text-[10px] text-[#555] uppercase tracking-wider shrink-0 w-[72px]">Consultant</span>
          {agentCode ? (() => {
            // A consultant who is no longer active is not in the picker list, but stays visible on the inquiry until reassigned
            const a = agents.find(a => a.agent_code === agentCode) ?? { agent_code: agentCode, full_name: `${agentCode} (inactive)` };
            return (
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <div className="w-6 h-6 rounded-full bg-[#22c55e22] border border-[#22c55e44] flex items-center justify-center shrink-0">
                  <span className="font-mono text-[9px] font-bold text-[#22c55e]">{a.agent_code}</span>
                </div>
                <span className="text-xs text-[#ccc] truncate flex-1">{a.full_name}</span>
                {canReassign && (
                  <button
                    onClick={() => assignAgent('')}
                    className="text-[10px] text-[#555] hover:text-[#f43f5e] transition-colors px-2 py-1 shrink-0"
                  >
                    Reassign
                  </button>
                )}
              </div>
            );
          })() : canReassign ? (
            <div className="flex-1">
              <AgentSearch
                agents={agents}
                value={agentCode}
                onSelect={assignAgent}
                onNewAgent={a => { onAgentAdded(a); assignAgent(a.agent_code); }}
              />
            </div>
          ) : (
            <span className="text-[11px] text-[#444]">—</span>
          )}
        </div>

        {/* Persistent handler strip */}
        <div className="px-5 py-2.5 border-b border-[#1a1a1a] shrink-0 flex items-center gap-3">
          <span className="text-[10px] text-[#555] uppercase tracking-wider shrink-0 w-[72px]">Handler</span>
          {canReassign ? (
            staffEmail ? (
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <div className="w-6 h-6 rounded-full bg-[#c9a84c22] border border-[#c9a84c44] flex items-center justify-center shrink-0">
                  <span className="font-mono text-[9px] font-bold text-[#c9a84c]">S</span>
                </div>
                <span className="text-xs text-[#ccc] truncate flex-1">{staffName ?? staffEmail}</span>
                <button
                  onClick={() => assignHandler('', '')}
                  className="text-[10px] text-[#555] hover:text-[#f43f5e] transition-colors px-2 py-1 shrink-0"
                >
                  Unassign
                </button>
              </div>
            ) : (
              <div className="flex-1">
                <StaffSearch value={staffEmail} staffName={staffName} onSelect={assignHandler} />
              </div>
            )
          ) : (
            staffEmail ? (
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-full bg-[#c9a84c22] border border-[#c9a84c44] flex items-center justify-center shrink-0">
                  <span className="font-mono text-[9px] font-bold text-[#c9a84c]">S</span>
                </div>
                <span className="text-xs text-[#ccc] truncate">{staffName ?? staffEmail}</span>
              </div>
            ) : (
              <span className="text-[11px] text-[#444]">—</span>
            )
          )}
        </div>

        {/* Tab bar */}
        <div className="flex border-b border-[#1a1a1a] shrink-0">
          {(['matches', 'details'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`relative px-5 py-3 text-xs font-semibold capitalize transition-colors border-b-2 ${tab === t ? 'border-[#f43f5e] text-[#f43f5e]' : 'border-transparent text-[#555] hover:text-[#888]'}`}>
              {t === 'matches' ? `Matching Units${inquiry.match_count > 0 ? ` (${inquiry.match_count})` : ''}` : 'Details'}
              {t === 'matches' && matchingStale && (
                <span className="absolute top-2 right-1 w-1.5 h-1.5 rounded-full bg-[#c9a84c]" />
              )}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div className="flex-1 overflow-hidden p-5">
          {tab === 'matches' ? (
            <MatchingGrid inquiryId={inquiry.id} clientEmail={inquiry.client_email ?? undefined} pipelineStage={inquiry.status} stale={matchingStale} onRerun={() => setMatchingStale(false)} />
          ) : (
            <div className="space-y-3 text-sm overflow-y-auto h-full">
              {/* Unit assignment — up to 3 slots, all optional */}
              <div className="p-3 bg-[#111] border border-[#1e1e1e] rounded-xl mb-2 space-y-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#555]">Assigned Units <span className="normal-case font-normal text-[#444]">(max 3)</span></p>
                {([
                  [1, assignedUnit1, setAssignedUnit1],
                  [2, assignedUnit2, setAssignedUnit2],
                  [3, assignedUnit3, setAssignedUnit3],
                ] as [1|2|3, AssignedUnit|null, React.Dispatch<React.SetStateAction<AssignedUnit|null>>][]).map(([slot, unit]) => (
                  <div key={slot}>
                    <p className="text-[9px] text-[#444] uppercase tracking-widest mb-1.5">Unit {slot}</p>
                    {unit ? (
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-[#c9a84c22] border border-[#c9a84c44] flex items-center justify-center shrink-0">
                            <svg viewBox="0 0 24 24" fill="none" stroke="#c9a84c" strokeWidth={1.5} className="w-4 h-4">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 22V12h6v10" />
                            </svg>
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#e0e0e0] truncate">
                              {canUnitCode ? `${unit.property} · ${unit.unit_no}` : (unit.smart_code ?? unit.unit_code)}
                            </p>
                            {canUnitCode && <p className="text-[10px] font-mono text-[#c9a84c]">{unit.unit_code}</p>}
                          </div>
                        </div>
                        <button
                          onClick={() => assignUnit(slot, null)}
                          className="text-[10px] text-[#555] hover:text-[#f87171] transition-colors px-2 py-1 rounded shrink-0"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <UnitSearch value={null} onSelect={u => assignUnit(slot, u)} />
                    )}
                  </div>
                ))}
              </div>

              {(isAdmin || role === 'staff') ? (
                /* ── Admin / staff: fully editable form ── */
                <div className="space-y-3 pb-4">
                  {/* Client details */}
                  <p className="text-[10px] text-[#555] uppercase tracking-wider font-semibold pt-1">Client Details</p>
                  {([
                    ['Full Name',    editName,        setEditName,        'text',   ''],
                    ['Phone',        editPhone,       setEditPhone,       'tel',    ''],
                    ['Email',        editEmail,       setEditEmail,       'email',  ''],
                    ['Nationality',  editNationality, setEditNationality, 'text',   ''],
                  ] as [string, string, React.Dispatch<React.SetStateAction<string>>, string, string][]).map(([label, val, setter, type]) => (
                    <div key={label} className="flex items-center gap-3">
                      <span className="text-[#555] text-xs w-24 shrink-0">{label}</span>
                      <input
                        type={type} value={val}
                        onChange={e => setter(e.target.value)}
                        className="flex-1 bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66] placeholder-[#444]"
                      />
                    </div>
                  ))}

                  {/* Inquiry requirements */}
                  <p className="text-[10px] text-[#555] uppercase tracking-wider font-semibold pt-2">Requirements</p>
                  <div className="flex items-center gap-3">
                    <span className="text-[#555] text-xs w-24 shrink-0">Listing Type</span>
                    <select value={editListingType} onChange={e => setEditListingType(e.target.value)}
                      className="flex-1 bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66]">
                      <option value="">—</option>
                      <option value="Rent">Rent</option>
                      <option value="Sale">Sale</option>
                    </select>
                  </div>
                  {([
                    ['Property Type', editPropType,   setEditPropType,   'text', 'Apartment, Villa…'],
                    ['Config',        editConfig,     setEditConfig,     'text', '1BHK, 2BHK…'],
                  ] as [string, string, React.Dispatch<React.SetStateAction<string>>, string, string][]).map(([label, val, setter, type, ph]) => (
                    <div key={label} className="flex items-center gap-3">
                      <span className="text-[#555] text-xs w-24 shrink-0">{label}</span>
                      <input type={type} value={val} onChange={e => setter(e.target.value)} placeholder={ph}
                        className="flex-1 bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66] placeholder-[#444]" />
                    </div>
                  ))}
                  <div className="flex items-start gap-3">
                    <span className="text-[#555] text-xs w-24 shrink-0 pt-2">Preferred Zones</span>
                    <div className="flex-1">
                      <ZoneMultiSelect value={editZones} onChange={setEditZones} />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[#555] text-xs w-24 shrink-0">Furnishing</span>
                    <select value={editFurnishing} onChange={e => setEditFurnishing(e.target.value)}
                      className="flex-1 bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66]">
                      <option value="">—</option>
                      <option>Furnished</option>
                      <option>Unfurnished</option>
                      <option>Semi-Furnished</option>
                    </select>
                  </div>
                  <div className="flex gap-3">
                    <span className="text-[#555] text-xs w-24 shrink-0 pt-1.5">Budget (QAR)</span>
                    <div className="flex gap-2 flex-1">
                      <input type="number" value={editBudgetMin} onChange={e => setEditBudgetMin(e.target.value)} placeholder="Min"
                        className="flex-1 bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66] placeholder-[#444]" />
                      <input type="number" value={editBudgetMax} onChange={e => setEditBudgetMax(e.target.value)} placeholder="Max"
                        className="flex-1 bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66] placeholder-[#444]" />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[#555] text-xs w-24 shrink-0">Bathrooms min</span>
                    <input type="number" min={0} value={editBathrooms} onChange={e => setEditBathrooms(e.target.value)}
                      className="w-20 bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66]" />
                  </div>

                  {/* Dates */}
                  <p className="text-[10px] text-[#555] uppercase tracking-wider font-semibold pt-2">Dates</p>
                  {([
                    ['Follow-up', editFollowUp, setEditFollowUp],
                    ['Move-in',   editMoveIn,   setEditMoveIn],
                  ] as [string, string, React.Dispatch<React.SetStateAction<string>>][]).map(([label, val, setter]) => (
                    <div key={label} className="flex items-center gap-3">
                      <span className="text-[#555] text-xs w-24 shrink-0">{label}</span>
                      <input type="date" value={val} onChange={e => setter(e.target.value)}
                        className="flex-1 bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66] [color-scheme:dark]" />
                    </div>
                  ))}

                  {/* Notes */}
                  <p className="text-[10px] text-[#555] uppercase tracking-wider font-semibold pt-2">Notes</p>
                  <textarea value={editNotes} onChange={e => setEditNotes(e.target.value)} onBlur={autosaveNotes} rows={3} placeholder="Internal notes…"
                    className="w-full bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-xl px-3 py-2.5 focus:outline-none focus:border-[#f43f5e66] placeholder-[#444] resize-none" />
                  <p className="text-[10px] h-3" style={{ color: notesState === 'error' ? '#f87171' : notesDirty ? '#f59e0b' : '#4ade80' }}>
                    {notesState === 'saving' ? 'Saving notes…' : notesState === 'error' ? 'Notes not saved — try Save Changes' : notesDirty ? 'Unsaved notes' : notesState === 'saved' ? '✓ Notes saved' : ''}
                  </p>

                  {/* Attachments */}
                  <Attachments inquiryId={inquiry.id} isSuperuser={role === 'superuser'} uploaderUid={user?.id ?? ''} />

                  {/* Thread */}
                  <CommentThread inquiryId={inquiry.id} currentUserId={user?.id ?? ''} isSuperuser={role === 'superuser'} deepLink={deepLink} />

                  {/* Ledger */}
                  <Ledger inquiryId={inquiry.id} status={status} isSuperuser={role === 'superuser'} refreshKey={ledgerRefreshKey} />

                  {/* Read-only audit fields */}
                  <div className="pt-2 space-y-1 border-t border-[#1a1a1a]">
                    {[
                      ['Last Matched', stampWithUser(inquiry.last_matched_at, inquiry.last_matched_by_name, inquiry.last_matched_by_email, agents) ?? '—'],
                      ['Created',      stampWithUser(inquiry.created_at, inquiry.created_by_name, inquiry.created_by_email, agents)],
                    ].map(([k, v]) => (
                      <div key={k} className="flex gap-4">
                        <span className="text-[#444] text-xs w-24 shrink-0">{k}</span>
                        <span className="text-[#555] text-xs">{v}</span>
                      </div>
                    ))}
                  </div>

                  {/* Save button */}
                  <button
                    onClick={saveDetails}
                    disabled={detailSaveStatus === 'saving'}
                    className="w-full py-2 mt-2 bg-[#f43f5e] hover:bg-[#e11d48] disabled:opacity-40 text-white text-xs font-bold rounded-xl transition-colors"
                  >
                    {detailSaveStatus === 'saving' ? 'Saving…' : detailSaveStatus === 'saved' ? '✓ Saved' : 'Save Changes'}
                  </button>
                  {detailSaveStatus === 'error' && <p className="text-xs text-red-400 mt-1">{detailError}</p>}
                </div>
              ) : (
                /* ── Non-superuser: read-only display ── */
                <>
                  {[
                    ['Source',       inquiry.source],
                    ['Nationality',  inquiry.client_nationality],
                    ['Furnishing',   inquiry.furnishing],
                    ['Bathrooms min',inquiry.bathrooms_min],
                    ['Size',         inquiry.size ? `${inquiry.size} sqm` : null],
                    ['Bills',        inquiry.bills_included],
                    ['Move-in',      inquiry.move_in_date],
                    ['Follow-up',    inquiry.follow_up_date],
                    ['Last Matched', stampWithUser(inquiry.last_matched_at, inquiry.last_matched_by_name, inquiry.last_matched_by_email, agents)],
                    ['Created',      stampWithUser(inquiry.created_at, inquiry.created_by_name, inquiry.created_by_email, agents)],
                  ].map(([k, v]) => v != null ? (
                    <div key={k as string} className="flex gap-4">
                      <span className="text-[#555] w-28 shrink-0">{k}</span>
                      <span className="text-[#ccc]">{String(v)}</span>
                    </div>
                  ) : null)}
                  {inquiry.notes && (
                    <div className="mt-4 p-3 bg-[#111] border border-[#1e1e1e] rounded-lg">
                      <p className="text-xs text-[#555] mb-1">Notes</p>
                      <p className="text-sm text-[#aaa]">{inquiry.notes}</p>
                    </div>
                  )}
                  {/* Attachments */}
                  <Attachments inquiryId={inquiry.id} isSuperuser={false} uploaderUid={user?.id ?? ''} />

                  {/* Thread */}
                  <CommentThread inquiryId={inquiry.id} currentUserId={user?.id ?? ''} isSuperuser={false} deepLink={deepLink} />

                  {/* Ledger */}
                  <Ledger inquiryId={inquiry.id} status={status} isSuperuser={false} refreshKey={ledgerRefreshKey} />
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Stage Transition Modal */}
      {showTransitionModal && (
        <StageTransitionModal
          inquiryId={inquiry.id}
          fromStatus={status}
          toStatus={pendingStatus}
          onConfirm={async () => {
            await commitStatus();
            setShowTransitionModal(false);
            setLedgerRefreshKey(k => k + 1);
          }}
          onCancel={() => {
            setShowTransitionModal(false);
            setPending(status);
          }}
        />
      )}
    </div>
  );
}

// ─── Notifications Panel ──────────────────────────────────────────────────────

const NOTIF_ICONS: Record<string, string> = {
  new_match:   '🎯',
  unit_blocked:'🔴',
  new_inquiry: '📥',
  daily_digest:'📊',
  follow_up:   '⏰',
  mention:       '@',
  card_assigned: '📌',
};

function NotificationsPanel({ onOpen }: { onOpen: (n: Notification) => Promise<boolean> }) {
  const [notifs, setNotifs]   = useState<Notification[]>([]);
  const [openError, setOpenError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const res  = await authedFetch('/api/notifications');
    const data = await res.json();
    setNotifs(data.notifications ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const markRead = async (ids?: string[]) => {
    await authedFetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ids ? { ids } : { markAll: true }),
    });
    setNotifs(prev => prev.map(n => (!ids || ids.includes(n.id)) ? { ...n, is_read: true } : n));
  };

  const unread = notifs.filter(n => !n.is_read).length;

  // Click = mark read + open the inquiry (thread, and the exact comment for mentions). Items without an inquiry only mark read.
  const handleClick = async (n: Notification) => {
    setOpenError(null);
    if (!n.is_read) markRead([n.id]);
    if (n.inquiry_id || n.ref_no) {
      const ok = await onOpen(n);
      if (!ok) setOpenError('That inquiry is no longer available to you.');
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-[#e0e0e0]">Notifications</h3>
          {unread > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#f43f5e] text-white">{unread}</span>}
        </div>
        {unread > 0 && (
          <button onClick={() => markRead()} className="text-xs text-[#f43f5e] hover:underline">Mark all read</button>
        )}
      </div>
      {openError && <p className="text-xs text-[#f59e0b] mb-3">{openError}</p>}

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="w-6 h-6 border-2 border-[#f43f5e] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : notifs.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          <div className="text-4xl mb-3">🔔</div>
          <p className="text-sm text-[#555]">No notifications yet.</p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto space-y-2">
          {notifs.map(n => (
            <div key={n.id} onClick={() => handleClick(n)}
              className={`p-3 rounded-xl border transition-colors cursor-pointer ${n.is_read ? 'border-[#1a1a1a] bg-[#0d0d0d] opacity-60 hover:opacity-100' : 'border-[#2a1a1f] bg-[#140810] hover:border-[#f43f5e33]'}`}>
              <div className="flex items-start gap-3">
                <span className="text-lg shrink-0">{NOTIF_ICONS[n.type] ?? '🔔'}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <p className={`text-xs font-semibold ${n.is_read ? 'text-[#666]' : 'text-[#e0e0e0]'}`}>{n.title}</p>
                    {!n.is_read && (
                      <button type="button" title="Mark as read" onClick={e => { e.stopPropagation(); markRead([n.id]); }}
                        className="shrink-0 text-[10px] text-[#f43f5e] hover:underline flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-[#f43f5e]" />Mark read
                      </button>
                    )}
                  </div>
                  {n.body && <p className="text-xs text-[#555] mt-0.5 line-clamp-2">{n.body}</p>}
                  <p className="text-[10px] text-[#444] mt-1">
                    {new Date(n.created_at).toLocaleString()}
                    {n.ref_no && <span className="ml-2 text-[#f43f5e]">Open {n.ref_no} →</span>}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

const PIPELINE_STATUSES = ['all', ...STATUSES] as const;

export default function SynergyCenter({ onMenuClick, initialRef, initialComment }: { onMenuClick?: () => void; initialRef?: string; initialComment?: string }) {
  const { role, user, can } = useAuth();
  const router = useRouter();
  const isStaff    = role === 'staff';
  const canUnitCode = can('synergy.unit_code');

  const [tab, setTab]                   = useState<'inquiries' | 'notifications'>('inquiries');
  const [inquiries, setInquiries]       = useState<Inquiry[]>([]);
  const [allStats, setAllStats]         = useState({ total: 0, new: 0, open: 0, won: 0, matches: 0 });
  const [agents, setAgents]             = useState<AgentProfile[]>([]);
  const [loading, setLoading]           = useState(true);
  const [statusFilter, setStatusFilter]       = useState<string>('all');
  const [search, setSearch]                   = useState('');
  const [filterListingType, setFilterListingType] = useState('');
  const [filterBudgetMin, setFilterBudgetMin]     = useState('');
  const [filterBudgetMax, setFilterBudgetMax]     = useState('');
  const [filterFollowUp, setFilterFollowUp]       = useState('');
  const [filterMoveIn, setFilterMoveIn]           = useState('');
  const [showAdvFilters, setShowAdvFilters]       = useState(false);
  const [showForm, setShowForm]         = useState(false);
  const [formError, setFormError]       = useState<string | null>(null);
  const [extractedFields, setExtractedFields] = useState<Record<string, string>>({});
  const [extractRevision, setExtractRevision] = useState(0);
  const [selected, setSelected]         = useState<Inquiry | null>(null);
  // Set when an inquiry is opened from a notification or link: the drawer lands on Details/Thread and highlights the comment
  const [deepLink, setDeepLink]         = useState<{ key: number; commentId: string | null } | null>(null);
  const handledLink = useRef<string | null>(null);
  const [unreadCount, setUnreadCount]   = useState(0);
  // Guardrail modal — shown when staff tries to open another staff member's inquiry
  const [guardrail, setGuardrail]       = useState<Inquiry | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId]     = useState<string | null>(null);
  const [inquiryViewMode, setInquiryViewMode] = useState<'card' | 'table'>('card');
  const isAdmin = role === 'superuser' || role === 'administrator';

  const load = async () => {
    setLoading(true);
    try {
      const res  = await authedFetch('/api/inquiries');
      const data = await res.json();
      setInquiries(data.inquiries ?? []);
      if (data.allStats) setAllStats(data.allStats);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteInquiry = async (id: string) => {
    setDeletingId(id);
    try {
      await authedFetch(`/api/inquiries/${id}`, { method: 'DELETE' });
      setInquiries(prev => prev.filter(i => i.id !== id));
      setAllStats(prev => ({ ...prev, total: Math.max(0, prev.total - 1) }));
      if (selected?.id === id) setSelected(null);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  const loadAgents = async () => {
    try {
      const res  = await authedFetch('/api/code-registry/options');
      const data = await res.json();
      setAgents(data.agents ?? []);
    } catch { /* non-critical */ }
  };

  const loadUnread = async () => {
    const res  = await authedFetch('/api/notifications?unread=true');
    const data = await res.json();
    setUnreadCount(data.unreadCount ?? 0);
  };

  useEffect(() => { load(); loadAgents(); loadUnread(); }, []);

  // Auto-open inquiry when arriving via deep link
  // Open an inquiry from a notification / link: by id or ref, landing on the thread (and one comment if given)
  const openInquiryLink = async (opts: { id?: string | null; ref?: string | null; commentId?: string | null }): Promise<boolean> => {
    let inq = inquiries.find(i => (opts.id && i.id === opts.id) || (opts.ref && i.ref_no === opts.ref));
    if (!inq && opts.id) {
      const r = await authedFetch(`/api/inquiries/${opts.id}`).catch(() => null);
      if (r?.ok) inq = (await r.json()).inquiry as Inquiry;
    }
    if (!inq) return false;
    setTab('inquiries');
    setDeepLink({ key: Date.now(), commentId: opts.commentId ?? null });
    handleSelectInquiry(inq);
    return true;
  };
  const openFromNotification = (n: Notification) => openInquiryLink({ id: n.inquiry_id, ref: n.ref_no, commentId: n.comment_id });

  // Deep link from the bell or an email: /synergy?inquiry=REF[&comment=ID]. Handled once, then the URL is cleaned
  // so the same link works again next time (even when the drawer is already open on another inquiry).
  useEffect(() => {
    if (!initialRef) { handledLink.current = null; return; }
    if (inquiries.length === 0) return;
    const key = `${initialRef}|${initialComment ?? ''}`;
    if (handledLink.current === key) return;
    handledLink.current = key;
    openInquiryLink({ ref: initialRef, commentId: initialComment ?? null }).finally(() => router.replace('/synergy', { scroll: false }));
  }, [initialRef, initialComment, inquiries]);

  const openForm = () => { setFormError(null); setExtractedFields({}); setExtractRevision(0); setShowForm(true); };

  // Guard: staff can only open inquiries they are a party to (owner, handler or assigned consultant)
  const myAgentCode = agents.find(a => (a.email ?? '').toLowerCase() === (user?.email ?? '').toLowerCase())?.agent_code ?? null;
  const handleSelectInquiry = (inquiry: Inquiry) => {
    if (isStaff && agents.length > 0 && inquiry.staff_email && !isInquiryParty(inquiry, user?.email, myAgentCode)) {
      setGuardrail(inquiry);
      return;
    }
    setSelected(inquiry);
  };

  const createInquiry = async (payload: Record<string, unknown>) => {
    setFormError(null);
    try {
      const res  = await authedFetch('/api/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok || !data.inquiry) {
        setFormError(data.error ?? 'Failed to save inquiry. Please try again.');
        return;
      }

      setInquiries(prev => [data.inquiry, ...prev]);
      setShowForm(false);

      authedFetch(`/api/inquiries/${data.inquiry.id}/match?trigger=auto`, { method: 'POST' })
        .finally(() => load());
    } catch {
      setFormError('Network error — please check your connection and try again.');
    }
  };

  const advFilterCount = [filterListingType, filterBudgetMin, filterBudgetMax, filterFollowUp, filterMoveIn].filter(Boolean).length;

  const filtered = inquiries.filter(i => {
    if (statusFilter !== 'all' && i.status !== statusFilter) return false;

    if (search) {
      const q = search.toLowerCase();
      const ag = i.assigned_agent ? agents.find(a => a.agent_code === i.assigned_agent) : null;
      const consultantMatch = !!(
        i.assigned_agent?.toLowerCase().includes(q) ||
        ag?.full_name?.toLowerCase().includes(q)
      );
      const zoneMatch = (i.preferred_zones ?? []).some(z => z.toLowerCase().includes(q));
      const textMatch = [
        i.client_name, i.client_phone, i.client_email, i.ref_no,
        i.config, i.property_type, i.listing_type,
        i.staff_name,          // handler
        i.created_by_name,     // creator (audit trail — always the original submitter)
      ].some(v => v?.toLowerCase().includes(q));
      if (!textMatch && !consultantMatch && !zoneMatch) return false;
    }

    if (filterListingType && i.listing_type !== filterListingType) return false;
    if (filterBudgetMin   && (i.budget_max ?? Infinity) < Number(filterBudgetMin)) return false;
    if (filterBudgetMax   && (i.budget_min ?? 0)        > Number(filterBudgetMax)) return false;
    if (filterFollowUp    && i.follow_up_date !== filterFollowUp) return false;
    if (filterMoveIn      && (i.move_in_date  ?? '').slice(0, 10) !== filterMoveIn) return false;

    return true;
  });

  // Stats tiles always show ALL-record counts (from server allStats), not just the filtered list
  const stats = {
    total:   allStats.total,
    open:    allStats.open,
    won:     allStats.won,
    matches: allStats.matches,
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-[#e0e0e0]">
      <TopBar onMenuClick={onMenuClick} />

      <main className="max-w-screen-2xl mx-auto px-4 sm:px-6 py-6 space-y-6">

        {/* ── Page title + tab switcher ── */}
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-xl font-bold text-white tracking-tight">Synergy Center</h2>
            <p className="text-[#606060] text-sm mt-0.5">Inquiry Matching &amp; Auto-Shortlist Engine</p>
          </div>
          <div className="flex items-center gap-1 bg-[#141414] border border-[#1e1e1e] rounded-xl p-1">
            {([
              { key: 'inquiries',     label: 'Inquiries'      },
              { key: 'notifications', label: 'Notifications'  },
            ] as const).map(t => (
              <button key={t.key}
                onClick={() => { setTab(t.key); if (t.key === 'notifications') loadUnread(); }}
                className={`relative px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${tab === t.key ? 'bg-[#f43f5e] text-white' : 'text-[#555] hover:text-[#e0e0e0]'}`}>
                {t.label}
                {t.key === 'notifications' && unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-white text-[#f43f5e] text-[9px] font-black flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {tab === 'inquiries' && (<>

          {/* ── Metric cards (clickable — filter the list) ── */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            {[
              { label: 'Total Inquiries', value: stats.total,                                            filterVal: 'all',          color: 'text-[#e0e0e0]',  ring: 'border-[#444]'       },
              { label: 'New',             value: allStats.new,                                           filterVal: 'new',          color: 'text-[#94a3b8]',  ring: 'border-[#94a3b8]'    },
              { label: 'Open',            value: stats.open,                                             filterVal: 'contacted',    color: 'text-[#f43f5e]',  ring: 'border-[#f43f5e]'    },
              { label: 'Won',             value: stats.won,                                              filterVal: 'won',          color: 'text-[#4ade80]',  ring: 'border-[#4ade80]'    },
              { label: 'Total Matches',   value: stats.matches,                                          filterVal: '__matches__',  color: 'text-[#c9a84c]',  ring: 'border-[#c9a84c]'    },
            ].map(card => {
              const active = statusFilter === card.filterVal && card.filterVal !== '__matches__';
              return (
                <button key={card.label}
                  onClick={() => { if (card.filterVal !== '__matches__') setStatusFilter(card.filterVal); }}
                  className={`bg-[#0d0d0d] border rounded-xl p-4 text-left transition-all ${active ? `${card.ring} ring-1 ring-current` : 'border-[#1a1a1a] hover:border-[#2a2a2a]'} ${card.filterVal === '__matches__' ? 'cursor-default' : 'cursor-pointer'}`}>
                  <p className="text-[11px] text-[#555] uppercase tracking-wider mb-2">{card.label}</p>
                  <p className={`text-2xl font-bold tabular-nums ${card.color}`}>{card.value}</p>
                </button>
              );
            })}
          </div>

          {/* ── Filter row ── */}
          <div className="flex flex-col gap-2.5">

            {/* Row 1: search + filter toggle + status pills */}
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1 min-w-[180px]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#444] pointer-events-none">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  value={search} onChange={e => setSearch(e.target.value)}
                  placeholder="Search by name, phone, email, zone, config, consultant, handler…"
                  className="w-full bg-[#0d0d0d] border border-[#1e1e1e] text-[#e0e0e0] text-sm rounded-lg pl-9 pr-4 py-2.5 focus:outline-none focus:ring-1 focus:ring-[#f43f5e44] placeholder-[#444]"
                />
              </div>

              {/* Advanced filters toggle */}
              <button
                onClick={() => setShowAdvFilters(v => !v)}
                className={`relative flex items-center gap-2 shrink-0 text-xs font-semibold px-3.5 py-2.5 rounded-lg border transition-colors ${showAdvFilters || advFilterCount > 0 ? 'bg-[#f43f5e18] border-[#f43f5e44] text-[#f43f5e]' : 'border-[#1e1e1e] text-[#555] hover:border-[#333] hover:text-[#888]'}`}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h18M7 12h10M11 20h2" />
                </svg>
                Filters
                {advFilterCount > 0 && (
                  <span className="w-4 h-4 rounded-full bg-[#f43f5e] text-white text-[9px] font-black flex items-center justify-center">{advFilterCount}</span>
                )}
              </button>

              {/* Status pills */}
              <div className="flex gap-1.5 flex-wrap">
                {PIPELINE_STATUSES.map(s => {
                  const m = s === 'all' ? null : STATUS_META[s];
                  const active = statusFilter === s;
                  return (
                    <button key={s} onClick={() => setStatusFilter(s)}
                      style={active && m ? { background: m.bg, borderColor: m.color, color: m.color } : {}}
                      className={`shrink-0 text-xs px-3 py-1.5 rounded-full border font-medium transition-colors capitalize ${active && !m ? 'bg-[#f43f5e] text-white border-[#f43f5e]' : !active ? 'border-[#1e1e1e] text-[#555] hover:border-[#333] hover:text-[#888]' : ''}`}>
                      {s === 'all' ? 'All' : STATUS_META[s].label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 2: advanced filter chips (collapsible) */}
            {showAdvFilters && (
              <div className="flex flex-wrap gap-2 p-3 bg-[#0d0d0d] border border-[#1e1e1e] rounded-xl">

                {/* Listing Type */}
                <div className="flex flex-col gap-1 min-w-[120px]">
                  <label className="text-[10px] text-[#555] uppercase tracking-wider font-semibold">Listing Type</label>
                  <select
                    value={filterListingType}
                    onChange={e => setFilterListingType(e.target.value)}
                    className="bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66]"
                  >
                    <option value="">All</option>
                    <option value="Rent">Rent</option>
                    <option value="Sale">Sale</option>
                  </select>
                </div>

                {/* Budget Min */}
                <div className="flex flex-col gap-1 min-w-[120px]">
                  <label className="text-[10px] text-[#555] uppercase tracking-wider font-semibold">Budget Min (QAR)</label>
                  <input
                    type="number" min={0} value={filterBudgetMin}
                    onChange={e => setFilterBudgetMin(e.target.value)}
                    placeholder="e.g. 4000"
                    className="bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66] placeholder-[#444]"
                  />
                </div>

                {/* Budget Max */}
                <div className="flex flex-col gap-1 min-w-[120px]">
                  <label className="text-[10px] text-[#555] uppercase tracking-wider font-semibold">Budget Max (QAR)</label>
                  <input
                    type="number" min={0} value={filterBudgetMax}
                    onChange={e => setFilterBudgetMax(e.target.value)}
                    placeholder="e.g. 10000"
                    className="bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66] placeholder-[#444]"
                  />
                </div>

                {/* Follow-up Date */}
                <div className="flex flex-col gap-1 min-w-[140px]">
                  <label className="text-[10px] text-[#555] uppercase tracking-wider font-semibold">Follow-up Date</label>
                  <input
                    type="date" value={filterFollowUp}
                    onChange={e => setFilterFollowUp(e.target.value)}
                    className="bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66] [color-scheme:dark]"
                  />
                </div>

                {/* Move-in Date */}
                <div className="flex flex-col gap-1 min-w-[140px]">
                  <label className="text-[10px] text-[#555] uppercase tracking-wider font-semibold">Move-in Date</label>
                  <input
                    type="date" value={filterMoveIn}
                    onChange={e => setFilterMoveIn(e.target.value)}
                    className="bg-[#111] border border-[#2a2a2a] text-[#e0e0e0] text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#f43f5e66] [color-scheme:dark]"
                  />
                </div>

                {/* Clear advanced filters */}
                {advFilterCount > 0 && (
                  <div className="flex flex-col justify-end min-w-fit">
                    <button
                      onClick={() => { setFilterListingType(''); setFilterBudgetMin(''); setFilterBudgetMax(''); setFilterFollowUp(''); setFilterMoveIn(''); }}
                      className="text-[10px] text-[#f43f5e] hover:text-[#fb7185] font-semibold py-1.5 transition-colors"
                    >
                      Clear filters
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── Showing count + view toggle ── */}
          {!loading && (
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-[#444]">
                Showing <span className="text-[#666]">{filtered.length}</span> of <span className="text-[#666]">{inquiries.length}</span> inquiries
              </p>
              <div className="flex items-center bg-[#111] border border-[#222] rounded-lg overflow-hidden">
                <button onClick={() => setInquiryViewMode('card')} title="Card View"
                  className={`p-1.5 transition-colors ${inquiryViewMode === 'card' ? 'bg-[#c9a84c22] text-[#c9a84c]' : 'text-[#555] hover:text-[#aaa]'}`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5">
                    <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
                    <rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
                  </svg>
                </button>
                <button onClick={() => setInquiryViewMode('table')} title="Table View"
                  className={`p-1.5 transition-colors ${inquiryViewMode === 'table' ? 'bg-[#c9a84c22] text-[#c9a84c]' : 'text-[#555] hover:text-[#aaa]'}`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M3 14h18M3 6h18M3 18h18" />
                  </svg>
                </button>
              </div>
            </div>
          )}

          {/* ── Inquiry list ── */}
          {loading ? (
            <div className="flex justify-center py-20">
              <div className="w-8 h-8 border-2 border-[#f43f5e] border-t-transparent rounded-full animate-spin" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="bg-[#0d0d0d] border border-[#1a1a1a] rounded-xl p-12 flex flex-col items-center gap-3">
              <div className="text-5xl">📋</div>
              <p className="text-sm text-[#555]">{inquiries.length === 0 ? 'No inquiries yet — click "+ New Inquiry" to get started.' : 'No inquiries match your filter.'}</p>
            </div>
          ) : inquiryViewMode === 'table' ? (
            /* ── Table View ── */
            <div className="overflow-x-auto rounded-xl border border-[#1a1a1a]">
              <table className="w-full text-xs border-collapse min-w-[800px]">
                <thead>
                  <tr className="border-b border-[#1e1e1e] bg-[#0d0d0d] text-[#555] uppercase tracking-wider">
                    <th className="py-2.5 px-3 text-left font-semibold">#</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Ref No</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Client</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Phone</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Type</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Config</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Budget (QAR)</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Consultant</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Handler</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Status</th>
                    <th className="py-2.5 px-3 text-center font-semibold">Matches</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((inq, idx) => {
                    const sm2 = STATUS_META[inq.status] ?? STATUS_META.new;
                    const staffProfile = agents.find(ag => ag.agent_code === inq.assigned_agent);
                    return (
                      <tr key={inq.id} onClick={() => handleSelectInquiry(inq)}
                        className="border-b border-[#111] hover:bg-[#0f0f0f] cursor-pointer transition-colors group">
                        <td className="py-2.5 px-3 text-[#444]">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-mono text-[#f43f5e] whitespace-nowrap">{inq.ref_no}</td>
                        <td className="py-2.5 px-3 font-semibold text-[#e0e0e0] whitespace-nowrap">{inq.client_name}</td>
                        <td className="py-2.5 px-3 text-[#666]">{inq.client_phone ?? '—'}</td>
                        <td className="py-2.5 px-3 text-[#888]">
                          {[inq.listing_type, inq.property_type].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-[#888]">{inq.config || '—'}</td>
                        <td className="py-2.5 px-3 text-[#4ade80] font-medium whitespace-nowrap">
                          {(inq.budget_min || inq.budget_max)
                            ? `${fmt(inq.budget_min ?? 0)} – ${fmt(inq.budget_max ?? 0)}`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-[#666]">
                          {staffProfile ? staffProfile.full_name.split(' ')[0] : (inq.assigned_agent ?? '—')}
                        </td>
                        <td className="py-2.5 px-3 text-[#888]">
                          {inq.staff_name ? inq.staff_name.split(' ')[0] : '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <span style={{ color: sm2.color, background: sm2.bg, border: `1px solid ${sm2.color}44` }}
                            className="text-[9px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap">
                            {sm2.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {inq.match_count > 0
                            ? <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#f43f5e22] text-[#f43f5e] border border-[#f43f5e44]">{inq.match_count}</span>
                            : <span className="text-[#2a2a2a]">—</span>}
                        </td>
                        <td className="py-2.5 px-3 text-[#383838] whitespace-nowrap">
                          {new Date(inq.created_at).toLocaleDateString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            /* ── Card Grid ── */
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map(inq => {
                const sm2 = STATUS_META[inq.status] ?? STATUS_META.new;
                return (
                  <div key={inq.id} onClick={() => handleSelectInquiry(inq)}
                    className="bg-[#0d0d0d] border border-[#1a1a1a] rounded-xl p-4 cursor-pointer hover:border-[#f43f5e44] hover:bg-[#110810] transition-colors group">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div>
                        <p className="text-[10px] font-mono text-[#f43f5e] mb-0.5">{inq.ref_no}</p>
                        <p className="text-sm font-semibold text-[#e0e0e0] group-hover:text-white">{inq.client_name}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <div className="flex items-center gap-1.5">
                        {isAdmin && (
                          confirmDeleteId === inq.id ? (
                            <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                              <button
                                disabled={deletingId === inq.id}
                                onClick={() => handleDeleteInquiry(inq.id)}
                                className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#f43f5e] text-white hover:bg-[#e11d48] disabled:opacity-50 transition-colors"
                              >
                                {deletingId === inq.id ? '…' : 'Confirm'}
                              </button>
                              <button
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-[10px] text-[#555] hover:text-[#999] transition-colors px-1"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={e => { e.stopPropagation(); setConfirmDeleteId(inq.id); }}
                              className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-[#f43f5e22] text-[#555] hover:text-[#f43f5e]"
                              title="Delete inquiry"
                            >
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-3.5 h-3.5">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>
                          )
                        )}
                        <Badge label={sm2.label} color={sm2.color} bg={sm2.bg} />
                        <EscalationPill since={inq.status_changed_at ?? inq.created_at} status={inq.status} />
                        </div>
                        {inq.assigned_agent && (() => {
                          const a = agents.find(ag => ag.agent_code === inq.assigned_agent);
                          if (!a) return null;
                          return (
                            <div className="flex items-center gap-1.5">
                              <div className="w-5 h-5 rounded-full bg-[#22c55e22] border border-[#22c55e44] flex items-center justify-center shrink-0">
                                <span className="font-mono text-[9px] font-bold text-[#22c55e]">{a.agent_code}</span>
                              </div>
                              <span className="text-[10px] text-[#666] truncate max-w-[72px]">{a.full_name.split(' ')[0]}</span>
                            </div>
                          );
                        })()}
                        {inq.staff_name && (
                          <div className="flex items-center gap-1.5">
                            <div className="w-5 h-5 rounded-full bg-[#c9a84c22] border border-[#c9a84c44] flex items-center justify-center shrink-0">
                              <span className="text-[9px] font-bold text-[#c9a84c]">{inq.staff_name.charAt(0).toUpperCase()}</span>
                            </div>
                            <span className="text-[10px] text-[#666] truncate max-w-[72px]">{inq.staff_name.split(' ')[0]}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-[#555] mb-2">
                      {inq.listing_type  && <span>{inq.listing_type}</span>}
                      {inq.property_type && <span>· {inq.property_type}</span>}
                      {inq.config        && <span>· {inq.config}</span>}
                    </div>
                    {(inq.budget_min || inq.budget_max) && (
                      <p className="text-xs text-[#4ade80] font-medium mb-2">
                        QAR {fmt(inq.budget_min ?? 0)} – {fmt(inq.budget_max ?? 0)}
                      </p>
                    )}
                    {[inq.assigned_unit, inq.assigned_unit2, inq.assigned_unit3].some(Boolean) && (
                      <div className="mt-2 pt-2 border-t border-[#1a1a1a] space-y-1">
                        {[inq.assigned_unit, inq.assigned_unit2, inq.assigned_unit3].map((u, i) => u ? (
                          <div key={i} className="flex items-center gap-1.5">
                            <svg viewBox="0 0 24 24" fill="none" stroke="#c9a84c" strokeWidth={1.5} className="w-3 h-3 shrink-0">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 22V12h6v10" />
                            </svg>
                            <span className="font-mono text-[9px] text-[#c9a84c]">{canUnitCode ? u.unit_code : (u.smart_code ?? u.unit_code)}</span>
                            {canUnitCode && <span className="text-[10px] text-[#666] truncate">{u.unit_no} · {u.property}</span>}
                          </div>
                        ) : null)}
                      </div>
                    )}
                    <div className="flex items-center justify-between mt-2">
                      <div className="flex flex-col gap-0.5">
                        <p className="text-[10px] text-[#383838]">{new Date(inq.created_at).toLocaleDateString()}</p>
                        <ElapsedCounter since={inq.status_changed_at ?? inq.created_at} status={inq.status} />
                      </div>
                      {inq.match_count > 0 ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#f43f5e22] text-[#f43f5e] border border-[#f43f5e44]">
                          {inq.match_count} match{inq.match_count !== 1 ? 'es' : ''}
                        </span>
                      ) : (
                        <span className="text-[10px] text-[#2a2a2a]">No matches</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* New Inquiry button — fixed bottom-right */}
          <div className="fixed bottom-6 right-6 z-40">
            <button onClick={openForm}
              className="flex items-center gap-2 px-5 py-3 bg-[#f43f5e] text-white text-sm font-semibold rounded-full shadow-lg hover:bg-[#e11d48] transition-colors">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>
              New Inquiry
            </button>
          </div>

        </>)}

        {tab === 'notifications' && (
          <div style={{ minHeight: 'calc(100vh - 200px)' }}>
            <NotificationsPanel onOpen={openFromNotification} />
          </div>
        )}

      </main>

      {/* ── New Inquiry Modal ── */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 backdrop-blur-sm py-8 px-4">
          <div className="w-full max-w-2xl bg-[#0d0d0d] border border-[#1e1e1e] rounded-2xl shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1e1e1e]">
              <div>
                <h2 className="text-base font-bold text-[#e0e0e0]">New Inquiry</h2>
                <p className="text-xs text-[#555]">Auto-matching runs after save</p>
              </div>
              <button onClick={() => setShowForm(false)} className="p-2 text-[#555] hover:text-[#ccc] rounded-lg hover:bg-[#1a1a1a] transition-colors">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="px-6 py-5">
              <AIExtractPanel
                onExtract={data => { setExtractedFields(data); setExtractRevision(r => r + 1); }}
              />
              <InquiryForm
                onSave={createInquiry}
                onCancel={() => setShowForm(false)}
                formError={formError}
                mergeFields={extractedFields}
                mergeRevision={extractRevision}
              />
            </div>
          </div>
        </div>
      )}

      {/* ── Inquiry Detail Drawer ── */}
      {selected && (
        <InquiryDrawer
          key={selected.id}   // a link can switch inquiry while the drawer is open: start from fresh state
          inquiry={selected}
          onClose={() => { setSelected(null); setDeepLink(null); }}
          onUpdate={updated => {
            // A handler who hands the inquiry on may no longer be a party to it — close it instead of leaving a dead drawer.
            if (isStaff && agents.length > 0 && !isInquiryParty(updated, user?.email, myAgentCode)) {
              setSelected(null);
              setInquiries(prev => prev.filter(i => i.id !== updated.id));
              return;
            }
            setSelected(updated);
            setInquiries(prev => prev.map(i => i.id === updated.id ? updated : i));
          }}
          deepLink={deepLink}
          agents={agents}
          onAgentAdded={a => setAgents(prev => [...prev, a].sort((x, y) => x.agent_code.localeCompare(y.agent_code)))}
        />
      )}

      {/* ── Staff Reassignment Guardrail Modal ── */}
      {guardrail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-sm mx-4 bg-[#111] border border-[#2a2a2a] rounded-2xl shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 bg-[#0d0d0d] border-b border-[#1e1e1e] flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0">
                <svg className="w-4 h-4 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                </svg>
              </div>
              <div>
                <p className="text-sm font-semibold text-[#e0e0e0]">Record Already Assigned</p>
                <p className="text-[11px] text-[#555] mt-0.5">{guardrail.ref_no}</p>
              </div>
            </div>

            {/* Assignment detail tile */}
            <div className="px-5 py-4 space-y-3">
              <div className="rounded-xl bg-[#181818] border border-[#2a2a2a] p-4 space-y-3">
                <div>
                  <p className="text-[10px] font-medium text-[#555] uppercase tracking-widest mb-0.5">Assigned Staff</p>
                  <p className="text-sm font-semibold text-[#e0e0e0]">{guardrail.staff_name ?? '—'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-medium text-[#555] uppercase tracking-widest mb-0.5">Email</p>
                  <p className="text-sm text-[#94a3b8] font-mono">{guardrail.staff_email ?? '—'}</p>
                </div>
                {guardrail.staff_assigned_at && (
                  <div>
                    <p className="text-[10px] font-medium text-[#555] uppercase tracking-widest mb-0.5">Assigned At</p>
                    <p className="text-sm text-[#666]">{new Date(guardrail.staff_assigned_at).toLocaleString('en-QA', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-amber-500/5 border border-amber-500/20 px-4 py-3">
                <p className="text-[12px] text-amber-400/90 leading-relaxed">
                  This inquiry is managed by another staff member. To request reassignment, please contact an <span className="font-semibold">Administrator</span>.
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 pb-5">
              <button
                type="button"
                onClick={() => setGuardrail(null)}
                className="w-full py-2.5 text-sm font-semibold text-[#0f0f0f] bg-amber-500 hover:bg-amber-400 rounded-xl transition-colors"
              >
                Understood
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
