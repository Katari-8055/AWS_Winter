/**
 * The winter art set (Phase 11): original illustrations generated for
 * WinterRelief in one art direction (night-blue dusk, amber windows), then
 * resized to WebP for where each is shown. Imported through Vite, so every
 * file ships content-hashed.
 *
 * All of it is decoration: empty alt, wrapper hidden from assistive
 * technology. Nothing a reader needs is ever only in a picture.
 */

import type { CSSProperties } from 'react';
import adminRole from '../../assets/art/role-admin.webp';
import authLg from '../../assets/art/auth.webp';
import authSm from '../../assets/art/auth-sm.webp';
import centreRole from '../../assets/art/role-centre.webp';
import emptyCabin from '../../assets/art/empty-cabin.webp';
import emptySled from '../../assets/art/empty-sled.webp';
import heroLg from '../../assets/art/hero.webp';
import heroSm from '../../assets/art/hero-sm.webp';
import lostRace from '../../assets/art/lost-race.webp';
import shelterRole from '../../assets/art/role-shelter.webp';
import sidebar from '../../assets/art/sidebar.webp';
import volunteerRole from '../../assets/art/role-volunteer.webp';

export interface ArtSource {
  src: string;
  srcSet?: string;
}

export const ART = {
  hero: { src: heroLg, srcSet: `${heroSm} 900w, ${heroLg} 1792w` },
  auth: { src: authLg, srcSet: `${authSm} 800w, ${authLg} 1400w` },
  sidebar: { src: sidebar },
  lostRace: { src: lostRace },
  emptyCabin: { src: emptyCabin },
  emptySled: { src: emptySled },
  roleVolunteer: { src: volunteerRole },
  roleShelter: { src: shelterRole },
  roleCentre: { src: centreRole },
  roleAdmin: { src: adminRole },
} satisfies Record<string, ArtSource>;

export type ArtName = keyof typeof ART;

/**
 * A decorative picture that fills its box. `eager` only for the largest thing
 * above the fold; everything else loads lazily.
 */
export function ArtImage({
  name,
  className = '',
  imgClassName = '',
  objectPosition = 'center',
  sizes = '100vw',
  eager = false,
  style,
}: {
  name: ArtName;
  className?: string;
  imgClassName?: string;
  objectPosition?: string;
  sizes?: string;
  eager?: boolean;
  style?: CSSProperties;
}) {
  const art: ArtSource = ART[name];
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none overflow-hidden ${className}`}
      style={style}
    >
      <img
        src={art.src}
        {...(art.srcSet ? { srcSet: art.srcSet, sizes } : {})}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        draggable={false}
        className={`h-full w-full object-cover ${imgClassName}`}
        style={{ objectPosition }}
      />
    </div>
  );
}
