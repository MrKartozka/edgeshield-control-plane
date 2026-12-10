import { NextRequest, NextResponse } from 'next/server';
import { buildLiveTelemetryFromDb } from '@/lib/agents';
import type { Timeframe } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const tfParam = req.nextUrl.searchParams.get('timeframe');
  const timeframe: Timeframe = tfParam === '15m' || tfParam === '24h' ? tfParam : '1h';
  const data = buildLiveTelemetryFromDb(timeframe);
  return NextResponse.json(data);
}
