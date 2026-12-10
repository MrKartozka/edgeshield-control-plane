'use client';

import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Activity, ShieldAlert, Gauge, SlidersHorizontal, Bot, Radio, Cpu, ShieldCheck, HelpCircle } from 'lucide-react';
import { COPY } from '@/lib/i18n';
import type { LiveTelemetryPayload, TrafficScenario } from '@/lib/agents';
import { useControlStore } from '@/store/useControlStore';
import { TrafficChart } from './TrafficChart';

export function OverviewView({ initialTelemetry }: { initialTelemetry: LiveTelemetryPayload }) {
  const {
    locale,
    user,
    liveTelemetry,
    underAttack,
    scenario,
    autopilot,
    sseConnected,
    agents,
    rules,
    setScenario,
    toggleAutopilot,
    runResponder,
  } = useControlStore(
    useShallow(s => ({
      locale: s.locale,
      user: s.user,
      liveTelemetry: s.liveTelemetry,
      underAttack: s.underAttack,
      scenario: s.scenario,
      autopilot: s.autopilot,
      sseConnected: s.sseConnected,
      agents: s.agents,
      rules: s.rules,
      setScenario: s.setScenario,
      toggleAutopilot: s.toggleAutopilot,
      runResponder: s.runResponder,
    })),
  );

  const [guideOpen, setGuideOpen] = useState(false);

  const t = COPY[locale];
  const isAdmin = user?.role === 'admin';
  const snap = liveTelemetry ?? initialTelemetry;
  const activeRulesCount = rules.filter(r => r.enabled).length;

  const scenarios: { id: TrafficScenario; label: string }[] = [
    { id: 'normal', label: locale === 'ru' ? 'Нормальный трафик' : 'Normal' },
    { id: 'auth_bruteforce', label: locale === 'ru' ? 'Атака /api/auth' : 'Auth Brute Force' },
    { id: 'http_flood', label: 'HTTP Flood' },
  ];

  const finding = agents?.detector.finding;

  return (
    <div>
      <div className="view-head">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="view-title">{t.navOverview}</h1>
            <button
              type="button"
              className="ghost-btn"
              style={{ padding: '4px 10px', fontSize: 11.5 }}
              onClick={() => setGuideOpen(v => !v)}
              aria-expanded={guideOpen}
            >
              <HelpCircle size={13} />
              <span>{locale === 'ru' ? 'Что это?' : 'Guide'}</span>
            </button>
          </div>
          <p className="view-sub">
            {locale === 'ru'
              ? `Панель защиты веб-трафика (AntiDDoS / WAF) · SQLite WAL (${snap.totalLogsInDb} событий)`
              : `Web Traffic Protection Panel (AntiDDoS / WAF) · SQLite WAL (${snap.totalLogsInDb} events)`}
          </p>
        </div>

        <div className="seg-group" role="tablist" aria-label="Traffic Scenario">
          {scenarios.map(s => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={scenario === s.id}
              disabled={!isAdmin}
              title={!isAdmin ? t.viewerLock : undefined}
              className={`seg-btn${scenario === s.id ? ' is-active' : ''}`}
              onClick={() => void setScenario(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {guideOpen && (
        <div className="card" style={{ marginBottom: 16, display: 'grid', gap: 6, fontSize: 13, color: 'var(--ink-muted)' }}>
          <strong style={{ color: 'var(--ink)' }}>
            {locale === 'ru' ? 'Как работает EdgeShield Control Plane' : 'How EdgeShield Control Plane works'}
          </strong>
          <div>
            {locale === 'ru'
              ? '• RPS (requests/sec) — скорость входящего трафика. Бирюзовая линия — чистые пользователи (200 OK), красная — заблокированные боты и атаки (403/429).'
              : '• RPS — requests per second. Aqua line = legitimate users (200 OK), red line = blocked attacks (403/429).'}
          </div>
          <div>
            {locale === 'ru'
              ? '• P95 задержка — время ответа 95% запросов через WAF-фильтр (в миллисекундах).'
              : '• P95 Latency — 95th percentile edge inspection latency in milliseconds.'}
          </div>
          <div>
            {locale === 'ru'
              ? '• Как проверить вживую: войдите как Admin (вкладка «Доступ»), выключите правило /api/auth во вкладке «Правила WAF», включите сценарий «Атака /api/auth» и посмотрите, как Anomaly Detector поймает пробитие, а WAF Responder его закроет.'
              : '• Live test: sign in as Admin (Access tab), disable the /api/auth rule, switch to Auth Brute Force, and watch Anomaly Detector + WAF Responder react.'}
          </div>
        </div>
      )}

      {/* Панель 3 реальных бэкенд-агентов */}
      <div className="agents-grid">
        <div className="card agent-card">
          <div className="kpi-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Radio size={14} color="var(--aqua)" />
              <strong>1. Traffic Probe Agent</strong>
            </span>
            <span className="badge badge--allow">{sseConnected ? 'LIVE' : 'SYNC'}</span>
          </div>
          <p className="card-sub" style={{ marginTop: 8 }}>
            {locale === 'ru'
              ? `Сценарий: ${scenario}. Прогоняет реальные запросы через WAF-движок и пишет в SQLite каждые 1.8 с.`
              : `Scenario: ${scenario}. Sends live requests through WAF engine into SQLite every 1.8s.`}
          </p>
        </div>

        <div className="card agent-card">
          <div className="kpi-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Cpu size={14} color={finding?.severity === 'critical' ? 'var(--danger)' : 'var(--warn)'} />
              <strong>2. Anomaly Detector</strong>
            </span>
            <span
              className={`badge ${
                finding?.severity === 'critical'
                  ? 'badge--block'
                  : finding?.severity === 'warn'
                    ? 'badge--challenge'
                    : 'badge--allow'
              }`}
            >
              {finding?.severity ?? 'ok'}
            </span>
          </div>
          <p className="card-sub" style={{ marginTop: 8 }}>
            {finding?.summary ?? (locale === 'ru' ? 'Сканирует SQLite за последние 45 с...' : 'Scanning SQLite last 45s...')}
          </p>
        </div>

        <div className="card agent-card">
          <div className="kpi-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Bot size={14} color="var(--aqua)" />
              <strong>3. WAF Responder</strong>
            </span>
            <span className="badge badge--rate_limit">
              {agents?.responder.engine === 'local-llm' ? 'Local LLM' : 'Heuristic'}
            </span>
          </div>
          <p className="card-sub" style={{ marginTop: 8 }}>
            {agents?.responder.lastAction ?? (locale === 'ru' ? 'Готов к автоматической защите' : 'Ready for mitigation')}
          </p>
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={autopilot ? 'primary-btn' : 'ghost-btn'}
              disabled={!isAdmin}
              onClick={() => void toggleAutopilot()}
            >
              <ShieldCheck size={13} />
              <span>Autopilot: {autopilot ? 'ON' : 'OFF'}</span>
            </button>
            {finding?.proposedRule && (
              <button
                type="button"
                className="primary-btn"
                disabled={!isAdmin}
                onClick={() => void runResponder(true)}
              >
                {locale === 'ru' ? 'Применить правило' : 'Apply Rule'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4 ключевых KPI из реальной БД */}
      <div className="kpi-grid">
        <div className="card" title={locale === 'ru' ? 'Легитимные запросы пользователей в секунду (HTTP 200)' : 'Legitimate requests per second (HTTP 200)'}>
          <div className="kpi-label">
            <span>{t.kpiRps}</span>
            <Activity size={15} />
          </div>
          <div className="kpi-val mono">{snap.currentRps.toLocaleString('ru-RU')} rps</div>
          <div className="kpi-meta is-aqua">
            {locale === 'ru' ? `Чистые запросы/с · uptime ${snap.uptimeSec}s` : `Clean req/s · uptime ${snap.uptimeSec}s`}
          </div>
        </div>

        <div className="card" title={locale === 'ru' ? 'Боты и аномалии, отбитые правилами WAF (403/429/401)' : 'Bots & attacks blocked by WAF rules'}>
          <div className="kpi-label">
            <span>{t.kpiBlocked}</span>
            <ShieldAlert size={15} />
          </div>
          <div className="kpi-val mono">{snap.blockedRps.toLocaleString('ru-RU')} rps</div>
          <div className="kpi-meta is-danger">
            {locale === 'ru' ? `${snap.mitigationRate}% трафика отфильтровано` : `${snap.mitigationRate}% mitigated`}
          </div>
        </div>

        <div className="card" title={locale === 'ru' ? '95% запросов проходят проверку WAF быстрее этого времени' : '95th percentile edge check latency'}>
          <div className="kpi-label">
            <span>{t.kpiLatency}</span>
            <Gauge size={15} />
          </div>
          <div className="kpi-val mono">{snap.p95LatencyMs} ms</div>
          <div className="kpi-meta is-ok">
            {locale === 'ru' ? 'Время проверки 95% запросов' : 'Real P95 from SQLite'}
          </div>
        </div>

        <div className="card" title={locale === 'ru' ? 'Включённые правила фильтрации из SQLite' : 'Active WAF rules stored in SQLite'}>
          <div className="kpi-label">
            <span>{t.kpiRules}</span>
            <SlidersHorizontal size={15} />
          </div>
          <div className="kpi-val mono">
            {activeRulesCount} / {rules.length}
          </div>
          <div className="kpi-meta">
            {underAttack ? 'Under Attack: ON' : locale === 'ru' ? 'Базовая политика WAF' : 'Baseline WAF policy'}
          </div>
        </div>
      </div>

      {/* Интерактивный график (изолированный memo-компонент, ховер не дёргает KPI/агентов) */}
      <div className="overview-grid">
        <TrafficChart
          series={snap.series}
          locale={locale}
          title={t.trafficTitle}
          legendLegit={t.legendLegit}
          legendMitigated={t.legendMitigated}
        />

        <div className="stack-col">
          <section className="card">
            <div className="card-head">
              <h2 className="card-title">{t.topVectorsTitle}</h2>
            </div>
            <div className="bar-list">
              {snap.vectors.length === 0 ? (
                <p className="card-sub">{locale === 'ru' ? 'Нет активных блокировок' : 'No active mitigations'}</p>
              ) : (
                snap.vectors.map(v => (
                  <div key={v.name}>
                    <div className="bar-row-top">
                      <span>{v.name}</span>
                      <span className="mono" style={{ color: 'var(--danger)' }}>
                        {v.rps.toLocaleString('ru-RU')} rps ({v.share}%)
                      </span>
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill is-danger" style={{ width: `${v.share}%` }} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">{t.topRegionsTitle}</h2>
            </div>
            <div className="bar-list">
              {snap.regions.map(r => (
                <div key={r.code}>
                  <div className="bar-row-top">
                    <span>
                      <strong className="mono" style={{ color: 'var(--aqua)', marginRight: 6 }}>
                        {r.code}
                      </strong>
                      {r.name}
                    </span>
                    <span className="mono">{r.share}%</span>
                  </div>
                  <div className="bar-track">
                    <div className="bar-fill" style={{ width: `${r.share}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
