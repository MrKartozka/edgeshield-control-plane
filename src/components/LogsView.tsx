'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowUpDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { COPY } from '@/lib/i18n';
import type { RuleAction, TrafficLogEvent } from '@/lib/mock-engine';
import { useControlStore } from '@/store/useControlStore';

interface LiveLogItem extends TrafficLogEvent {
  agentSource?: string;
}

interface LogsResponse {
  items: LiveLogItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const colHelper = createColumnHelper<LiveLogItem>();

export function LogsView() {
  const { locale, selectedLogId, setSelectedLogId } = useControlStore(
    useShallow(s => ({
      locale: s.locale,
      selectedLogId: s.selectedLogId,
      setSelectedLogId: s.setSelectedLogId,
    })),
  );
  const t = COPY[locale];

  const [q, setQ] = useState('');
  const [action, setAction] = useState<string>('all');
  const [protocol, setProtocol] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'seq' | 'latencyMs' | 'status'>('seq');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const { data, isFetching } = useQuery<LogsResponse>({
    queryKey: ['logs', q, action, protocol, sortBy, sortDir, page],
    queryFn: async () => {
      const sp = new URLSearchParams({
        q,
        action,
        protocol,
        sortBy,
        sortDir,
        page: String(page),
        pageSize: '20',
      });
      const res = await fetch(`/api/logs?${sp.toString()}`);
      if (!res.ok) throw new Error('Logs fetch failed');
      return res.json();
    },
    placeholderData: prev => prev,
    refetchInterval: page === 1 && !q ? 2500 : false,
  });

  const rows = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const inspected = rows.find(r => r.id === selectedLogId) ?? null;

  const toggleSort = (field: 'seq' | 'latencyMs' | 'status') => {
    if (sortBy === field) setSortDir(d => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setSortBy(field);
      setSortDir('desc');
    }
    setPage(1);
  };

  const actionLabel = (a: RuleAction) =>
    a === 'block' ? t.actBlock : a === 'challenge' ? t.actChallenge : a === 'rate_limit' ? t.actRate : t.actAllow;

  const columns = useMemo(
    () => [
      colHelper.accessor('timestamp', {
        header: t.colTime,
        cell: info => <span className="mono">{info.getValue()}</span>,
      }),
      colHelper.accessor('action', {
        header: t.colAction,
        cell: info => (
          <span className={`badge badge--${info.getValue()}`}>
            {actionLabel(info.getValue())} · {info.row.original.status}
          </span>
        ),
      }),
      colHelper.display({
        id: 'request',
        header: t.colMethodPath,
        cell: ({ row }) => (
          <span className="mono">
            <strong style={{ color: 'var(--aqua)', marginRight: 6 }}>{row.original.method}</strong>
            {row.original.path}
          </span>
        ),
      }),
      colHelper.display({
        id: 'client',
        header: t.colClient,
        cell: ({ row }) => (
          <span>
            <span className="mono">{row.original.ip}</span>
            <span style={{ color: 'var(--ink-dim)', marginLeft: 8 }}>{row.original.country}</span>
          </span>
        ),
      }),
      colHelper.accessor('agentSource', {
        header: locale === 'ru' ? 'Источник' : 'Source',
        cell: info => (
          <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            {info.getValue() ?? 'edge'}
          </span>
        ),
      }),
      colHelper.accessor('latencyMs', {
        header: () => (
          <button
            type="button"
            onClick={() => toggleSort('latencyMs')}
            style={{
              background: 'none',
              border: 0,
              padding: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              cursor: 'pointer',
              color: 'inherit',
              font: 'inherit',
              textTransform: 'uppercase',
            }}
          >
            <span>{t.colLatency}</span>
            <ArrowUpDown size={12} />
          </button>
        ),
        cell: info => <span className="mono">{info.getValue()} ms</span>,
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale, sortBy, sortDir],
  );

  const table = useReactTable({
    data: rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div>
      <div className="view-head">
        <div>
          <h1 className="view-title">{t.logsTitle}</h1>
          <p className="view-sub">
            {locale === 'ru'
              ? `Реальные записи SQLite (${total.toLocaleString('ru-RU')} событий) · автообновление каждые 2.5 с.`
              : `Live SQLite records (${total.toLocaleString('en-US')} events) · auto-refreshing every 2.5s.`}
          </p>
        </div>
      </div>

      <div className="filter-bar">
        <input
          type="search"
          className="search-input"
          value={q}
          onChange={e => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder={t.searchPlaceholder}
          aria-label={t.searchPlaceholder}
        />

        <select
          className="select-input"
          value={action}
          onChange={e => {
            setAction(e.target.value);
            setPage(1);
          }}
          aria-label={t.colAction}
        >
          <option value="all">{t.allActions}</option>
          <option value="block">{t.actBlock}</option>
          <option value="challenge">{t.actChallenge}</option>
          <option value="rate_limit">{t.actRate}</option>
          <option value="allow">{t.actAllow}</option>
        </select>

        <select
          className="select-input"
          value={protocol}
          onChange={e => {
            setProtocol(e.target.value);
            setPage(1);
          }}
          aria-label={t.colProto}
        >
          <option value="all">{t.allProtocols}</option>
          <option value="HTTP/3">HTTP/3</option>
          <option value="HTTP/2">HTTP/2</option>
          <option value="TCP L4">TCP L4</option>
        </select>
      </div>

      <div className="table-scroll" style={{ opacity: isFetching ? 0.78 : 1, transition: 'opacity 0.15s ease' }}>
        <table className="data-table">
          <thead>
            {table.getHeaderGroups().map(hg => (
              <tr key={hg.id}>
                {hg.headers.map(h => (
                  <th key={h.id}>
                    {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map(row => (
              <tr key={row.id} className="is-clickable" onClick={() => setSelectedLogId(row.original.id)}>
                {row.getVisibleCells().map(cell => (
                  <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="pager">
        <span className="mono">
          {t.showing} {rows.length} {t.of} {total.toLocaleString('ru-RU')}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="ghost-btn" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>
            <ChevronLeft size={14} />
            <span>{t.prev}</span>
          </button>
          <span className="mono">
            {t.page} {page} / {totalPages}
          </span>
          <button type="button" className="ghost-btn" disabled={page >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>
            <span>{t.next}</span>
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      {inspected && (
        <div
          className="drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t.inspectorTitle}
          onClick={e => {
            if (e.target === e.currentTarget) setSelectedLogId(null);
          }}
        >
          <div className="drawer">
            <div className="drawer-head">
              <h2 className="card-title">
                {t.inspectorTitle} · <span className="mono">{inspected.id}</span>
              </h2>
              <button type="button" className="ghost-btn" aria-label="Close" onClick={() => setSelectedLogId(null)}>
                <X size={15} />
              </button>
            </div>
            <div>
              <span className={`badge badge--${inspected.action}`}>
                {actionLabel(inspected.action)} · HTTP {inspected.status}
              </span>
            </div>
            <div className="card" style={{ display: 'grid', gap: 10 }}>
              <div><strong style={{ color: 'var(--ink-dim)', fontSize: 11 }}>REQUEST</strong><div className="mono">{inspected.method} {inspected.path}</div></div>
              <div><strong style={{ color: 'var(--ink-dim)', fontSize: 11 }}>CLIENT IP / ASN</strong><div className="mono">{inspected.ip} · {inspected.country} · {inspected.asn}</div></div>
              <div><strong style={{ color: 'var(--ink-dim)', fontSize: 11 }}>AGENT SOURCE</strong><div className="mono">{inspected.agentSource ?? 'edge'}</div></div>
              <div><strong style={{ color: 'var(--ink-dim)', fontSize: 11 }}>MATCHED RULE</strong><div>{inspected.ruleName}</div></div>
              <div><strong style={{ color: 'var(--ink-dim)', fontSize: 11 }}>PROTOCOL / LATENCY</strong><div className="mono">{inspected.protocol} · {inspected.latencyMs} ms</div></div>
              <div><strong style={{ color: 'var(--ink-dim)', fontSize: 11 }}>USER-AGENT</strong><div className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)', wordBreak: 'break-word' }}>{inspected.userAgent}</div></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
