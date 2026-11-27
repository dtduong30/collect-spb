export type Tab = 'xem' | 'nguoi' | 'nguon' | 'hopthu' | 'caidat';
const TABS: [Tab, string][] = [['xem', 'Xem'], ['nguoi', 'Diễn viên'], ['nguon', 'Nguồn'], ['hopthu', 'Hộp thư'], ['caidat', 'Cài đặt']];

/** Tabs under the header on desktop; a fixed bottom bar on mobile (CSS). */
export default function TabBar({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  return (
    <nav className="tabs">
      {TABS.map(([t, label]) => (
        <button key={t} type="button" aria-current={tab === t ? 'page' : undefined} onClick={() => onTab(t)}>{label}</button>
      ))}
    </nav>
  );
}
