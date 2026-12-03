'use client';
import { useEffect, useState } from 'react';
import { forgetPin, hasPin, setPin, unlockWithPin } from '@/lib/mode';
import { dialogOpen } from '@/lib/keyboard';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'];
const FORGOT_ERR = { wrong: 'Sai mật khẩu', limit: 'Đợi 1 phút rồi thử lại', error: 'Không kiểm tra được, thử lại' } as const;

/**
 * PIN pad. No text anywhere: dots for entered digits, a shake when wrong.
 * First use on a device sets the PIN (enter, then the same again).
 * Quên PIN: the app password (checked by the server) clears this device's PIN, then a new one is set.
 */
export default function Lock({ onClose, change = false }: { onClose: () => void; change?: boolean }) {
  const [pin, setPinText] = useState('');
  const [stage, setStage] = useState<'enter' | 'new' | 'confirm' | 'forgot' | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [first, setFirst] = useState('');
  const [shake, setShake] = useState(0);

  useEffect(() => { hasPin().then((has) => setStage(has && !change ? 'enter' : 'new')); }, [change]);

  const fail = () => { setPinText(''); setShake((n) => n + 1); };
  async function submit(p: string) {
    if (p.length < 4) return fail();
    if (stage === 'enter') return (await unlockWithPin(p)) ? onClose() : fail();
    if (stage === 'new') { setFirst(p); setPinText(''); return setStage('confirm'); }
    if (p !== first) { setStage('new'); setFirst(''); return fail(); }
    await setPin(p);
    if (await unlockWithPin(p)) onClose();
  }
  async function forgot(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const pw = new FormData(e.currentTarget).get('password');
    if (typeof pw !== 'string' || !pw || busy) return;
    setBusy(true);
    const r = await forgetPin(pw);
    setBusy(false);
    if (r === 'ok') { setErr(''); setPinText(''); setStage('new'); } else setErr(FORGOT_ERR[r]);
  }
  function press(k: string) {
    if (k === '⌫') return setPinText((p) => p.slice(0, -1));
    if (k === '✓') return void submit(pin);
    if (pin.length < 6) setPinText(pin + k);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ignore keys while another dialog (Thêm/⌘K) is open
      if (dialogOpen()) return;
      if (e.key === 'Escape') onClose();
      else if (stage === 'forgot') return; // the password field takes the keys
      else if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('⌫');
      else if (e.key === 'Enter') press('✓');
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  if (!stage) return null;
  return (
    <div className="scrim" onClick={onClose}>
      <div className="pin" role="dialog" aria-label="Mã PIN" onClick={(e) => e.stopPropagation()}>
        {stage === 'forgot' ? (
          <form className="pin-forgot" onSubmit={forgot}>
            <input name="password" type="password" placeholder="Mật khẩu" autoComplete="current-password" autoFocus required />
            {err && <p className="pin-err" role="alert">{err}</p>}
            <button type="submit" className="pin-go" disabled={busy}>Đặt PIN mới</button>
            <button type="button" className="pin-link" onClick={() => { setErr(''); setStage('enter'); }}>Huỷ</button>
          </form>
        ) : (<>
        <div key={shake} className={'dots' + (shake ? ' shake' : '') + (stage === 'confirm' ? ' again' : '')} aria-hidden>
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}
        </div>
        <div className="keys">
          {KEYS.map((k) => (
            <button key={k} type="button" className={'key' + (k === '✓' ? ' go' : '')} onClick={() => press(k)} aria-label={k}>{k}</button>
          ))}
        </div>
        {stage === 'enter' && <button type="button" className="pin-link" onClick={() => setStage('forgot')}>Quên PIN</button>}
        </>)}
      </div>
    </div>
  );
}
