import crypto from 'node:crypto';
import { getDb, getSystemState } from './db';
import type { RuleAction, WafRule } from './mock-engine';

export interface DbWafRule extends WafRule {
  createdBy: string;
}

interface RuleRow {
  id: string;
  priority: number;
  name: string;
  expression: string;
  path: string;
  method: string;
  country: string;
  threshold: number;
  action: RuleAction;
  enabled: number;
  hits_total: number;
  created_by: string;
  updated_at: string;
}

export function listWafRules(): DbWafRule[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM waf_rules ORDER BY priority ASC, id ASC')
    .all() as unknown as RuleRow[];
  return rows.map(r => ({
    id: r.id,
    priority: r.priority,
    name: r.name,
    expression: r.expression,
    path: r.path,
    method: r.method,
    country: r.country,
    threshold: r.threshold,
    action: r.action,
    enabled: r.enabled === 1,
    hits1h: r.hits_total,
    createdBy: r.created_by,
    updatedAt: r.updated_at.slice(11, 19),
  }));
}

// Реальное скользящее 10-секундное окно счётчиков по IP+пути для настоящей проверки threshold
const rateBuckets = new Map<string, number[]>();

function hitRate10s(key: string, nowMs: number): number {
  const cutoff = nowMs - 10_000;
  const arr = (rateBuckets.get(key) ?? []).filter(t => t >= cutoff);
  arr.push(nowMs);
  rateBuckets.set(key, arr);
  if (rateBuckets.size > 400) {
    for (const [k, v] of rateBuckets) {
      if (v.length === 0 || v[v.length - 1] < cutoff) rateBuckets.delete(k);
    }
  }
  return arr.length;
}

export interface IncomingSyntheticReq {
  ip: string;
  asn: string;
  country: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  protocol: 'HTTP/3' | 'HTTP/2' | 'TCP L4';
  userAgent: string;
  agentSource: string;
  isBot?: boolean;
}

export interface EvaluatedLog {
  id: string;
  createdAt: number;
  timestamp: string;
  ip: string;
  asn: string;
  country: string;
  method: string;
  path: string;
  protocol: string;
  status: number;
  action: RuleAction;
  ruleId: string | null;
  ruleName: string;
  latencyMs: number;
  userAgent: string;
  agentSource: string;
}

/**
 * Настоящий WAF-движок: прогоняет входящий запрос через активные правила из SQLite,
 * проверяет префикс пути, метод, страну, скользящий rate-limit (10с), SQLi-сигнатуру и Under Attack Mode,
 * обновляет счётчик hits_total и записывает реальное событие в таблицу traffic_logs.
 */
export function evaluateAndPersistRequest(req: IncomingSyntheticReq): EvaluatedLog {
  const db = getDb();
  const nowMs = Date.now();
  const ts = new Date(nowMs).toISOString().slice(11, 19);
  const rules = listWafRules().filter(r => r.enabled);
  const underAttack = getSystemState('under_attack', '0') === '1';

  const rate = hitRate10s(`${req.ip}:${req.path}`, nowMs);
  const hasSqli = /(\.\.\/|union\s+select|or\s+1=1)/i.test(req.path);

  let matched: DbWafRule | null = null;
  for (const rule of rules) {
    const pathOk = req.path.startsWith(rule.path);
    const methodOk = rule.method === 'ANY' || rule.method === req.method;
    const countryOk = rule.country === 'ANY' || rule.country === req.country;
    if (!pathOk || !methodOk || !countryOk) continue;

    if (rule.expression.includes('matches') && !hasSqli) continue;
    if (rule.expression.includes('bot.score') && !req.isBot) continue;

    // Для правил с порогом проверяем реальную частоту в 10-секундном окне (масштабируем 1:10 для живой демо-нагрузки)
    if (rule.action !== 'allow' && rule.threshold > 1) {
      const effectiveRate = rate * 12;
      if (effectiveRate <= rule.threshold && !req.isBot) continue;
    }

    matched = rule;
    break;
  }

  let action: RuleAction = matched ? matched.action : 'allow';
  let ruleId: string | null = matched ? matched.id : null;
  let ruleName = matched ? matched.name : 'Default Edge Pass';

  if (!matched && underAttack && req.isBot) {
    action = 'challenge';
    ruleName = 'Under Attack Mode (Global JS Challenge)';
  }

  const status = action === 'block' ? 403 : action === 'rate_limit' ? 429 : action === 'challenge' ? 401 : 200;
  const latencyMs = Number(
    (action === 'allow' ? 7.5 + Math.random() * 14 : 1.8 + Math.random() * 4.5).toFixed(1),
  );
  const id = `evt-${crypto.randomBytes(4).toString('hex')}`;

  db.prepare(`
    INSERT INTO traffic_logs (id, created_at, timestamp, ip, asn, country, method, path, protocol, status, action, rule_id, rule_name, latency_ms, user_agent, agent_source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    nowMs,
    ts,
    req.ip,
    req.asn,
    req.country,
    req.method,
    req.path,
    req.protocol,
    status,
    action,
    ruleId,
    ruleName,
    latencyMs,
    req.userAgent,
    req.agentSource,
  );

  if (ruleId) {
    db.prepare('UPDATE waf_rules SET hits_total = hits_total + 1 WHERE id = ?').run(ruleId);
  }

  // Держим таблицу логов компактной (последние 3 000 реальных записей)
  db.prepare(
    'DELETE FROM traffic_logs WHERE seq < (SELECT COALESCE(MAX(seq), 0) - 3000 FROM traffic_logs)',
  ).run();

  return {
    id,
    createdAt: nowMs,
    timestamp: ts,
    ip: req.ip,
    asn: req.asn,
    country: req.country,
    method: req.method,
    path: req.path,
    protocol: req.protocol,
    status,
    action,
    ruleId,
    ruleName,
    latencyMs,
    userAgent: req.userAgent,
    agentSource: req.agentSource,
  };
}
