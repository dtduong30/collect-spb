import { describe, expect, it } from 'vitest';
import { gate, hashPassword, rateLimit, signSession, verifyPassword, verifySession } from '../lib/auth';

const S = 'test-secret';

describe('password', () => {
  it('hash/verify round trip, wrong password false', async () => {
    const h = await hashPassword('correct horse');
    expect(h).toMatch(/^[0-9a-f]+:[0-9a-f]+$/);
    expect(await verifyPassword('correct horse', h)).toBe(true);
    expect(await verifyPassword('wrong', h)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
});

describe('session', () => {
  it('valid cookie passes, tampered or other-secret fails', () => {
    const c = signSession(S);
    expect(verifySession(c, S)).toBe(true);
    expect(verifySession(c.slice(0, -1) + (c.endsWith('0') ? '1' : '0'), S)).toBe(false);
    expect(verifySession('1.' + c.split('.').slice(1).join('.'), S)).toBe(false);
    expect(verifySession(c, 'other')).toBe(false);
    expect(verifySession('', S)).toBe(false);
    expect(verifySession(c, '')).toBe(false);
  });
  it('expires after a year', () => {
    const old = signSession(S, Date.now() - 366 * 864e5);
    expect(verifySession(old, S)).toBe(false);
  });
});

describe('rateLimit', () => {
  it('6th try within a minute is limited, other ips are not', () => {
    for (let i = 0; i < 5; i++) expect(rateLimit('1.1.1.1', 1000 + i)).toBe(true);
    expect(rateLimit('1.1.1.1', 2000)).toBe(false);
    expect(rateLimit('2.2.2.2', 2000)).toBe(true);
    expect(rateLimit('1.1.1.1', 62_000)).toBe(true);
  });
});

describe('gate', () => {
  const env = { SESSION_SECRET: S, CRON_SECRET: 'cron' };
  const ok = signSession(S);
  it('api needs a session', () => {
    expect(gate('/api/sync', undefined, null, env)).toBe('unauthorized');
    expect(gate('/api/sync', ok, null, env)).toBe('next');
  });
  it('login is open, cron needs the bearer', () => {
    expect(gate('/api/login', undefined, null, env)).toBe('next');
    expect(gate('/login', undefined, null, env)).toBe('next');
    expect(gate('/api/cron/daily', undefined, 'Bearer cron', env)).toBe('next');
    expect(gate('/api/cron/daily', ok, 'Bearer nope', env)).toBe('unauthorized');
    expect(gate('/api/cron/daily', undefined, 'Bearer ', { ...env, CRON_SECRET: '' })).toBe('unauthorized');
  });
  it('pages redirect to login', () => {
    expect(gate('/', undefined, null, env)).toBe('login');
    expect(gate('/', ok, null, env)).toBe('next');
  });
  it('fails closed without SESSION_SECRET', () => {
    expect(gate('/api/sync', signSession(''), null, { CRON_SECRET: 'cron' })).toBe('unauthorized');
  });
});
