import type { Timeframe } from './i18n';

export type RuleAction = 'block' | 'challenge' | 'rate_limit' | 'allow';

export interface WafRule {
  id: string;
  priority: number;
  name: string;
  expression: string;
  path: string;
  method: string;
  country: string;
  threshold: number;
  action: RuleAction;
  enabled: boolean;
  hits1h: number;
  updatedAt: string;
}

export interface TrafficPoint {
  label: string;
  legitRps: number;
  mitigatedRps: number;
  p95Ms: number;
}

export interface TrafficLogEvent {
  id: string;
  timestamp: string;
  ip: string;
  asn: string;
  country: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  protocol: 'HTTP/3' | 'HTTP/2' | 'TCP L4';
  status: number;
  action: RuleAction;
  ruleName: string;
  latencyMs: number;
  userAgent: string;
}

export interface TelemetrySnapshot {
  timeframe: Timeframe;
  currentRps: number;
  blockedRps: number;
  mitigationRate: number;
  p95LatencyMs: number;
  series: TrafficPoint[];
  vectors: { name: string; share: number; rps: number }[];
  regions: { code: string; name: string; share: number }[];
}

export const INITIAL_RULES: WafRule[] = [
  {
    id: 'waf-01',
    priority: 10,
    name: 'L7 Auth Credential Stuffing Guard',
    expression: 'http.path starts_with "/api/auth" && rate(10s) > 40',
    path: '/api/auth',
    method: 'POST',
    country: 'ANY',
    threshold: 40,
    action: 'block',
    enabled: true,
    hits1h: 18420,
    updatedAt: '2m ago',
  },
  {
    id: 'waf-02',
    priority: 20,
    name: 'Checkout Bot & Scraper Challenge',
    expression: 'http.path starts_with "/api/checkout" && bot.score < 30',
    path: '/api/checkout',
    method: 'POST',
    country: 'ANY',
    threshold: 25,
    action: 'challenge',
    enabled: true,
    hits1h: 9310,
    updatedAt: '14m ago',
  },
  {
    id: 'waf-03',
    priority: 30,
    name: 'Search Endpoint Burst Rate-Limit',
    expression: 'http.path starts_with "/api/search" && rate(10s) > 120',
    path: '/api/search',
    method: 'GET',
    country: 'ANY',
    threshold: 120,
    action: 'rate_limit',
    enabled: true,
    hits1h: 6480,
    updatedAt: '41m ago',
  },
  {
    id: 'waf-04',
    priority: 40,
    name: 'SQLi / Path Traversal Signature',
    expression: 'http.query matches "(union\\s+select|\\.\\./\\.\\.)"',
    path: '/api',
    method: 'ANY',
    country: 'ANY',
    threshold: 1,
    action: 'block',
    enabled: true,
    hits1h: 2140,
    updatedAt: '1h ago',
  },
  {
    id: 'waf-05',
    priority: 50,
    name: 'Allow Verified Partner Webhooks',
    expression: 'http.path == "/api/webhooks/billing" && asn in {AS13335, AS16509}',
    path: '/api/webhooks/billing',
    method: 'POST',
    country: 'DE',
    threshold: 500,
    action: 'allow',
    enabled: true,
    hits1h: 4120,
    updatedAt: '3h ago',
  },
  {
    id: 'waf-06',
    priority: 60,
    name: 'Legacy XML-RPC Flood Mitigation',
    expression: 'http.path == "/xmlrpc.php" && rate(10s) > 5',
    path: '/xmlrpc.php',
    method: 'POST',
    country: 'ANY',
    threshold: 5,
    action: 'block',
    enabled: false,
    hits1h: 0,
    updatedAt: '1d ago',
  },
];

