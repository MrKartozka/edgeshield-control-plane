'use client';

import { useState, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ShieldCheck, Eye, LogOut, KeyRound } from 'lucide-react';
import { COPY } from '@/lib/i18n';
import { useControlStore } from '@/store/useControlStore';

export function AccessView() {
  const { locale, user, audit, login, logout } = useControlStore(
    useShallow(s => ({
      locale: s.locale,
      user: s.user,
      audit: s.audit,
      login: s.login,
      logout: s.logout,
    })),
  );
  const t = COPY[locale];

  const [email, setEmail] = useState('admin@edgeshield.local');
  const [password, setPassword] = useState('admin123');
  const [busy, setBusy] = useState(false);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await login(email, password);
    setBusy(false);
  };

  const quickLogin = async (eMail: string, pass: string) => {
    setEmail(eMail);
    setPassword(pass);
    setBusy(true);
    await login(eMail, pass);
    setBusy(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="view-head" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="view-title">{t.accessTitle}</h1>
          <p className="view-sub">
            {locale === 'ru'
              ? 'Настоящая авторизация через HttpOnly cookie + scrypt в SQLite. Сервер проверяет роль на каждом POST/PATCH/DELETE.'
              : 'Real HttpOnly cookie + scrypt authentication in SQLite. Server enforces RBAC (401/403) on every mutation.'}
          </p>
        </div>
      </div>

      <div className="role-grid">
        <form className="card" onSubmit={e => void handleLogin(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card-head" style={{ marginBottom: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <KeyRound size={18} color="var(--aqua)" />
              <h2 className="card-title">{locale === 'ru' ? 'Вход в сессию' : 'Session Sign In'}</h2>
            </div>
            {user && (
              <button type="button" className="ghost-btn" onClick={() => void logout()}>
                <LogOut size={13} />
                <span>{locale === 'ru' ? 'Выйти' : 'Sign out'}</span>
              </button>
            )}
          </div>

          {user && (
            <div className="cluster-pill">
              <span className="dot-ok" />
              <span className="mono">
                {user.email} ({user.role.toUpperCase()})
              </span>
            </div>
          )}

          <div className="field">
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              className="text-input mono"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="auth-pass">{locale === 'ru' ? 'Пароль' : 'Password'}</label>
            <input
              id="auth-pass"
              type="password"
              className="text-input mono"
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
            <button type="submit" className="primary-btn" disabled={busy}>
              {locale === 'ru' ? 'Войти' : 'Sign in'}
            </button>
            <button
              type="button"
              className="ghost-btn"
              disabled={busy}
              onClick={() => void quickLogin('admin@edgeshield.local', 'admin123')}
            >
              <ShieldCheck size={14} color="var(--aqua)" />
              <span>Admin</span>
            </button>
            <button
              type="button"
              className="ghost-btn"
              disabled={busy}
              onClick={() => void quickLogin('viewer@edgeshield.local', 'viewer123')}
            >
              <Eye size={14} color="var(--warn)" />
              <span>Viewer</span>
            </button>
          </div>
        </form>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 className="card-title">{locale === 'ru' ? 'Как проверить реальный RBAC' : 'Verify Real Server RBAC'}</h2>
          <p className="card-sub" style={{ lineHeight: 1.55 }}>
            {locale === 'ru'
              ? '1. Войдите как Admin — переключайте сценарий атаки, создавайте/выключайте правила WAF или включите Autopilot. Все изменения пишутся в SQLite и остаются после F5.'
              : '1. Sign in as Admin — toggle attack scenarios, create/edit WAF rules, or enable Autopilot. Everything persists in SQLite.'}
          </p>
          <p className="card-sub" style={{ lineHeight: 1.55 }}>
            {locale === 'ru'
              ? '2. Войдите как Viewer — все кнопки мутаций блокируются, а прямая попытка POST/PATCH на API возвращает реальный HTTP 403 Forbidden с записью RBAC_DENIED в журнал аудита.'
              : '2. Sign in as Viewer — mutations lock and direct API writes return HTTP 403 Forbidden logged as RBAC_DENIED.'}
          </p>
        </div>
      </div>

      {/* Журнал аудита реальных действий пользователей и агентов */}
      <section>
        <h2 className="card-title" style={{ marginBottom: 12 }}>
          {locale === 'ru' ? 'Журнал аудита (SQLite audit_log)' : 'Audit Log (SQLite audit_log)'}
        </h2>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{locale === 'ru' ? 'Время' : 'Time'}</th>
                <th>{locale === 'ru' ? 'Актор' : 'Actor'}</th>
                <th>{locale === 'ru' ? 'Событие' : 'Event'}</th>
                <th>{locale === 'ru' ? 'Цель' : 'Target'}</th>
                <th>{locale === 'ru' ? 'Детали' : 'Details'}</th>
              </tr>
            </thead>
            <tbody>
              {audit.map(entry => (
                <tr key={entry.id}>
                  <td className="mono">{entry.timestamp}</td>
                  <td className="mono">
                    {entry.actor}{' '}
                    <span style={{ color: 'var(--ink-dim)' }}>({entry.actorRole})</span>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        entry.eventType === 'RBAC_DENIED'
                          ? 'badge--block'
                          : entry.eventType === 'AGENT_MITIGATION'
                            ? 'badge--rate_limit'
                            : 'badge--allow'
                      }`}
                    >
                      {entry.eventType}
                    </span>
                  </td>
                  <td>{entry.target}</td>
                  <td style={{ color: 'var(--ink-muted)' }}>{entry.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
