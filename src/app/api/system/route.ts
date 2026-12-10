import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getDb, getSystemState, recordAuditDb, setSystemState } from '@/lib/db';
import { listRecentAudit, type TrafficScenario } from '@/lib/agents';

export async function GET() {
  return NextResponse.json({
    underAttack: getSystemState('under_attack', '0') === '1',
    scenario: getSystemState('traffic_scenario', 'normal') as TrafficScenario,
    autopilot: getSystemState('autopilot_enabled', '0') === '1',
    audit: listRecentAudit(25),
  });
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  const body = (await req.json().catch(() => null)) as {
    underAttack?: boolean;
    scenario?: TrafficScenario;
    autopilot?: boolean;
  } | null;

  const db = getDb();

  if (typeof body?.underAttack === 'boolean') {
    setSystemState('under_attack', body.underAttack ? '1' : '0');
    recordAuditDb(
      db,
      guard.user.email,
      guard.user.role,
      'UNDER_ATTACK_TOGGLED',
      'Global Policy',
      body.underAttack ? 'Activated Under Attack Mode' : 'Disabled Under Attack Mode',
    );
  }

  if (body?.scenario === 'normal' || body?.scenario === 'auth_bruteforce' || body?.scenario === 'http_flood') {
    setSystemState('traffic_scenario', body.scenario);
    recordAuditDb(
      db,
      guard.user.email,
      guard.user.role,
      'SCENARIO_CHANGED',
      'Traffic Probe Agent',
      `Switched load scenario to ${body.scenario}`,
    );
  }

  if (typeof body?.autopilot === 'boolean') {
    setSystemState('autopilot_enabled', body.autopilot ? '1' : '0');
    recordAuditDb(
      db,
      guard.user.email,
      guard.user.role,
      'AUTOPILOT_TOGGLED',
      'WAF Responder Agent',
      body.autopilot ? 'Enabled autonomous WAF auto-mitigation' : 'Switched Responder to manual approval',
    );
  }

  return NextResponse.json({
    underAttack: getSystemState('under_attack', '0') === '1',
    scenario: getSystemState('traffic_scenario', 'normal') as TrafficScenario,
    autopilot: getSystemState('autopilot_enabled', '0') === '1',
    audit: listRecentAudit(25),
  });
}