export function buildTelemetry(timeframe: Timeframe, underAttack: boolean): TelemetrySnapshot {
  const count = 24;
  const mult = timeframe === '15m' ? 1 : timeframe === '1h' ? 1.18 : 1.42;
  const series: TrafficPoint[] = [];

  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.42) * 1800 + Math.cos(i * 0.21) * 950;
    const spike = i === 15 || i === 16 ? (underAttack ? 19500 : 11200) : i === 17 ? 6400 : 0;
    const legitRps = Math.round((24500 + wave) * mult);
    const mitigatedRps = Math.round((3100 + Math.abs(Math.sin(i * 0.7)) * 1800 + spike) * (underAttack ? 1.35 : 1));
    const p95Ms = Number((11.4 + (spike > 0 ? 3.8 : 0) + Math.abs(Math.sin(i * 0.35)) * 2.1).toFixed(1));
    const label =
      timeframe === '15m'
        ? `-${(count - i) * 40}s`
        : timeframe === '1h'
          ? `-${(count - i) * 2}m`
          : `${String(i).padStart(2, '0')}:00`;
    series.push({ label, legitRps, mitigatedRps, p95Ms });
  }

  const latest = series[series.length - 1];
  const total = latest.legitRps + latest.mitigatedRps;

  return {
    timeframe,
    currentRps: latest.legitRps,
    blockedRps: latest.mitigatedRps,
    mitigationRate: Number(((latest.mitigatedRps / Math.max(1, total)) * 100).toFixed(1)),
    p95LatencyMs: latest.p95Ms,
    series,
    vectors: [
      { name: 'HTTP/2 Rapid Reset & Flood', share: 48, rps: Math.round(latest.mitigatedRps * 0.48) },
      { name: 'Credential Stuffing (/api/auth)', share: 27, rps: Math.round(latest.mitigatedRps * 0.27) },
      { name: 'Headless Scraper Bots', share: 16, rps: Math.round(latest.mitigatedRps * 0.16) },
      { name: 'L4 SYN / UDP Reflection', share: 9, rps: Math.round(latest.mitigatedRps * 0.09) },
    ],
    regions: [
      { code: 'RU', name: 'Moscow / SPb Edge', share: 44 },
      { code: 'DE', name: 'Frankfurt DE-CIX', share: 24 },
      { code: 'NL', name: 'Amsterdam AMS-IX', share: 17 },
      { code: 'SG', name: 'Singapore PoP', share: 15 },
    ],
  };
}

// Детерминированный генератор 1 500 реалистичных событий (0 расхождений SSR/CSR)
const PATHS = [
  '/api/auth/login',
  '/api/checkout/confirm',
  '/api/search?q=catalog',
  '/api/v2/orders',
  '/api/webhooks/billing',
  '/assets/app.bundle.js',
  '/xmlrpc.php',
  '/api/profile/session',
];
const METHODS: TrafficLogEvent['method'][] = ['GET', 'POST', 'POST', 'GET', 'PUT', 'DELETE'];
const COUNTRIES = ['RU', 'DE', 'NL', 'US', 'SG', 'FI', 'TR', 'BR'];
const ASNS = ['AS13335 Cloudflare', 'AS16509 Amazon', 'AS24940 Hetzner', 'AS12389 Rostelecom', 'AS14061 DigitalOcean', 'AS15169 Google'];
const PROTOS: TrafficLogEvent['protocol'][] = ['HTTP/3', 'HTTP/2', 'HTTP/2', 'TCP L4'];
const ACTIONS: RuleAction[] = ['allow', 'allow', 'allow', 'block', 'challenge', 'rate_limit'];
const UAS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3) Safari/604.1',
  'python-httpx/0.28.1 (automated)',
  'Go-http-client/2.0',
  'curl/8.11.0',
];

let cachedLogs: TrafficLogEvent[] | null = null;

export function getAllTrafficLogs(): TrafficLogEvent[] {
  if (cachedLogs) return cachedLogs;
  const list: TrafficLogEvent[] = [];
  const baseTs = Date.UTC(2026, 11, 9, 15, 0, 0);

  for (let i = 0; i < 1500; i++) {
    const seed = (i * 2654435761) >>> 0;
    const action = ACTIONS[seed % ACTIONS.length];
    const path = PATHS[(seed >>> 3) % PATHS.length];
    const method = METHODS[(seed >>> 6) % METHODS.length];
    const country = COUNTRIES[(seed >>> 9) % COUNTRIES.length];
    const protocol = PROTOS[(seed >>> 12) % PROTOS.length];
    const asn = ASNS[(seed >>> 15) % ASNS.length];
    const userAgent = UAS[(seed >>> 18) % UAS.length];
    const status = action === 'block' ? 403 : action === 'rate_limit' ? 429 : action === 'challenge' ? 401 : 200;
    const ruleName =
      action === 'block'
        ? 'L7 Auth Credential Stuffing Guard'
        : action === 'challenge'
          ? 'Checkout Bot & Scraper Challenge'
          : action === 'rate_limit'
            ? 'Search Endpoint Burst Rate-Limit'
            : 'Default Edge Pass';
    const d = new Date(baseTs - i * 2400);
    const ts = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}`;
    const ip = `${(seed % 210) + 12}.${((seed >>> 8) % 250) + 1}.${((seed >>> 16) % 250) + 1}.${((seed >>> 24) % 250) + 1}`;

    list.push({
      id: `req-${String(1500 - i).padStart(4, '0')}`,
      timestamp: ts,
      ip,
      asn,
      country,
      method,
      path,
      protocol,
      status,
      action,
      ruleName,
      latencyMs: Number((4.2 + ((seed >>> 4) % 340) / 10).toFixed(1)),
      userAgent,
    });
  }
  cachedLogs = list;
  return list;
}
