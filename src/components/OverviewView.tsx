'use client';

import { useState } from 'react';
import { Activity, ShieldAlert, Gauge, SlidersHorizontal, Bot, Radio, Cpu, ShieldCheck, HelpCircle } from 'lucide-react';
import { COPY } from '@/lib/i18n';
import type { LiveTelemetryPayload, TrafficScenario } from '@/lib/agents';
import { useControlStore } from '@/store/useControlStore';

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
  } = useControlStore();

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const t = COPY[locale];
  const isAdmin = user?.role === 'admin';
  const snap = liveTelemetry ?? initialTelemetry;
  const activeRulesCount = rules.filter(r => r.enabled).length;

  const w = 720;
  const h = 248;
  const padL = 52;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxVal = Math.max(240, ...snap.series.map(p => Math.max(p.legitRps, p.mitigatedRps)));
  const niceMax = Math.ceil(maxVal / 120) * 120;
  const stepX = plotW / Math.max(1, snap.series.length - 1);

  const coords = snap.series.map((p, i) => {
    const x = padL + i * stepX;
    const yLegit = padT + plotH - (p.legitRps / niceMax) * plotH;
    const yMit = padT + plotH - (p.mitigatedRps / niceMax) * plotH;
    return { x, yLegit, yMit, point: p };
  });

  const legitPts = coords.map(c => `${c.x.toFixed(1)},${c.yLegit.toFixed(1)}`);
  const mitigatedPts = coords.map(c => `${c.x.toFixed(1)},${c.yMit.toFixed(1)}`);
  const legitArea = `M ${padL},${padT + plotH} L ${legitPts.join(' L ')} L ${w - padR},${padT + plotH} Z`;
  const mitigatedArea = `M ${padL},${padT + plotH} L ${mitigatedPts.join(' L ')} L ${w - padR},${padT + plotH} Z`;

  const hovered = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const midIdx = Math.floor(coords.length / 2);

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

      {/* Интерактивный график с осями и тултипом + векторы атак и регионы */}
      <div className="overview-grid">
        <section className="card">
          <div className="card-head">
            <div>
              <h2 className="card-title">{t.trafficTitle}</h2>
              <p className="card-sub">
                {hovered
                  ? `${hovered.point.label} · ${t.legendLegit}: ${hovered.point.legitRps} rps · ${t.legendMitigated}: ${hovered.point.mitigatedRps} rps · P95: ${hovered.point.p95Ms} ms`
                  : locale === 'ru'
                    ? 'Наведите на график, чтобы увидеть точные значения по времени'
                    : 'Hover over the chart to inspect exact values per time bucket'}
              </p>
            </div>
            <div className="legend">
              <span className="legend-item">
                <span className="legend-dot" style={{ background: 'var(--aqua)' }} />
                {t.legendLegit}
              </span>
              <span className="legend-item">
                <span className="legend-dot" style={{ background: 'var(--danger)' }} />
                {t.legendMitigated}
              </span>
            </div>
          </div>

          <div className="chart-wrap">
            <svg
              viewBox={`0 0 ${w} ${h}`}
              className="chart-svg"
              role="img"
              aria-label={t.trafficTitle}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <defs>
                <linearGradient id="legitGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#7ed4e6" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#7ed4e6" stopOpacity="0.01" />
                </linearGradient>
                <linearGradient id="mitGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f47c8a" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#f47c8a" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {[0, 0.5, 1].map(r => {
                const y = padT + (1 - r) * plotH;
                const val = Math.round(niceMax * r);
                return (
                  <g key={r}>
                    <line
                      x1={padL}
                      x2={w - padR}
                      y1={y}
                      y2={y}
                      stroke="rgba(133, 206, 209, 0.1)"
                      strokeDasharray={r === 0 ? undefined : '3 4'}
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill="#66808a"
                      fontSize="10.5"
                      fontFamily="var(--font-mono), monospace"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              <path d={legitArea} fill="url(#legitGrad)" />
              <polyline fill="none" stroke="#7ed4e6" strokeWidth="2.2" points={legitPts.join(' ')} />

              <path d={mitigatedArea} fill="url(#mitGrad)" />
              <polyline fill="none" stroke="#f47c8a" strokeWidth="2.2" points={mitigatedPts.join(' ')} />

              {/* Метки времени по оси X */}
              {[0, midIdx, coords.length - 1]
                .filter((idx, i, arr) => coords[idx] && arr.indexOf(idx) === i)
                .map(idx => (
                  <text
                    key={idx}
                    x={coords[idx].x}
                    y={h - 8}
                    textAnchor={idx === 0 ? 'start' : idx === coords.length - 1 ? 'end' : 'middle'}
                    fill="#66808a"
                    fontSize="10.5"
                    fontFamily="var(--font-mono), monospace"
                  >
                    {coords[idx].point.label}
                  </text>
                ))}

              {/* Интерактивная линия наведения и точки */}
              {hovered && (
                <g>
                  <line
                    x1={hovered.x}
                    x2={hovered.x}
                    y1={padT}
                    y2={padT + plotH}
                    stroke="rgba(126, 212, 230, 0.45)"
                    strokeDasharray="3 3"
                  />
                  <circle cx={hovered.x} cy={hovered.yLegit} r="4.5" fill="#7ed4e6" stroke="#070c10" strokeWidth="1.5" />
                  <circle cx={hovered.x} cy={hovered.yMit} r="4.5" fill="#f47c8a" stroke="#070c10" strokeWidth="1.5" />
                </g>
              )}

              {/* Невидимые зоны наведения по каждой точке */}
              {coords.map((c, i) => (
                <rect
                  key={i}
                  x={c.x - stepX / 2}
                  y={padT}
                  width={Math.max(12, stepX)}
                  height={plotH}
                  fill="transparent"
                  style={{ cursor: 'crosshair' }}
                  onMouseEnter={() => setHoverIdx(i)}
                />
              ))}
            </svg>
          </div>
        </section>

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
