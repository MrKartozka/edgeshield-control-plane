'use client';

import { useState, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Plus, Trash2, X, Lock } from 'lucide-react';
import { COPY } from '@/lib/i18n';
import type { RuleAction } from '@/lib/mock-engine';
import { compileExpression, useControlStore } from '@/store/useControlStore';

export function RulesView() {
  const {
    locale,
    user,
    rules,
    ruleDrawerOpen,
    toggleRule,
    addRule,
    deleteRule,
    setRuleDrawerOpen,
  } = useControlStore(
    useShallow(s => ({
      locale: s.locale,
      user: s.user,
      rules: s.rules,
      ruleDrawerOpen: s.ruleDrawerOpen,
      toggleRule: s.toggleRule,
      addRule: s.addRule,
      deleteRule: s.deleteRule,
      setRuleDrawerOpen: s.setRuleDrawerOpen,
    })),
  );
  const t = COPY[locale];
  const isAdmin = user?.role === 'admin';

  const [name, setName] = useState('');
  const [path, setPath] = useState('/api/v2');
  const [method, setMethod] = useState('POST');
  const [country, setCountry] = useState('ANY');
  const [threshold, setThreshold] = useState(60);
  const [action, setAction] = useState<RuleAction>('block');
  const [err, setErr] = useState<string | null>(null);

  const preview = compileExpression({ name, path: path || '/', method, country, threshold, action });

  const actionLabel = (a: RuleAction) =>
    a === 'block' ? t.actBlock : a === 'challenge' ? t.actChallenge : a === 'rate_limit' ? t.actRate : t.actAllow;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 3) {
      setErr(t.errNameRequired);
      return;
    }
    if (!path.trim().startsWith('/')) {
      setErr(t.errPathRequired);
      return;
    }
    setErr(null);
    const ok = await addRule({ name, path, method, country, threshold, action });
    if (ok) {
      setName('');
      setPath('/api/v2');
    }
  };

  return (
    <div>
      <div className="view-head">
        <div>
          <h1 className="view-title">{t.rulesTitle}</h1>
          <p className="view-sub">{t.rulesSub}</p>
        </div>

        <button
          type="button"
          className="primary-btn"
          disabled={!isAdmin}
          title={!isAdmin ? t.viewerLock : undefined}
          onClick={() => setRuleDrawerOpen(true)}
        >
          <Plus size={15} />
          <span>{t.addRule}</span>
        </button>
      </div>

      {!isAdmin && (
        <div className="lock-banner" role="status">
          <Lock size={15} />
          <span>{t.viewerLock}</span>
        </div>
      )}

      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t.ruleColPriority}</th>
              <th>{t.ruleColName}</th>
              <th>{t.ruleColAction}</th>
              <th>{t.ruleColHits}</th>
              <th>{t.ruleColState}</th>
              <th aria-label="Delete" />
            </tr>
          </thead>
          <tbody>
            {rules.map(rule => (
              <tr key={rule.id} style={{ opacity: rule.enabled ? 1 : 0.56 }}>
                <td className="mono">#{rule.priority}</td>
                <td>
                  <div style={{ fontWeight: 600 }}>{rule.name}</div>
                  <code className="expr-code mono">{rule.expression}</code>
                </td>
                <td>
                  <span className={`badge badge--${rule.action}`}>{actionLabel(rule.action)}</span>
                </td>
                <td className="mono">{rule.hits1h.toLocaleString('ru-RU')}</td>
                <td>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={rule.enabled}
                    aria-label={rule.name}
                    disabled={!isAdmin}
                    className={`switch${rule.enabled ? ' is-on' : ''}`}
                    onClick={() => void toggleRule(rule.id, !rule.enabled)}
                  >
                    <span className="switch-knob" />
                  </button>
                </td>
                <td>
                  <button
                    type="button"
                    className="ghost-btn"
                    disabled={!isAdmin}
                    aria-label={`Delete ${rule.name}`}
                    onClick={() => void deleteRule(rule.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {ruleDrawerOpen && (
        <div
          className="drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t.drawerTitle}
          onClick={e => {
            if (e.target === e.currentTarget) setRuleDrawerOpen(false);
          }}
        >
          <form className="drawer" onSubmit={e => void handleSubmit(e)}>
            <div className="drawer-head">
              <h2 className="card-title">{t.drawerTitle}</h2>
              <button type="button" className="ghost-btn" aria-label={t.drawerCancel} onClick={() => setRuleDrawerOpen(false)}>
                <X size={15} />
              </button>
            </div>

            <div className="field">
              <label htmlFor="rule-name">{t.drawerName}</label>
              <input
                id="rule-name"
                className="text-input"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={t.drawerNamePlaceholder}
                autoFocus
              />
            </div>

            <div className="field">
              <label htmlFor="rule-path">{t.drawerPath}</label>
              <input id="rule-path" className="text-input mono" value={path} onChange={e => setPath(e.target.value)} />
            </div>

            <div className="field-grid">
              <div className="field">
                <label htmlFor="rule-method">{t.drawerMethod}</label>
                <select id="rule-method" className="select-input" value={method} onChange={e => setMethod(e.target.value)}>
                  <option value="ANY">ANY</option>
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                  <option value="DELETE">DELETE</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="rule-country">{t.drawerCountry}</label>
                <select id="rule-country" className="select-input" value={country} onChange={e => setCountry(e.target.value)}>
                  <option value="ANY">ANY</option>
                  <option value="RU">RU</option>
                  <option value="DE">DE</option>
                  <option value="NL">NL</option>
                  <option value="US">US</option>
                  <option value="SG">SG</option>
                </select>
              </div>
            </div>

            <div className="field-grid">
              <div className="field">
                <label htmlFor="rule-threshold">{t.drawerThreshold}</label>
                <input
                  id="rule-threshold"
                  type="number"
                  min={0}
                  max={10000}
                  className="text-input mono"
                  value={threshold}
                  onChange={e => setThreshold(Number(e.target.value) || 0)}
                />
              </div>
              <div className="field">
                <label htmlFor="rule-action">{t.drawerAction}</label>
                <select
                  id="rule-action"
                  className="select-input"
                  value={action}
                  onChange={e => setAction(e.target.value as RuleAction)}
                >
                  <option value="block">{t.actBlock}</option>
                  <option value="challenge">{t.actChallenge}</option>
                  <option value="rate_limit">{t.actRate}</option>
                  <option value="allow">{t.actAllow}</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label>{t.drawerPreview}</label>
              <code className="expr-code mono" style={{ padding: '10px 12px', display: 'block', wordBreak: 'break-word' }}>
                {preview}
              </code>
            </div>

            {err && <div className="field-err" role="alert">{err}</div>}

            <div style={{ display: 'flex', gap: 10, marginTop: 'auto', paddingTop: 12 }}>
              <button type="submit" className="primary-btn" style={{ flex: 1, justifyContent: 'center' }}>
                {t.drawerSave}
              </button>
              <button type="button" className="ghost-btn" onClick={() => setRuleDrawerOpen(false)}>
                {t.drawerCancel}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
