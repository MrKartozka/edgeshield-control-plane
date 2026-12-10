'use client';

import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Activity,
  Shield,
  SlidersHorizontal,
  ScrollText,
  Users,
  AlertTriangle,
  X,
} from 'lucide-react';
import { COPY, type NavTab } from '@/lib/i18n';
import type { AuditEntry, LiveTelemetryPayload } from '@/lib/agents';
import type { SessionUser } from '@/lib/auth';
import type { WafRule } from '@/lib/mock-engine';
import { useControlStore } from '@/store/useControlStore';
import { OverviewView } from './OverviewView';
import { RulesView } from './RulesView';
import { LogsView } from './LogsView';
import { AccessView } from './AccessView';

interface ShellProps {
  initialUser: SessionUser | null;
  initialTelemetry: LiveTelemetryPayload;
  initialRules: WafRule[];
  initialAudit: AuditEntry[];
}

export function ControlPlaneShell({
  initialUser,
  initialTelemetry,
  initialRules,
  initialAudit,
}: ShellProps) {
  const {
    locale,
    user,
    activeTab,
    underAttack,
    sseConnected,
    totalLogsInDb,
    apiNotice,
    hydrate,
    applyStreamTick,
    setSseConnected,
    setLocale,
    setActiveTab,
    toggleUnderAttack,
    clearNotice,
  } = useControlStore(
    useShallow(s => ({
      locale: s.locale,
      user: s.user,
      activeTab: s.activeTab,
      underAttack: s.underAttack,
      sseConnected: s.sseConnected,
      totalLogsInDb: s.liveTelemetry?.totalLogsInDb,
      apiNotice: s.apiNotice,
      hydrate: s.hydrate,
      applyStreamTick: s.applyStreamTick,
      setSseConnected: s.setSseConnected,
      setLocale: s.setLocale,
      setActiveTab: s.setActiveTab,
      toggleUnderAttack: s.toggleUnderAttack,
      clearNotice: s.clearNotice,
    })),
  );

  const hydratedRef = useRef(false);
  useEffect(() => {
    if (!hydratedRef.current) {
      hydratedRef.current = true;
      hydrate({
        user: initialUser,
        telemetry: initialTelemetry,
        rules: initialRules,
        audit: initialAudit,
      });
    }
  }, [hydrate, initialAudit, initialRules, initialTelemetry, initialUser]);

  // Настоящий live SSE-поток от 3 бэкенд-агентов и SQLite
  useEffect(() => {
    const es = new EventSource('/api/stream');
    es.onopen = () => setSseConnected(true);
    es.onmessage = e => {
      try {
        const data = JSON.parse(e.data);
        applyStreamTick(data);
      } catch {
        // ignore
      }
    };
    es.onerror = () => setSseConnected(false);
    return () => {
      es.close();
    };
  }, [applyStreamTick, setSseConnected]);

  const t = COPY[locale];
  const isAdmin = user?.role === 'admin';
  const dbRows = totalLogsInDb ?? initialTelemetry.totalLogsInDb;

  const navItems: { id: NavTab; label: string; icon: typeof Activity }[] = [
    { id: 'overview', label: t.navOverview, icon: Activity },
    { id: 'rules', label: t.navRules, icon: SlidersHorizontal },
    { id: 'logs', label: t.navLogs, icon: ScrollText },
    { id: 'access', label: t.navAccess, icon: Users },
  ];

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Sidebar Navigation">
        <div>
          <div className="brand">
            <div className="brand-icon">
              <Shield size={18} />
            </div>
            <div>
              <div className="brand-name">EdgeShield</div>
              <div className="brand-sub mono">{t.brandSub}</div>
            </div>
          </div>

          <nav className="nav-list">
            {navItems.map(item => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-btn${activeTab === item.id ? ' is-active' : ''}`}
                  aria-current={activeTab === item.id ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="sidebar-foot">
          <div className="cluster-pill">
            <span className="dot-ok" aria-hidden="true" />
            <span className="mono" style={{ fontSize: 11.5 }}>
              SQLite WAL · {sseConnected ? 'SSE LIVE' : 'CONNECTING'} · {dbRows}
            </span>
          </div>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <div className="topbar-left">
            <div className="mobile-brand">
              <Shield size={16} color="var(--aqua)" />
              <span>EdgeShield</span>
            </div>

            <button
              type="button"
              className={`role-chip mono${isAdmin ? ' is-admin' : ''}`}
              onClick={() => setActiveTab('access')}
              title={t.navAccess}
            >
              {user ? `${user.role.toUpperCase()} · ${user.email.split('@')[0]}` : locale === 'ru' ? 'ВОЙТИ (RBAC)' : 'SIGN IN'}
            </button>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className={`attack-btn${underAttack ? ' is-on' : ''}`}
              disabled={!isAdmin}
              title={!isAdmin ? t.viewerLock : t.underAttackHint}
              onClick={() => void toggleUnderAttack()}
            >
              <AlertTriangle size={14} color={underAttack ? 'var(--danger)' : 'var(--warn)'} />
              <span className="attack-label">{t.underAttack}</span>
              <span className="mono">{underAttack ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              className="lang-btn mono"
              onClick={() => setLocale(locale === 'ru' ? 'en' : 'ru')}
            >
              {locale.toUpperCase()}
            </button>
          </div>
        </header>

        <main className="content">
          {apiNotice && (
            <div className="undo-toast" role="status">
              <span>{apiNotice}</span>
              <button type="button" className="ghost-btn" aria-label="Close" onClick={clearNotice}>
                <X size={13} />
              </button>
            </div>
          )}

          {activeTab === 'overview' && <OverviewView initialTelemetry={initialTelemetry} />}
          {activeTab === 'rules' && <RulesView />}
          {activeTab === 'logs' && <LogsView />}
          {activeTab === 'access' && <AccessView />}
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Mobile Navigation">
        {navItems.map(item => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`mobile-nav-btn${activeTab === item.id ? ' is-active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              <Icon size={17} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
