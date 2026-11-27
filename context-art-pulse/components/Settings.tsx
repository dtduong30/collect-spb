import { useEffect, useState, type FormEvent } from 'react';
import { db } from '@/lib/local';
import { getSnapshot, setPin } from '@/lib/mode';

/** Settings (spec §8): logout, change PIN, Discord error count, re-run title fetch, JSON backup. */
export default function Settings() {
  const [errors, setErrors] = useState<number | 'fail' | null>(null);
  const [pin, setPinText] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    fetch('/api/settings').then((r) => (r.ok ? r.json() : null)).then((r) => setErrors(r ? r.discordErrors : 'fail')).catch(() => setErrors('fail'));
  }, []);

  async function changePin(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(pin)) return setMsg('PIN gồm 4–6 số');
    try { await setPin(pin); setMsg('Đã đổi PIN'); } catch { setMsg('Mở 18+ trước khi đổi PIN'); }
    setPinText('');
  }

  async function titles() {
    setMsg('Đang lấy tiêu đề…');
    const r = await fetch('/api/settings', { method: 'POST' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    setMsg(r ? `Tiêu đề: ${r.ok} ok, ${r.failed} lỗi, ${r.blocked} bị chặn` : 'Không chạy được (offline?)');
  }

  async function backup() {
    // the PIN hash and WebAuthn id stay on the device; secret items only leave it while the vault is open
    const vault = getSnapshot().vaultOpen;
    const out = Object.fromEntries(await Promise.all(db.tables.map(async (t) => [t.name,
      (await t.toArray()).filter((r) => t.name === 'meta' ? !['pin', 'webauthnId'].includes(r.key) : t.name !== 'items' || vault || !r.secret)] as const)));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
    a.download = `art-pulse-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div className="fade set">
      <h3 className="sec"><span>Discord</span></h3>
      <p>{errors === null ? 'Discord: …' : errors === 'fail' ? 'Discord: không tải được' : `Discord: ${errors} lỗi`}</p>
      <h3 className="sec"><span>Dữ liệu</span></h3>
      <div className="acts">
        <button type="button" className="btn" onClick={titles}>Lấy lại tiêu đề</button>
        <button type="button" className="btn" onClick={backup} title="Mục bí mật chỉ có khi két đang mở">Xuất JSON</button>
      </div>
      <h3 className="sec"><span>PIN 18+</span></h3>
      <form className="acts" onSubmit={changePin}>
        <input className="inp" type="password" inputMode="numeric" autoComplete="off" maxLength={6} aria-label="PIN mới" placeholder="PIN mới"
          value={pin} onChange={(e) => setPinText(e.target.value.replace(/\D/g, ''))} />
        <button type="submit" className="btn">Đổi PIN</button>
      </form>
      {msg && <p role="status">{msg}</p>}
      <h3 className="sec"><span>Tài khoản</span></h3>
      <form method="post" action="/api/logout"><button type="submit" className="btn warn">Đăng xuất</button></form>
    </div>
  );
}
