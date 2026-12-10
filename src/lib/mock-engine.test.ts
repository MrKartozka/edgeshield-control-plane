import { describe, expect, it } from 'vitest';
import { buildTelemetry, getAllTrafficLogs } from './mock-engine';
import { hashPassword, verifyPassword } from './db';
import { evaluateAndPersistRequest, listWafRules } from './waf-engine';
import { buildLiveTelemetryFromDb, runAnomalyDetectorAgent } from './agents';
import { compileExpression } from '@/store/useControlStore';

describe('EdgeShield full-stack engine (SQLite + scrypt + WAF + Agents)', () => {
  it('hashes and verifies passwords with scrypt timingSafeEqual', () => {
    const hash = hashPassword('s3cret-pass');
    expect(verifyPassword('s3cret-pass', hash)).toBe(true);
    expect(verifyPassword('wrong-pass', hash)).toBe(false);
  });

  it('evaluates incoming requests against real SQLite WAF rules and persists logs', () => {
    const before = buildLiveTelemetryFromDb('1h').totalLogsInDb;
    const evt = evaluateAndPersistRequest({
      ip: '185.220.101.44',
      asn: 'AS24940 Hetzner',
      country: 'DE',
      method: 'POST',
      path: '/api/auth/login',
      protocol: 'HTTP/2',
      userAgent: 'python-httpx/0.28.1',
      agentSource: 'vitest-probe',
      isBot: true,
    });
    const after = buildLiveTelemetryFromDb('1h').totalLogsInDb;
    expect(evt.status).toBe(403);
    expect(evt.action).toBe('block');
    expect(after).toBeGreaterThanOrEqual(before);
    expect(listWafRules().length).toBeGreaterThanOrEqual(5);
  });

  it('runs Anomaly Detector over real SQLite traffic_logs', () => {
    const finding = runAnomalyDetectorAgent();
    expect(['ok', 'warn', 'critical']).toContain(finding.severity);
    expect(finding.summary.length).toBeGreaterThan(10);
  });

  it('compiles WAF match expressions and keeps deterministic seed helpers intact', () => {
    const expr = compileExpression({
      name: 'Auth Guard',
      path: '/api/auth',
      method: 'POST',
      country: 'DE',
      threshold: 30,
      action: 'block',
    });
    expect(expr).toBe('http.path starts_with "/api/auth" && http.method == "POST" && ip.geo.country == "DE" && rate(10s) > 30');
    expect(buildTelemetry('1h', true).series).toHaveLength(24);
    const allLogs = getAllTrafficLogs();
    expect(allLogs).toHaveLength(1500);
    expect(allLogs.every(l => l.ip && l.asn && l.country && l.path && l.method && l.protocol && l.userAgent)).toBe(true);
  });
});
