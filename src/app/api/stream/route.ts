import { NextRequest } from 'next/server';
import {
  buildLiveTelemetryFromDb,
  listRecentAudit,
  runAnomalyDetectorAgent,
  runTrafficProbeAgent,
  runWafResponderAgent,
} from '@/lib/agents';
import { getSystemState } from '@/lib/db';
import { listWafRules } from '@/lib/waf-engine';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;

      const pushTick = async () => {
        if (closed) return;
        try {
          // 1. Traffic Probe Agent прогоняет реальные запросы через WAF-движок и пишет в SQLite
          const probe = runTrafficProbeAgent(4);
          // 2. Anomaly Detector Agent анализирует реальные логи SQLite за последние 45 секунд
          const finding = runAnomalyDetectorAgent();
          // 3. Если включён Autopilot и обнаружено пробитие — WAF Responder Agent реально чинит правило в SQLite
          const autopilot = getSystemState('autopilot_enabled', '0') === '1';
          let responderNote = 'Мониторинг в реальном времени';
          let responderEngine: 'local-llm' | 'heuristic' = 'heuristic';

          if (autopilot && finding.severity === 'critical' && finding.proposedRule) {
            const resp = await runWafResponderAgent(true, 'autopilot-responder');
            responderEngine = resp.engine;
            responderNote = resp.appliedRuleName
              ? `Автоматически применено: ${resp.appliedRuleName}`
              : resp.analysis;
          }

          const telemetry = buildLiveTelemetryFromDb('1h');
          const payload = {
            telemetry,
            rules: listWafRules(),
            audit: listRecentAudit(18),
            agents: {
              probe: { status: 'active', scenario: probe.scenario, lastBatchCount: probe.events.length },
              detector: { status: finding.severity, finding },
              responder: {
                status: autopilot ? 'autopilot' : 'standby',
                autopilot,
                engine: responderEngine,
                lastAction: responderNote,
              },
            },
          };

          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          // ignore transient stream error
        }
      };

      void pushTick();
      const timer = setInterval(() => {
        void pushTick();
      }, 1800);

      // Завершаем SSE-соединение через 45 с, чтобы на Vercel Serverless не упираться в лимит функции
      // (браузерный EventSource переподключается автоматически за ~1 с).
      const maxLifeTimer = setTimeout(() => {
        closed = true;
        clearInterval(timer);
        try {
          controller.close();
        } catch {
          // already closed
        }
      }, 45_000);

      req.signal.addEventListener('abort', () => {
        closed = true;
        clearInterval(timer);
        clearTimeout(maxLifeTimer);
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
