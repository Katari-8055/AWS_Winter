/**
 * Fade-and-rise, staggered.
 *
 * The delay is a CSS custom property rather than a class per index, so a list
 * of any length staggers without generating classes Tailwind cannot see. The
 * animation itself is defined in index.css and is removed entirely under
 * prefers-reduced-motion.
 */

import type { CSSProperties, ElementType, ReactNode } from 'react';

export function Reveal({
  children,
  /** Position in the row or list. 70ms apart reads as "one by one". */
  index = 0,
  step = 70,
  as: Tag = 'div',
  className = '',
}: {
  children: ReactNode;
  index?: number;
  step?: number;
  as?: ElementType;
  className?: string;
}) {
  // Capped: the twentieth card in a long list should not wait a second and a
  // half for its turn.
  const delay = Math.min(index, 8) * step;

  return (
    <Tag
      className={`wr-rise ${className}`}
      style={{ '--rise-delay': `${delay}ms` } as CSSProperties}
    >
      {children}
    </Tag>
  );
}
