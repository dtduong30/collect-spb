const YEAR_MS = 365 * 24 * 3600 * 1000;
const enc = new TextEncoder();

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
const key = (secret, usage) =>
  crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);

export async function makeCookie(secret, now = Date.now()) {
  const exp = String(now + YEAR_MS);
  const sig = b64u(await crypto.subtle.sign('HMAC', await key(secret, 'sign'), enc.encode(exp)));
  return `qv=${exp}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`;
}

export async function isAuthed(request, secret, now = Date.now()) {
  try {
    const m = /(?:^|;\s*)qv=([^;]*)/.exec(request.headers.get('Cookie') || '');
    const parts = m && m[1].split('.');
    if (!parts || parts.length !== 2 || !/^\d+$/.test(parts[0])) return false;
    const ok = await crypto.subtle.verify('HMAC', await key(secret, 'verify'),
      unb64u(parts[1]), enc.encode(parts[0]));
    return ok && Number(parts[0]) > now;
  } catch {
    return false;
  }
}

export async function checkPassword(given, expected) {
  const [a, b] = await Promise.all([given, expected].map(async (s) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))));
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
