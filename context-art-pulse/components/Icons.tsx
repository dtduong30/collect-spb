// One stroke icon set (20px grid, 1.8 stroke, round caps) so the top bars read as one family.
type P = { size?: number };
const svg = (size: number, children: React.ReactNode) => (
  <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);

export const SearchIcon = ({ size = 20 }: P) => svg(size, <><circle cx="8.75" cy="8.75" r="5.25" /><path d="m12.75 12.75 4 4" /></>);
export const CopyIcon = ({ size = 20 }: P) => svg(size, <><rect x="7" y="7" width="9.5" height="9.5" rx="2" /><path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7" /></>);
export const CheckIcon = ({ size = 20 }: P) => svg(size, <path d="m4.5 10.5 3.5 3.5 7.5-8" />);
export const BackIcon = ({ size = 20 }: P) => svg(size, <path d="M12.5 4 6.5 10l6 6" />);
export const MoreIcon = ({ size = 20 }: P) => svg(size, <><circle cx="4.5" cy="10" r="1.1" /><circle cx="10" cy="10" r="1.1" /><circle cx="15.5" cy="10" r="1.1" /></>);
export const PlusIcon = ({ size = 20 }: P) => svg(size, <path d="M10 4.5v11M4.5 10h11" />);
export const LockIcon = ({ size = 20 }: P) => svg(size, <><rect x="4.25" y="8.75" width="11.5" height="8" rx="2" /><path d="M6.75 8.75V6.5a3.25 3.25 0 0 1 6.5 0v2.25" /></>);
export const UnlockIcon = ({ size = 20 }: P) => svg(size, <><rect x="4.25" y="8.75" width="11.5" height="8" rx="2" /><path d="M6.75 8.75V6.5a3.25 3.25 0 0 1 6.2-1.4" /></>);
export const ReloadIcon = ({ size = 20 }: P) => svg(size, <><path d="M17.1 12.5a7.5 7.5 0 1 1-1.8-7.8l3.9 3.6" /><path d="M19.2 3.3v5h-5" /></>);
export const HomeIcon = ({ size = 20 }: P) => svg(size, <path d="M3.5 9 10 3.75 16.5 9v7a.75.75 0 0 1-.75.75H12.5v-5h-5v5H4.25A.75.75 0 0 1 3.5 16Z" />);
export const BookmarkIcon = ({ size = 20 }: P) => svg(size, <path d="M5.5 3.5h9v13L10 13.25 5.5 16.5Z" />);
export const EyeIcon = ({ size = 20 }: P) => svg(size, <><path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10Z" /><circle cx="10" cy="10" r="2.5" /></>);
