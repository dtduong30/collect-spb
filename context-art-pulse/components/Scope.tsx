'use client';
import { setScope, useMode, type Scope as S } from '@/lib/mode';
import { LockIcon } from './Icons';

const STEPS: [S, React.ReactNode][] = [['all', 'Tất cả'], ['public', 'Thường'], ['private', <LockIcon key="l" size={14} />]];

/** Shown only while unlocked: which items every list, count and search shows. Locking resets it to Tất cả. */
export default function Scope() {
  const { unlocked, scope } = useMode();
  if (!unlocked) return null;
  return (
    <span className="scope" role="group">
      {STEPS.map(([s, label]) => (
        <button key={s} type="button" className={'chip' + (scope === s ? ' on' : '')} aria-pressed={scope === s} aria-label={s === 'private' ? '🔒' : undefined} onClick={() => setScope(s)}>{label}</button>
      ))}
    </span>
  );
}
