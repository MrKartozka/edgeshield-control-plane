import crypto from 'node:crypto';
import { getDb, getSystemState, recordAuditDb } from './db';
import { evaluateAndPersistRequest, listWafRules, type EvaluatedLog } from './waf-engine';
import type { RuleAction, TelemetrySnapshot, TrafficPoint } from './mock-engine';
import type { Timeframe } from './i18n';

export type TrafficScenario = 'normal' | 'auth_bruteforce' | 'http_flood';

export interface AgentFinding {
  severity: 'ok' | 'warn' | 'critical';
  summary: string;
  targetPath: string | null;
  topIp: string | null;
  leakedCount: number;
  blockedCount: number;
  proposedRule: {
    name: string;
    path: string;
    method: 'POST' | 'GET' | 'ANY';
    threshold: number;
    action: RuleAction;
  } | null;
}

export interface AgentStatusSnapshot {
  probe: { status: string; scenario: TrafficScenario; lastBatchCount: number };
  detector: { status: string; finding: AgentFinding };
  responder: { status: string; autopilot: boolean; engine: 'local-llm' | 'heuristic'; lastAction: string };
}

export interface AuditEntry {
  id: number;
  timestamp: string;
  actor: string;
  actorRole: string;
  eventType: string;
  target: string;
  details: string;
}

const LEGIT_PATHS = ['/api/v2/orders', '/api/profile/session', '/assets/app.bundle.js', '/api/search?q=catalog'];
const LEGIT_COUNTRIES = ['RU', 'DE', 'NL', 'FI', 'SG'];
const BOT_IPS = ['185.220.101.44', '91.199.212.52', '45.148.10.91'];

/**
 * Агент 1 — Traffic Probe Agent:
 * Генерирует реальную пачку входящих запросов по текущему сценарию и прогоняет КАЖДЫЙ запрос
 * через настоящий WAF-движок и запись в SQLite.
 */
export function runTrafficProbeAgent(batchSize = 4): { scenario: TrafficScenario; events: EvaluatedLog[] } {
  const scenario = getSystemState('traffic_scenario', 'normal') as TrafficScenario;
  const events: EvaluatedLog[] = [];

  for (let i = 0; i < batchSize; i++) {
    const isAttackReq =
      scenario === 'auth_bruteforce'
        ? i < 3
        : scenario === 'http_flood'
          ? i < 3
          : Math.random() < 0.22;

    if (isAttackReq && scenario === 'auth_bruteforce') {
      events.push(
        evaluateAndPersistRequest({
          ip: BOT_IPS[i % BOT_IPS.length],
          asn: 'AS24940 Hetzner',
          country: 'DE',
          method: 'POST',
          path: '/api/auth/login',
          protocol: 'HTTP/2',
          userAgent: 'python-httpx/0.28.1 (credential-bot)',
          agentSource: 'probe-agent:auth-bot',
          isBot: true,
        }),
      );
    } else if (isAttackReq && scenario === 'http_flood') {
      events.push(
        evaluateAndPersistRequest({
          ip: BOT_IPS[(i + 1) % BOT_IPS.length],
          asn: 'AS14061 DigitalOcean',
          country: 'NL',
          method: 'GET',
          path: '/api/search?q=flood-' + (i + 1),
          protocol: 'HTTP/2',
          userAgent: 'Go-http-client/2.0 (flood)',
          agentSource: 'probe-agent:flood-bot',
          isBot: true,
        }),
      );
    } else if (isAttackReq) {
      events.push(
        evaluateAndPersistRequest({
          ip: BOT_IPS[0],
          asn: 'AS14061 DigitalOcean',
          country: 'US',
          method: 'POST',
          path: '/api/checkout/confirm',
          protocol: 'HTTP/2',
          userAgent: 'curl/8.11.0',
          agentSource: 'probe-agent:scanner',
          isBot: true,
        }),
      );
    } else {
      const c = LEGIT_COUNTRIES[Math.floor(Math.random() * LEGIT_COUNTRIES.length)];
      events.push(
        evaluateAndPersistRequest({
          ip: `95.165.${10 + (i % 40)}.${20 + Math.floor(Math.random() * 200)}`,
          asn: 'AS12389 Rostelecom',
          country: c,
          method: 'GET',
          path: LEGIT_PATHS[Math.floor(Math.random() * LEGIT_PATHS.length)],
          protocol: 'HTTP/3',
          userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0',
          agentSource: 'probe-agent:legit',
          isBot: false,
        }),
      );
    }
  }

  return { scenario, events };
}

/**
 * Агент 2 — Anomaly Detector Agent:
 * Анализирует реальные записи SQLite traffic_logs за последние 45 секунд,
 * выявляет пробитие (200 OK от ботов) или всплеск блокировок.
 */
