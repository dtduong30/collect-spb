import { useState, useSyncExternalStore, type FormEvent, type RefObject } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, pendingCount, rejectedRows } from '@/lib/local';
import { lock, setPin, unlockWithPin, unlockWithPlatformAuth } from '@/lib/mode';
import { syncNow } from '@/lib/sync-client';
import { syncDot } from '@/lib/syncdot';

const onOnline = (f: () => void) => {
  addEventListener('online', f); addEventListener('offline', f);
  return () => { removeEventListener('online', f); removeEventListener('offline', f); };
};

type Props = { q: string; setQ: (q: string) => void; qRef: RefObject<HTMLInputElement | null>; adult: boolean; onAdd: () => void };

export default function Header({ q, setQ, qRef, adult, onAdd }: Props) {
  const pending = useLiveQuery(pendingCount, [], 0);
  const rejected = useLiveQuery(rejectedRows, [], []);
  const online = useSyncExternalStore(onOnline, () => navigator.onLine, () => true);
  const [ask, setAsk] = useState(false);
  const synced = online && pending === 0;
  const dot = syncDot(online, pending, rejected.length);

  return (
    <div className="hrow">
      <span className="brand">art<b>·</b>pulse</span>
      <input ref={qRef} type="search" className="q" placeholder="Tìm mọi thứ… ( / )" aria-label="Tìm" autoComplete="off"
        value={q} onChange={(e) => setQ(e.target.value)} />
      <button type="button" className="addb" aria-label="Thêm" title="Thêm ( n )" onClick={onAdd}>+</button>
      <button type="button" className={'mode' + (adult ? ' on' : '')} onClick={() => (adult ? lock() : setAsk(true))}>{adult ? '18+ 🔓' : 'SFW'}</button>
      <button type="button" className={'sync' + (synced ? '' : ' off') + (dot.hollow ? ' hollow' : '')} title={dot.label} aria-label={dot.label} onClick={() => { syncNow().catch(() => {}); }}>
        <i />{dot.pending && <span className="n">{dot.pending}</span>}{dot.rejected && <span className="n bad">{dot.rejected}</span>}
      </button>
      {ask && <Unlock onClose={() => setAsk(false)} />}
    </div>
  );
}

/** PIN unlock; the first time it sets the PIN (4–6 digits). */
function Unlock({ onClose }: { onClose: () => void }) {
  const hasPin = useLiveQuery(async () => !!(await db.meta.get('pin')), []);
  const [pin, setPinText] = useState('');
  const [err, setErr] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    if (!/^\d{4,6}$/.test(pin)) return setErr('PIN gồm 4–6 số');
    try {
      if (!hasPin) await setPin(pin);
      if (await unlockWithPin(pin)) return onClose();
      setErr('Sai PIN');
    } catch { setErr('Không đặt được PIN'); }
    setPinText('');
  }
  async function platform() {
    if (await unlockWithPlatformAuth()) onClose();
    else setErr('Không mở được bằng Face ID / vân tay');
  }

  if (hasPin === undefined) return null;
  return (
    <div className="modal fade" onClick={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form onSubmit={submit}>
        <div>{hasPin ? 'Nhập PIN để mở 18+' : 'Đặt PIN (4–6 số) cho chế độ 18+'}</div>
        <input className="pin" type="password" inputMode="numeric" autoComplete="off" maxLength={6} autoFocus aria-label="PIN"
          value={pin} onChange={(e) => setPinText(e.target.value.replace(/\D/g, ''))} />
        {err && <p className="err" role="alert">{err}</p>}
        <div className="acts">
          <button type="submit" className="btn pri">{hasPin ? 'Mở' : 'Đặt PIN'}</button>
          <button type="button" className="btn" onClick={platform}>Face ID / vân tay</button>
          <button type="button" className="btn" onClick={onClose}>Huỷ</button>
        </div>
      </form>
    </div>
  );
}
