import { buildLiveTelemetryFromDb, listRecentAudit } from '@/lib/agents';
import { getSessionUser } from '@/lib/auth';
import { listWafRules } from '@/lib/waf-engine';
import { ControlPlaneShell } from '@/components/ControlPlaneShell';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  // Настоящий SSR: сессия, правила WAF, аудит и телеметрия читаются из SQLite на сервере
  const [user, initialTelemetry, initialRules, initialAudit] = await Promise.all([
    getSessionUser(),
    Promise.resolve(buildLiveTelemetryFromDb('1h')),
    Promise.resolve(listWafRules()),
    Promise.resolve(listRecentAudit(18)),
  ]);

  return (
    <ControlPlaneShell
      initialUser={user}
      initialTelemetry={initialTelemetry}
      initialRules={initialRules}
      initialAudit={initialAudit}
    />
  );
}