export function runAnomalyDetectorAgent(): AgentFinding {
  const db = getDb();
  const since = Date.now() - 45_000;

  const recent = db
    .prepare(
      `SELECT ip, path, status, action, agent_source
       FROM traffic_logs
       WHERE created_at >= ?`,
    )
    .all(since) as unknown as {
    ip: string;
    path: string;
    status: number;
    action: string;
    agent_source: string;
  }[];

  const leaked = recent.filter(r => r.status === 200 && r.agent_source.includes('bot'));
  const blocked = recent.filter(r => r.action !== 'allow');

  if (leaked.length >= 2) {
    const topPath = leaked[0].path.split('?')[0];
    const topIp = leaked[0].ip;
    const isAuth = topPath.startsWith('/api/auth');
    return {
      severity: 'critical',
      summary: `Обнаружено пробитие защиты: ${leaked.length} бот-запросов прошли с 200 OK на ${topPath} (IP ${topIp})`,
      targetPath: topPath,
      topIp,
      leakedCount: leaked.length,
      blockedCount: blocked.length,
      proposedRule: {
        name: isAuth ? 'Auto-Guard: /api/auth Brute Force' : `Auto-Guard: ${topPath} Flood`,
        path: topPath,
        method: isAuth ? 'POST' : 'GET',
        threshold: isAuth ? 20 : 40,
        action: isAuth ? 'block' : 'rate_limit',
      },
    };
  }

  if (blocked.length >= 4) {
    const topPath = blocked[0].path.split('?')[0];
    return {
      severity: 'warn',
      summary: `Активная атака отражается: ${blocked.length} запросов заблокировано на ${topPath} за 45 с`,
      targetPath: topPath,
      topIp: blocked[0].ip,
      leakedCount: 0,
      blockedCount: blocked.length,
      proposedRule: null,
    };
  }

  return {
    severity: 'ok',
    summary: `Трафик стабилен (${recent.length} событий за 45 с, пробитий нет)`,
    targetPath: null,
    topIp: null,
    leakedCount: 0,
    blockedCount: blocked.length,
    proposedRule: null,
  };
}

/**
 * Агент 3 — WAF Responder / AI Copilot Agent:
 * Если локально поднят llama-server (Qwen3.5 на 127.0.0.1:8080), запрашивает живой разбор у локальной LLM;
 * иначе использует встроенный детерминированный синтезатор. При Autopilot = ON реально применяет правило в SQLite!
 */
export async function runWafResponderAgent(applyIfProposed: boolean, actor = 'waf-responder-agent'): Promise<{
  engine: 'local-llm' | 'heuristic';
  analysis: string;
  appliedRuleName: string | null;
  finding: AgentFinding;
}> {
  const finding = runAnomalyDetectorAgent();
  let engine: 'local-llm' | 'heuristic' = 'heuristic';
  let analysis = finding.summary;

  // Проверяем локальный llama-server (короткий таймаут 1200 мс, чтобы не тормозить UI)
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1200);
    const res = await fetch('http://127.0.0.1:8080/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: 'local',
        max_tokens: 90,
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content: 'Ты инженер AntiDDoS WAF. Дай 1 короткое предложение на русском с вердиктом по логам.',
          },
          { role: 'user', content: finding.summary },
        ],
      }),
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const text = json.choices?.[0]?.message?.content?.trim();
      if (text) {
        engine = 'local-llm';
        analysis = text;
      }
    }
  } catch {
    // Локальный llama-server не запущен — работаем через встроенный анализатор
  }

  let appliedRuleName: string | null = null;
  if (applyIfProposed && finding.proposedRule) {
    const db = getDb();
    const p = finding.proposedRule;
    const existing = listWafRules().find(r => r.path === p.path && r.action === p.action);
    if (existing && !existing.enabled) {
      db.prepare('UPDATE waf_rules SET enabled = 1, updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        existing.id,
      );
      recordAuditDb(
        db,
        actor,
        'agent',
        'AGENT_MITIGATION',
        existing.name,
        `Re-enabled rule automatically after ${finding.leakedCount} leaked bot requests (${engine})`,
      );
      appliedRuleName = existing.name;
    } else if (!existing) {
      const id = `waf-ai-${crypto.randomBytes(3).toString('hex')}`;
      const expr = `http.path starts_with "${p.path}" && http.method == "${p.method}" && rate(10s) > ${p.threshold}`;
      db.prepare(`
        INSERT INTO waf_rules (id, priority, name, expression, path, method, country, threshold, action, enabled, hits_total, created_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
      `).run(id, 5, p.name, expr, p.path, p.method, 'ANY', p.threshold, p.action, actor, new Date().toISOString());
      recordAuditDb(
        db,
        actor,
        'agent',
        'AGENT_MITIGATION',
        p.name,
        `Deployed new rule ${expr} (${engine})`,
      );
      appliedRuleName = p.name;
    }
  }

  return { engine, analysis, appliedRuleName, finding };
}

