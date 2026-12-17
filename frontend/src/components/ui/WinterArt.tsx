/**
 * The winter scenery: a snowy cabin for the foot of the sidebar, and a glowing
 * tent for the hero.
 *
 * Hand-written SVG rather than an image file: it inherits the palette, scales
 * to any width, costs no request, and adds no dependency. Decoration only, so
 * both are aria-hidden.
 */

export function CabinArt({ className = '' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 200 120"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* pines */}
      <path d="M34 92 46 58l12 34Z" fill="#1c3157" />
      <path d="M36 80 46 52l10 28Z" fill="#24416f" />
      <path d="M150 94 164 54l14 40Z" fill="#1c3157" />
      <path d="M152 82 164 48l12 34Z" fill="#24416f" />
      <rect x="44" y="90" width="4" height="8" fill="#16274a" />
      <rect x="162" y="92" width="4" height="8" fill="#16274a" />

      {/* cabin */}
      <path d="M74 96V66h52v30Z" fill="#27406d" />
      <path d="M68 68 100 44l32 24Z" fill="#32528a" />
      {/* snow on the roof */}
      <path d="M68 68 100 44l32 24c-10 2-18-3-32-3s-22 5-32 3Z" fill="#eaf2f8" opacity="0.92" />
      {/* the glow */}
      <rect x="92" y="74" width="16" height="14" rx="2" fill="#f5a524" />
      <rect x="92" y="74" width="16" height="14" rx="2" fill="#f5a524" opacity="0.5" />
      <path d="M86 88h28l6 10H80Z" fill="#f5a524" opacity="0.16" />

      {/* snow line */}
      <path d="M0 98c24-6 40 4 64 2s40-8 66-6 44 10 70 6v20H0Z" fill="#eaf2f8" opacity="0.9" />
      <circle cx="24" cy="30" r="2" fill="#ffffff" opacity="0.5" />
      <circle cx="120" cy="22" r="1.6" fill="#ffffff" opacity="0.4" />
      <circle cx="176" cy="34" r="2" fill="#ffffff" opacity="0.45" />
    </svg>
  );
}

export function TentArt({ className = '' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 240 160"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* distant pines */}
      <path d="M18 128 34 78l16 50Z" fill="currentColor" opacity="0.18" />
      <path d="M196 132 214 74l18 58Z" fill="currentColor" opacity="0.14" />

      {/* tent */}
      <path d="M120 44 180 130H60Z" fill="currentColor" opacity="0.28" />
      <path d="M120 44 150 130h-60Z" fill="#f5a524" opacity="0.5" />
      <path d="M120 70v60" stroke="#f5a524" strokeWidth="3" opacity="0.8" />

      {/* fire */}
      <ellipse cx="196" cy="130" rx="16" ry="4" fill="#f5a524" opacity="0.25" />
      <path d="M196 112c6 6 9 10 9 14a9 9 0 0 1-18 0c0-4 3-8 9-14Z" fill="#f5a524" opacity="0.85" />

      {/* snow ground */}
      <path d="M0 130c30-8 52 6 84 4s52-10 86-7 48 9 70 5v28H0Z" fill="#ffffff" opacity="0.5" />
    </svg>
  );
}
