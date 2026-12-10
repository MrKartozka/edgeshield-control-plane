import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

interface LogRow {
  id: string;
  timestamp: string;
  ip: string;
  asn: string;
  country: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  protocol: 'HTTP/3' | 'HTTP/2' | 'TCP L4';
  status: number;
  action: 'block' | 'challenge' | 'rate_limit' | 'allow';
  rule_name: string;
  latency_ms: number;
  user_agent: string;
  agent_source: string;
}

export async function GET(req: NextRequest) {
  const db = getDb();
  const sp = req.nextUrl.searchParams;
  const q = (sp.get('q') ?? '').trim().toLowerCase();
  const action = sp.get('action') ?? 'all';
  const protocol = sp.get('protocol') ?? 'all';
  const sortBy = sp.get('sortBy') ?? 'seq';
  const sortDir = sp.get('sortDir') === 'asc' ? 'ASC' : 'DESC';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Math.min(100, Math.max(10, Number(sp.get('pageSize') ?? '20') || 20));

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (action !== 'all') {
    where.push('action = ?');
    params.push(action);
  }
  if (protocol !== 'all') {
    where.push('protocol = ?');
    params.push(protocol);
  }
  if (q) {
    where.push('(lower(ip) LIKE ? OR lower(path) LIKE ? OR lower(rule_name) LIKE ? OR lower(asn) LIKE ? OR lower(agent_source) LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const orderCol = sortBy === 'latencyMs' ? 'latency_ms' : sortBy === 'status' ? 'status' : 'seq';

  const total = (
    db.prepare(`SELECT COUNT(*) as c FROM traffic_logs ${whereSql}`).get(...params) as { c: number }
  ).c;

  const offset = (page - 1) * pageSize;
  const rows = db
    .prepare(
      `SELECT id, timestamp, ip, asn, country, method, path, protocol, status, action, rule_name, latency_ms, user_agent, agent_source
       FROM traffic_logs
       ${whereSql}
       ORDER BY ${orderCol} ${sortDir}
       LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, offset) as unknown as LogRow[];

  return NextResponse.json({
    items: rows.map(r => ({
      id: r.id,
      timestamp: r.timestamp,
      ip: r.ip,
      asn: r.asn,
      country: r.country,
      method: r.method,
      path: r.path,
      protocol: r.protocol,
      status: r.status,
      action: r.action,
      ruleName: r.rule_name,
      latencyMs: r.latency_ms,
      userAgent: r.user_agent,
      agentSource: r.agent_source,
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
}
