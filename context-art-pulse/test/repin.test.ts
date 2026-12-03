import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { gate, hashPassword } from '../lib/auth';
import { POST } from '../app/api/repin/route';

const req = (body: unknown, ip: string) => new NextRequest('http://x/api/repin', {
  method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
});

describe('/api/repin (Quên PIN)', () => {
  it('needs a session like every other api route', () => {
    expect(gate('/api/repin', undefined, null, { SESSION_SECRET: 's' })).toBe('unauthorized');
  });
  it('200 for the app password, 403 for a wrong or missing one, 429 after 5 tries a minute', async () => {
    process.env.APP_PASSWORD_HASH = await hashPassword('right');
    expect((await POST(req({ password: 'right' }, '1.1.1.1'))).status).toBe(200);
    expect((await POST(req({ password: 'nope' }, '1.1.1.2'))).status).toBe(403);
    expect((await POST(req({}, '1.1.1.3'))).status).toBe(403);
    for (let i = 0; i < 5; i++) await POST(req({ password: 'nope' }, '1.1.1.4'));
    expect((await POST(req({ password: 'right' }, '1.1.1.4'))).status).toBe(429);
  });
  it('500 when the server has no password hash', async () => {
    delete process.env.APP_PASSWORD_HASH;
    expect((await POST(req({ password: 'x' }, '1.1.1.5'))).status).toBe(500);
  });
});
