'use client';
import { setScope, useMode, type Scope as S } from '@/lib/mode';
import { LockIcon } from './Icons';

const STEPS: [S, React.ReactNode][] = [['all', 'Tất cả'], ['public', 'Thường'], ['private', <LockIcon key="l" size={13} />]];

type Props = { variant?: 'card' | 'bar' };

/** Shown only while unlocked: which items every list, count and search shows. Locking resets it to Tất cả. */
export default function Scope({ variant = 'bar' }: Props) {
  const { unlocked, scope } = useMode();
  if (!unlocked) return null;
  const i = STEPS.findIndex(([k]) => k === scope);
  // segmented control: one track, a thumb that slides to the picked step
  return (
    <div className={`seg ${variant}`} role="radiogroup" style={{ '--i': i } as React.CSSProperties}>
      {STEPS.map(([s, label]) => (
        <button key={s} type="button" role="radio" aria-checked={scope === s} aria-label={s === 'private' ? '🔒' : undefined} onClick={() => setScope(s)}>{label}</button>
      ))}
    </div>
  );
}
