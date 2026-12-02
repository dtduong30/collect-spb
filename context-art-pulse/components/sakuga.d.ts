// Vendored Sakuga VFX custom elements (public/sakuga-vfx/, MIT). Loaded as plain scripts in app/layout.tsx.
import type { DetailedHTMLProps, HTMLAttributes } from 'react';

type El<A = {}> = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & A & { class?: string };

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'sakuga-button': El<{ variant?: 'secondary'; disabled?: boolean; type?: string }>;
      'sakuga-tabs': El<{ label?: string }>;
      'sakuga-input': El<{ label?: string; placeholder?: string; value?: string; name?: string; autofocus?: boolean }>;
    }
  }
}

/** Sakuga elements' imperative bits the app calls. */
export type SakugaButton = HTMLElement & { done(): void };
export type SakugaInput = HTMLElement & { value: string; focus(): void };
