import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { INITIAL_RULES, getAllTrafficLogs } from './mock-engine';

declare global {
  // eslint-disable-next-line no-var
  var __edgeshieldDb: DatabaseSync | undefined;
}

export function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex')): string {
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function resolveDbPath(): string {
  const localDir = path.join(process.cwd(), 'data');
  try {
    fs.mkdirSync(localDir, { recursive: true });
    return path.join(localDir, 'edgeshield.db');
  } catch {
    return path.join('/tmp', 'edgeshield.db');
  }
}

export function getDb(): DatabaseSync {
  if (globalThis.__edgeshieldDb) return globalThis.__edgeshieldDb;

  const dbPath = resolveDbPath();
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'viewer')),
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS waf_rules (
      id TEXT PRIMARY KEY,
      priority INTEGER NOT NULL,
      name TEXT NOT NULL,
      expression TEXT NOT NULL,
      path TEXT NOT NULL,
      method TEXT NOT NULL,
      country TEXT NOT NULL,
      threshold INTEGER NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('block', 'challenge', 'rate_limit', 'allow')),
      enabled INTEGER NOT NULL DEFAULT 1,
      hits_total INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT 'system',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS traffic_logs (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT UNIQUE NOT NULL,
      created_at INTEGER NOT NULL,
      timestamp TEXT NOT NULL,
      ip TEXT NOT NULL,
      asn TEXT NOT NULL,
      country TEXT NOT NULL,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      protocol TEXT NOT NULL,
      status INTEGER NOT NULL,
      action TEXT NOT NULL,
      rule_id TEXT,
      rule_name TEXT NOT NULL,
      latency_ms REAL NOT NULL,
      user_agent TEXT NOT NULL,
      agent_source TEXT NOT NULL DEFAULT 'probe-agent'
    );

    CREATE INDEX IF NOT EXISTS idx_logs_created ON traffic_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_logs_action ON traffic_logs(action);

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at INTEGER NOT NULL,
      timestamp TEXT NOT NULL,
      actor TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      event_type TEXT NOT NULL,
      target TEXT NOT NULL,
      details TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Seed users once
  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (userCount === 0) {
    const now = new Date().toISOString();
    const insUser = db.prepare(
      'INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    insUser.run('usr-admin', 'admin@edgeshield.local', 'Alex Admin', 'admin', hashPassword('admin123'), now);
    insUser.run('usr-viewer', 'viewer@edgeshield.local', 'Elena Auditor', 'viewer', hashPassword('viewer123'), now);
  }

  // Seed system_state once
  const insState = db.prepare('INSERT OR IGNORE INTO system_state (key, value) VALUES (?, ?)');
  insState.run('under_attack', '0');
  insState.run('traffic_scenario', 'normal');
  insState.run('autopilot_enabled', '0');

  // Seed WAF rules once
  const rulesCount = (db.prepare('SELECT COUNT(*) as c FROM waf_rules').get() as { c: number }).c;
  if (rulesCount === 0) {
    const insRule = db.prepare(`
      INSERT INTO waf_rules (id, priority, name, expression, path, method, country, threshold, action, enabled, hits_total, created_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of INITIAL_RULES) {
      insRule.run(
        r.id,
        r.priority,
        r.name,
        r.expression,
        r.path,
        r.method,
        r.country,
        r.threshold,
        r.action,
        r.enabled ? 1 : 0,
        r.hits1h,
        'seed',
        new Date().toISOString(),
      );
    }
  }

  // Seed initial traffic logs once (so table & telemetry have real DB rows immediately)
  const logsCount = (db.prepare('SELECT COUNT(*) as c FROM traffic_logs').get() as { c: number }).c;
  if (logsCount === 0) {
    const seedLogs = getAllTrafficLogs().slice(0, 180).reverse();
    const nowMs = Date.now();
    const insLog = db.prepare(`
      INSERT OR IGNORE INTO traffic_logs (id, created_at, timestamp, ip, asn, country, method, path, protocol, status, action, rule_id, rule_name, latency_ms, user_agent, agent_source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    db.exec('BEGIN');
    try {
      seedLogs.forEach((l, idx) => {
        const tsMs = nowMs - (seedLogs.length - idx) * 1500;
        const d = new Date(tsMs);
        const ts = d.toISOString().slice(11, 19);
        insLog.run(
          `seed-${idx + 1}`,
          tsMs,
          ts,
          l.ip,
          l.asn,
          l.country,
          l.method,
          l.path,
          l.protocol,
          l.status,
          l.action,
          null,
          l.ruleName,
          l.latencyMs,
          l.userAgent,
          'seed-baseline',
        );
      });
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  // Seed initial audit entry once
  const auditCount = (db.prepare('SELECT COUNT(*) as c FROM audit_log').get() as { c: number }).c;
  if (auditCount === 0) {
    recordAuditDb(db, 'system', 'system', 'SYSTEM_BOOT', 'SQLite WAL', 'Control Plane initialized with real DB persistence');
  }

  globalThis.__edgeshieldDb = db;
  return db;
}

export function recordAuditDb(
  db: DatabaseSync,
  actor: string,
  actorRole: string,
  eventType: string,
  target: string,
  details: string,
) {
  const now = Date.now();
  const ts = new Date(now).toISOString().slice(11, 19);
  db.prepare(
    'INSERT INTO audit_log (created_at, timestamp, actor, actor_role, event_type, target, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(now, ts, actor, actorRole, eventType, target, details);
}

export function getSystemState(key: string, fallback: string): string {
  const db = getDb();
  const row = db.prepare('SELECT value FROM system_state WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? fallback;
}

export function setSystemState(key: string, value: string): void {
  const db = getDb();
  db.prepare('INSERT INTO system_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value,
  );
}
