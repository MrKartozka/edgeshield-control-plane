import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getDb, recordAuditDb } from '@/lib/db';
import { listWafRules } from '@/lib/waf-engine';

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  const { id } = await context.params;
  const body = (await req.json().catch(() => null)) as { enabled?: boolean } | null;
  if (typeof body?.enabled !== 'boolean') {
    return NextResponse.json({ error: 'enabled boolean required' }, { status: 400 });
  }

  const db = getDb();
  const target = db.prepare('SELECT name FROM waf_rules WHERE id = ?').get(id) as { name: string } | undefined;
  if (!target) return NextResponse.json({ error: 'Rule not found' }, { status: 404 });

  db.prepare('UPDATE waf_rules SET enabled = ?, updated_at = ? WHERE id = ?').run(
    body.enabled ? 1 : 0,
    new Date().toISOString(),
    id,
  );
  recordAuditDb(
    db,
    guard.user.email,
    guard.user.role,
    'RULE_TOGGLED',
    target.name,
    body.enabled ? 'Enabled WAF rule in SQLite' : 'Disabled WAF rule in SQLite',
  );

  return NextResponse.json({ rules: listWafRules() });
}

export async function DELETE(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  const { id } = await context.params;
  const db = getDb();
  const target = db.prepare('SELECT name FROM waf_rules WHERE id = ?').get(id) as { name: string } | undefined;
  if (!target) return NextResponse.json({ error: 'Rule not found' }, { status: 404 });

  db.prepare('DELETE FROM waf_rules WHERE id = ?').run(id);
  recordAuditDb(db, guard.user.email, guard.user.role, 'RULE_DELETED', target.name, `Deleted rule ${id}`);

  return NextResponse.json({ rules: listWafRules() });
}
