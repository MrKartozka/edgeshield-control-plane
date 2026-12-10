'use client';

import { create } from 'zustand';
import type { Locale, NavTab, Timeframe } from '@/lib/i18n';
import type { RuleAction, WafRule } from '@/lib/mock-engine';
import type { AgentStatusSnapshot, AuditEntry, LiveTelemetryPayload, TrafficScenario } from '@/lib/agents';
import type { SessionUser } from '@/lib/auth';

export interface NewRuleDraft {
  name: string;
  path: string;
  method: string;
  country: string;
  threshold: number;
  action: RuleAction;
}

interface ControlPlaneState {
  locale: Locale;
  user: SessionUser | null;
  activeTab: NavTab;
  timeframe: Timeframe;
  underAttack: boolean;
  scenario: TrafficScenario;
  autopilot: boolean;
  sseConnected: boolean;
  liveTelemetry: LiveTelemetryPayload | null;
  agents: AgentStatusSnapshot | null;
  audit: AuditEntry[];
  rules: WafRule[];
  apiNotice: string | null;
  ruleDrawerOpen: boolean;
  selectedLogId: string | null;

  hydrate: (payload: {
    user: SessionUser | null;
    telemetry: LiveTelemetryPayload;
    rules: WafRule[];
    audit: AuditEntry[];
  }) => void;
  applyStreamTick: (payload: {
    telemetry: LiveTelemetryPayload;
    rules: WafRule[];
    audit: AuditEntry[];
    agents: AgentStatusSnapshot;
  }) => void;
  setSseConnected: (ok: boolean) => void;
  setLocale: (locale: Locale) => void;
  setActiveTab: (tab: NavTab) => void;
  setTimeframe: (tf: Timeframe) => void;
  setRuleDrawerOpen: (open: boolean) => void;
  setSelectedLogId: (id: string | null) => void;
  clearNotice: () => void;

  login: (email: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  toggleUnderAttack: () => Promise<void>;
  setScenario: (scenario: TrafficScenario) => Promise<void>;
  toggleAutopilot: () => Promise<void>;
  toggleRule: (id: string, nextEnabled: boolean) => Promise<void>;
  addRule: (draft: NewRuleDraft) => Promise<boolean>;
  deleteRule: (id: string) => Promise<void>;
  runResponder: (apply: boolean) => Promise<void>;
}

export function compileExpression(draft: NewRuleDraft): string {
  const parts = [`http.path starts_with "${draft.path}"`];
  if (draft.method !== 'ANY') parts.push(`http.method == "${draft.method}"`);
  if (draft.country !== 'ANY') parts.push(`ip.geo.country == "${draft.country}"`);
  if (draft.threshold > 0) parts.push(`rate(10s) > ${draft.threshold}`);
  return parts.join(' && ');
}

export const useControlStore = create<ControlPlaneState>((set, get) => ({
  locale: 'ru',
  user: null,
  activeTab: 'overview',
  timeframe: '1h',
  underAttack: false,
  scenario: 'normal',
  autopilot: false,
  sseConnected: false,
  liveTelemetry: null,
  agents: null,
  audit: [],
  rules: [],
  apiNotice: null,
  ruleDrawerOpen: false,
  selectedLogId: null,

  hydrate: ({ user, telemetry, rules, audit }) =>
    set({
      user,
      liveTelemetry: telemetry,
      underAttack: telemetry.underAttack,
      scenario: telemetry.scenario,
      autopilot: telemetry.autopilot,
      rules,
      audit,
    }),

  applyStreamTick: ({ telemetry, rules, audit, agents }) =>
    set({
      liveTelemetry: telemetry,
      underAttack: telemetry.underAttack,
      scenario: telemetry.scenario,
      autopilot: telemetry.autopilot,
      rules,
      audit,
      agents,
      sseConnected: true,
    }),

  setSseConnected: sseConnected => set({ sseConnected }),
  setLocale: locale => set({ locale }),
  setActiveTab: activeTab => set({ activeTab, selectedLogId: null }),
  setTimeframe: timeframe => set({ timeframe }),
  setRuleDrawerOpen: ruleDrawerOpen => set({ ruleDrawerOpen }),
  setSelectedLogId: selectedLogId => set({ selectedLogId }),
  clearNotice: () => set({ apiNotice: null }),

  login: async (email, password) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      set({ apiNotice: data.error || 'Ошибка входа' });
      return false;
    }
    set({ user: data.user, apiNotice: null });
    return true;
  },

  logout: async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    set({ user: null });
  },

  toggleUnderAttack: async () => {
    const next = !get().underAttack;
    const res = await fetch('/api/system', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ underAttack: next }),
    });
    const data = await res.json();
    if (!res.ok) {
      set({ apiNotice: `${res.status}: ${data.error}` });
      return;
    }
    set({ underAttack: data.underAttack, audit: data.audit, apiNotice: null });
  },

  setScenario: async scenario => {
    const res = await fetch('/api/system', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario }),
    });
    const data = await res.json();
    if (!res.ok) {
      set({ apiNotice: `${res.status}: ${data.error}` });
      return;
    }
    set({ scenario: data.scenario, audit: data.audit, apiNotice: null });
  },

  toggleAutopilot: async () => {
    const next = !get().autopilot;
    const res = await fetch('/api/system', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autopilot: next }),
    });
    const data = await res.json();
    if (!res.ok) {
      set({ apiNotice: `${res.status}: ${data.error}` });
      return;
    }
    set({ autopilot: data.autopilot, audit: data.audit, apiNotice: null });
  },

  toggleRule: async (id, nextEnabled) => {
    const res = await fetch(`/api/rules/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: nextEnabled }),
    });
    const data = await res.json();
    if (!res.ok) {
      set({ apiNotice: `${res.status}: ${data.error}` });
      return;
    }
    set({ rules: data.rules, apiNotice: null });
  },

  addRule: async draft => {
    const res = await fetch('/api/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
    });
    const data = await res.json();
    if (!res.ok) {
      set({ apiNotice: `${res.status}: ${data.error}` });
      return false;
    }
    set({ rules: data.rules, ruleDrawerOpen: false, apiNotice: null });
    return true;
  },

  deleteRule: async id => {
    const res = await fetch(`/api/rules/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      set({ apiNotice: `${res.status}: ${data.error}` });
      return;
    }
    set({ rules: data.rules, apiNotice: null });
  },

  runResponder: async apply => {
    const res = await fetch('/api/agents/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apply }),
    });
    const data = await res.json();
    if (!res.ok) {
      set({ apiNotice: `${res.status}: ${data.error}` });
      return;
    }
    set({
      rules: data.rules,
      audit: data.audit,
      apiNotice: data.appliedRuleName ? `Агент применил правило: ${data.appliedRuleName}` : data.analysis,
    });
  },
}));
