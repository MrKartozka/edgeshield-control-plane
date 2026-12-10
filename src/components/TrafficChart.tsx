'use client';

import { memo, useState } from 'react';
import type { TrafficPoint } from '@/lib/mock-engine';
import type { Locale } from '@/lib/i18n';

interface TrafficChartProps {
  series: TrafficPoint[];
  locale: Locale;
  title: string;
  legendLegit: string;
  legendMitigated: string;
}

export const TrafficChart = memo(function TrafficChart({
  series,
  locale,
  title,
  legendLegit,
  legendMitigated,
}: TrafficChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const w = 720;
  const h = 248;
  const padL = 52;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxVal = Math.max(240, ...series.map(p => Math.max(p.legitRps, p.mitigatedRps)));
  const niceMax = Math.ceil(maxVal / 120) * 120;
  const stepX = plotW / Math.max(1, series.length - 1);

  const coords = series.map((p, i) => {
    const x = padL + i * stepX;
    const yLegit = padT + plotH - (p.legitRps / niceMax) * plotH;
    const yMit = padT + plotH - (p.mitigatedRps / niceMax) * plotH;
    return { x, yLegit, yMit, point: p };
  });

  const legitPts = coords.map(c => `${c.x.toFixed(1)},${c.yLegit.toFixed(1)}`);
  const mitigatedPts = coords.map(c => `${c.x.toFixed(1)},${c.yMit.toFixed(1)}`);
  const legitArea = `M ${padL},${padT + plotH} L ${legitPts.join(' L ')} L ${w - padR},${padT + plotH} Z`;
  const mitigatedArea = `M ${padL},${padT + plotH} L ${mitigatedPts.join(' L ')} L ${w - padR},${padT + plotH} Z`;

  const hovered = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const midIdx = Math.floor(coords.length / 2);

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">{title}</h2>
          <p className="card-sub">
            {hovered
              ? `${hovered.point.label} · ${legendLegit}: ${hovered.point.legitRps} rps · ${legendMitigated}: ${hovered.point.mitigatedRps} rps · P95: ${hovered.point.p95Ms} ms`
              : locale === 'ru'
                ? 'Наведите на график, чтобы увидеть точные значения по времени'
                : 'Hover over the chart to inspect exact values per time bucket'}
          </p>
        </div>
        <div className="legend">
          <span className="legend-item">
            <span className="legend-dot" style={{ background: 'var(--aqua)' }} />
            {legendLegit}
          </span>
          <span className="legend-item">
            <span className="legend-dot" style={{ background: 'var(--danger)' }} />
            {legendMitigated}
          </span>
        </div>
      </div>

      <div className="chart-wrap">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="chart-svg"
          role="img"
          aria-label={title}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="legitGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7ed4e6" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#7ed4e6" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="mitGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f47c8a" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#f47c8a" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0, 0.5, 1].map(r => {
            const y = padT + (1 - r) * plotH;
            const val = Math.round(niceMax * r);
            return (
              <g key={r}>
                <line
                  x1={padL}
                  x2={w - padR}
                  y1={y}
                  y2={y}
                  stroke="rgba(133, 206, 209, 0.1)"
                  strokeDasharray={r === 0 ? undefined : '3 4'}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="#66808a"
                  fontSize="10.5"
                  fontFamily="var(--font-mono), monospace"
                >
                  {val}
                </text>
              </g>
            );
          })}

          <path d={legitArea} fill="url(#legitGrad)" />
          <polyline fill="none" stroke="#7ed4e6" strokeWidth="2.2" points={legitPts.join(' ')} />

          <path d={mitigatedArea} fill="url(#mitGrad)" />
          <polyline fill="none" stroke="#f47c8a" strokeWidth="2.2" points={mitigatedPts.join(' ')} />

          {[0, midIdx, coords.length - 1]
            .filter((idx, i, arr) => coords[idx] && arr.indexOf(idx) === i)
            .map(idx => (
              <text
                key={idx}
                x={coords[idx].x}
                y={h - 8}
                textAnchor={idx === 0 ? 'start' : idx === coords.length - 1 ? 'end' : 'middle'}
                fill="#66808a"
                fontSize="10.5"
                fontFamily="var(--font-mono), monospace"
              >
                {coords[idx].point.label}
              </text>
            ))}

          {hovered && (
            <g>
              <line
                x1={hovered.x}
                x2={hovered.x}
                y1={padT}
                y2={padT + plotH}
                stroke="rgba(126, 212, 230, 0.45)"
                strokeDasharray="3 3"
              />
              <circle cx={hovered.x} cy={hovered.yLegit} r="4.5" fill="#7ed4e6" stroke="#070c10" strokeWidth="1.5" />
              <circle cx={hovered.x} cy={hovered.yMit} r="4.5" fill="#f47c8a" stroke="#070c10" strokeWidth="1.5" />
            </g>
          )}

          {coords.map((c, i) => (
            <rect
              key={i}
              x={c.x - stepX / 2}
              y={padT}
              width={Math.max(12, stepX)}
              height={plotH}
              fill="transparent"
              style={{ cursor: 'crosshair' }}
              onMouseEnter={() => setHoverIdx(i)}
            />
          ))}
        </svg>
      </div>
    </section>
  );
});
