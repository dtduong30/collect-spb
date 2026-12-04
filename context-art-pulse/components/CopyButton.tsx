'use client';
import { useEffect, useState } from 'react';
import { CheckIcon, CopyIcon } from './Icons';

/** Clipboard API needs a secure context; plain http (a phone on the LAN) falls back to a hidden textarea + execCommand. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
  document.body.append(ta);
  ta.select();
  ta.setSelectionRange(0, text.length); // iOS needs an explicit range
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* unsupported */ }
  ta.remove();
  return ok;
}

/** Copies `text` without opening anything (e.g. to paste into a private window); shows ✓ for a moment. */
export default function CopyButton({ text, label = 'Chép link' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(false), 1500); return () => clearTimeout(t); }, [done]);
  return (
    <button type="button" className={'icon copy-btn' + (done ? ' done' : '')} aria-label={done ? 'Đã chép' : label} title={label}
      onClick={async () => setDone(await copyText(text))}>
      {done ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
      <span className="sr-live" aria-live="polite">{done ? 'Đã chép' : ''}</span>
    </button>
  );
}
