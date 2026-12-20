/**
 * The frame for the screens outside the app: sign up, confirm the code, wait
 * for approval. The same split screen as sign-in: the winter scene on the
 * left (a banner on a phone), the step itself on the right.
 * One main action per screen (AGENTS.md UX rules).
 */

import type { ReactNode } from 'react';
import { LanguageSwitcher } from './LanguageSwitcher.jsx';
import { AuthScene } from './AuthScene.jsx';

export function AuthFrame({
  title,
  lead,
  children,
  wide = false,
}: {
  title: string;
  lead?: ReactNode;
  children: ReactNode;
  /** The sign-up form with its map needs more room than a code box. */
  wide?: boolean;
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
      <AuthScene />

      <div className="flex min-w-0 flex-col px-4 py-6 sm:px-8 lg:py-10">
        {/* Above everything: a Hindi reader must not have to finish a step
            before they can change the language. */}
        <div className="flex justify-end">
          <LanguageSwitcher tone="light" />
        </div>

        <main
          className={`wr-page mx-auto mt-6 w-full lg:my-auto ${wide ? 'max-w-2xl' : 'max-w-md'}`}
        >
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">{title}</h1>
          {lead ? <div className="mt-2 text-sm leading-relaxed text-ink-soft">{lead}</div> : null}
          <div className="mt-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
