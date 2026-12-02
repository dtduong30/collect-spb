'use client';
import { useEffect, useState } from 'react';
import { hasPin, setPin, unlockWithPin } from '@/lib/mode';
import { dialogOpen } from '@/lib/keyboard';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'];

/**
 * PIN pad. No text anywhere: dots for entered digits, a shake when wrong.
 * First use on a device sets the PIN (enter, then the same again).
 */
export default function Lock({ onClose, change = false }: { onClose: () => void; change?: boolean }) {
  const [pin, setPinText] = useState('');
  const [stage, setStage] = useState<'enter' | 'new' | 'confirm' | null>(null);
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
      <div className="pin" role="dialog" aria-label="🔒" onClick={(e) => e.stopPropagation()}>
        <div key={shake} className={'dots' + (shake ? ' shake' : '') + (stage === 'confirm' ? ' again' : '')} aria-hidden>
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}
        </div>
        <div className="keys">
          {KEYS.map((k) => (
            <button key={k} type="button" className={'key' + (k === '✓' ? ' go' : '')} onClick={() => press(k)} aria-label={k}>{k}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
