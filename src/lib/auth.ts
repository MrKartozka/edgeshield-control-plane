import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getDb, recordAuditDb, verifyPassword } from './db';
import type { UserRole } from './i18n';

export const SESSION_COOKIE = 'edgeshield_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export function authenticateUser(email: string, password: string): { user: SessionUser; token: string } | null {
  const db = getDb();
  const row = db
    .prepare('SELECT id, email, name, role, password_hash FROM users WHERE lower(email) = lower(?)')
    .get(email.trim()) as
    | { id: string; email: string; name: string; role: UserRole; password_hash: string }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) return null;

  const token = crypto.randomBytes(24).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, row.id, expiresAt);
  recordAuditDb(db, row.email, row.role, 'USER_LOGIN', 'Session', `Authenticated via scrypt (${row.role})`);

  return {
    token,
    user: { id: row.id, email: row.email, name: row.name, role: row.role },
  };
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`,
    )
    .get(token) as
    | { id: string; email: string; name: string; role: UserRole; expires_at: number }
    | undefined;

  if (!row) return null;
  if (row.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }

  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

export async function logoutCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return;
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export async function requireAdmin(): Promise<{ user: SessionUser } | { error: NextResponse }> {
  const user = await getSessionUser();
  if (!user) {
    return {
      error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
    };
  }
  if (user.role !== 'admin') {
    const db = getDb();
    recordAuditDb(db, user.email, user.role, 'RBAC_DENIED', 'Mutation API', 'Blocked write attempt by viewer role');
    return {
      error: NextResponse.json({ error: 'Forbidden: admin role required' }, { status: 403 }),
    };
  }
  return { user };
}
