import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getDb, recordAuditDb } from '@/lib/db';
import { listWafRules } from '@/lib/waf-engine';
import type { RuleAction } from '@/lib/mock-engine';

export async function GET() {
  return NextResponse.json({ rules: listWafRules() });
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  const body = (await req.json().catch(() => null)) as {
    name?: string;
    path?: string;
    method?: string;
    country?: string;
    threshold?: number;
    action?: RuleAction;
  } | null;

  const name = body?.name?.trim() ?? '';
  const path = body?.path?.trim() ?? '';
  if (name.length < 3 || !path.startsWith('/')) {
    return NextResponse.json({ error: 'Invalid rule name or path' }, { status: 400 });
  }

  const method = body?.method || 'ANY';
  const country = body?.country || 'ANY';
  const threshold = Math.max(0, Number(body?.threshold ?? 40) || 0);
  const action: RuleAction =
    body?.action === 'challenge' || body?.action === 'rate_limit' || body?.action === 'allow'
      ? body.action
      : 'block';

  const parts = [`http.path starts_with "${path}"`];
  if (method !== 'ANY') parts.push(`http.method == "${method}"`);
  if (country !== 'ANY') parts.push(`ip.geo.country == "${country}"`);
  if (threshold > 0) parts.push(`rate(10s) > ${threshold}`);
  const expression = parts.join(' && ');

  const db = getDb();
  const maxPrio = (db.prepare('SELECT COALESCE(MAX(priority), 0) as m FROM waf_rules').get() as { m: number }).m;
  const id = `waf-${crypto.randomBytes(3).toString('hex')}`;

  db.prepare(`
    INSERT INTO waf_rules (id, priority, name, expression, path, method, country, threshold, action, enabled, hits_total, created_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
  `).run(id, maxPrio + 10, name, expression, path, method, country, threshold, action, guard.user.email, new Date().toISOString());

  recordAuditDb(db, guard.user.email, guard.user.role, 'RULE_CREATED', name, expression);

  return NextResponse.json({ rules: listWafRules(), createdId: id }, { status: 201 });
}