export function listRecentAudit(limit = 20): AuditEntry[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, timestamp, actor, actor_role, event_type, target, details FROM audit_log ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as {
    id: number;
    timestamp: string;
    actor: string;
    actor_role: string;
    event_type: string;
    target: string;
    details: string;
  }[];
  return rows.map(r => ({
    id: r.id,
    timestamp: r.timestamp,
    actor: r.actor,
    actorRole: r.actor_role,
    eventType: r.event_type,
    target: r.target,
    details: r.details,
  }));
}

export interface LiveTelemetryPayload extends TelemetrySnapshot {
  totalLogsInDb: number;
  uptimeSec: number;
  underAttack: boolean;
  scenario: TrafficScenario;
  autopilot: boolean;
}

/**
 * Реальная агрегация метрик из SQLite traffic_logs (никаких статических фейков).
 */
export function buildLiveTelemetryFromDb(timeframe: Timeframe): LiveTelemetryPayload {
  const db = getDb();
  const underAttack = getSystemState('under_attack', '0') === '1';
  const scenario = getSystemState('traffic_scenario', 'normal') as TrafficScenario;
  const autopilot = getSystemState('autopilot_enabled', '0') === '1';

  const totalLogsInDb = (db.prepare('SELECT COUNT(*) as c FROM traffic_logs').get() as { c: number }).c;
  const recent = db
    .prepare(
      `SELECT created_at, timestamp, country, action, rule_name, latency_ms
       FROM traffic_logs
       ORDER BY seq DESC
       LIMIT 240`,
    )
    .all() as unknown as {
    created_at: number;
    timestamp: string;
    country: string;
    action: string;
    rule_name: string;
    latency_ms: number;
  }[];

  const ordered = [...recent].reverse();
  const buckets = Math.min(24, Math.max(1, ordered.length));
  const series: TrafficPoint[] = [];

  for (let i = 0; i < buckets; i++) {
    const start = Math.floor((i * ordered.length) / buckets);
    const end = Math.max(start + 1, Math.floor(((i + 1) * ordered.length) / buckets));
    const slice = ordered.slice(start, end);
    const legit = slice.filter(r => r.action === 'allow').length;
    const mitigated = slice.length - legit;
    const p95 = slice.length
      ? [...slice].sort((a, b) => a.latency_ms - b.latency_ms)[Math.floor(slice.length * 0.95)]?.latency_ms ?? 8.2
      : 8.2;
    series.push({
      label: slice[slice.length - 1]?.timestamp ?? `-${buckets - i}`,
      legitRps: legit * 120,
      mitigatedRps: mitigated * 120,
      p95Ms: Number(p95.toFixed(1)),
    });
  }

  const latest = series[series.length - 1] ?? { legitRps: 0, mitigatedRps: 0, p95Ms: 8.0 };
  const totalRecent = Math.max(1, ordered.length);
  const mitigatedRecent = ordered.filter(r => r.action !== 'allow');

  // Реальное распределение по правилам-векторам из БД
  const vectorMap = new Map<string, number>();
  for (const r of mitigatedRecent) {
    vectorMap.set(r.rule_name, (vectorMap.get(r.rule_name) ?? 0) + 1);
  }
  const totalMit = Math.max(1, mitigatedRecent.length);
  const vectors = [...vectorMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name, count]) => ({
      name,
      share: Math.round((count / totalMit) * 100),
      rps: count * 120,
    }));

  // Реальное распределение по регионам из БД
  const regMap = new Map<string, number>();
  for (const r of ordered) {
    regMap.set(r.country, (regMap.get(r.country) ?? 0) + 1);
  }
  const regions = [...regMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([code, count]) => ({
      code,
      name: `${code} Edge PoP`,
      share: Math.round((count / totalRecent) * 100),
    }));

  return {
    timeframe,
    currentRps: latest.legitRps,
    blockedRps: latest.mitigatedRps,
    mitigationRate: Number(((mitigatedRecent.length / totalRecent) * 100).toFixed(1)),
    p95LatencyMs: latest.p95Ms,
    series,
    vectors,
    regions,
    totalLogsInDb,
    uptimeSec: Math.round(process.uptime()),
    underAttack,
    scenario,
    autopilot,
  };
}
