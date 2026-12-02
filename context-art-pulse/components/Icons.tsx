// One stroke icon set (20px grid, 1.8 stroke, round caps) so the top bars read as one family.
type P = { size?: number };
const svg = (size: number, children: React.ReactNode) => (
  <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);

export const SearchIcon = ({ size = 20 }: P) => svg(size, <><circle cx="8.75" cy="8.75" r="5.25" /><path d="m12.75 12.75 4 4" /></>);
export const PlusIcon = ({ size = 20 }: P) => svg(size, <path d="M10 4.5v11M4.5 10h11" />);
export const LockIcon = ({ size = 20 }: P) => svg(size, <><rect x="4.25" y="8.75" width="11.5" height="8" rx="2" /><path d="M6.75 8.75V6.5a3.25 3.25 0 0 1 6.5 0v2.25" /></>);
export const UnlockIcon = ({ size = 20 }: P) => svg(size, <><rect x="4.25" y="8.75" width="11.5" height="8" rx="2" /><path d="M6.75 8.75V6.5a3.25 3.25 0 0 1 6.2-1.4" /></>);
export const ReloadIcon = ({ size = 20 }: P) => svg(size, <><path d="M17.1 12.5a7.5 7.5 0 1 1-1.8-7.8l3.9 3.6" /><path d="M19.2 3.3v5h-5" /></>);
