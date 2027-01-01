/** Inquiry escalation rules: days in a status before a Warning and a Critical alert. Used by the escalation cron. */
export const ESCALATION: Record<string, { warn: number; crit: number } | null> = {
  new:         { warn: 1,  crit: 2  },
  contacted:   { warn: 3,  crit: 7  },
  viewing:     { warn: 7,  crit: 14 },
  negotiating: { warn: 14, crit: 30 },
  won:         null,
  lost:        null,
  cancelled:   null,
  closed:      null,
};

export const TERMINAL = new Set(['won', 'lost', 'cancelled', 'closed']);

export function tierFor(status: string, days: number): 'warn' | 'crit' | null {
  const t = ESCALATION[status];
  if (!t) return null;
  if (days >= t.crit) return 'crit';
  if (days >= t.warn) return 'warn';
  return null;
}
