/**
 * The winter scenery, as images.
 *
 * Both are decorative, so they carry an empty alt and the wrapper is hidden
 * from assistive technology: nothing here is information, and a screen reader
 * announcing "snowy tent" between the greeting and the button would be noise.
 *
 * The left edge is faded with a mask rather than a gradient overlay, so the
 * card's own background shows through and there is no hard seam to match.
 */

import type { CSSProperties } from 'react';
import cabinUrl from '../../assets/winter-cabin.webp';
import heroUrl from '../../assets/winter-hero.webp';

export interface WinterPhotoProps {
  /** How much of the card the picture covers, e.g. 'w-[62%]'. */
  widthClass: string;
  /** Which part of the picture to keep when it is cropped. */
  objectPosition?: string;
  /** Where the fade reaches full opacity. */
  fadeStop?: string;
  /** The very slow breathing zoom. Hero only. */
  zoom?: boolean;
  /**
   * The hero is the largest thing above the fold, so it loads eagerly - lazy
   * loading the one image a visitor is waiting for only delays it.
   */
  eager?: boolean;
  className?: string;
}

export function HeroPhoto({
  widthClass,
  objectPosition = 'right 60%',
  fadeStop = '46%',
  zoom = false,
  eager = false,
  className = '',
}: WinterPhotoProps) {
  return (
    <div
      aria-hidden="true"
      className={`wr-fade-left pointer-events-none absolute inset-y-0 right-0 ${widthClass} ${className}`}
      style={{ '--fade-stop': fadeStop } as CSSProperties}
    >
      <img
        src={heroUrl}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        draggable={false}
        className={`h-full w-full object-cover ${zoom ? 'wr-zoom' : ''}`}
        style={{ objectPosition }}
      />
    </div>
  );
}

/**
 * The same photograph as a band across the top of a card, for narrow screens
 * where a picture beside the words would leave the words two inches wide.
 */
export function PhotoBand({
  objectPosition = 'right 60%',
  className = '',
}: {
  objectPosition?: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={`wr-fade-bottom pointer-events-none w-full shrink-0 overflow-hidden ${className}`}
      style={{ '--fade-stop': '62%' } as CSSProperties}
    >
      <img
        src={heroUrl}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        className="h-full w-full object-cover"
        style={{ objectPosition }}
      />
    </div>
  );
}

/**
 * The cabin at the foot of the sidebar, dissolving into the navy above it.
 *
 * `objectPosition` exists because the crop depends on the box: the sidebar is
 * narrow and tall, where the top of the picture is the cabin, while a wide
 * panel on the sign-in screen needs to reach further down to find it.
 */
export function CabinPhoto({
  objectPosition = '50% 0%',
  className = '',
}: {
  objectPosition?: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={`wr-fade-top pointer-events-none relative w-full overflow-hidden ${className}`}
      style={{ '--fade-stop': '22%' } as CSSProperties}
    >
      <img
        src={cabinUrl}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        className="h-full w-full object-cover"
        style={{ objectPosition }}
      />
    </div>
  );
}
