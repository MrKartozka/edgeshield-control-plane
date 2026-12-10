import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { listRecentAudit, runWafResponderAgent } from '@/lib/agents';
import { listWafRules } from '@/lib/waf-engine';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { apply?: boolean };
  const wantsApply = Boolean(body?.apply);

  let actor = 'waf-responder-agent';
  if (wantsApply) {
    const guard = await requireAdmin();
    if ('error' in guard) return guard.error;
    actor = `${guard.user.email} via Responder`;
  }

  const result = await runWafResponderAgent(wantsApply, actor);
  return NextResponse.json({
    ...result,
    rules: listWafRules(),
    audit: listRecentAudit(25),
  });
}
