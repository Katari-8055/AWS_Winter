/**
 * The soft drift of snow along the bottom of a stat card.
 *
 * Decoration only: aria-hidden, no text, and it sits behind the content.
 */

export function SnowWave({ className = '' }: { className?: string }) {
  return (
    <svg
      className={`pointer-events-none absolute inset-x-0 bottom-0 h-12 w-full ${className}`}
      viewBox="0 0 400 48"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M0 30c40-14 72 10 112 4s62-22 104-16 70 24 110 18 54-16 74-20v42H0Z"
        fill="currentColor"
        opacity="0.08"
      />
      <path
        d="M0 38c46-10 78 8 120 3s66-18 108-13 66 20 104 15 48-12 68-15v27H0Z"
        fill="currentColor"
        opacity="0.14"
      />
    </svg>
  );
}

/**
 * Two snow hills for the foot of the status card. Decoration, like the wave.
 */
export function SnowHills({ className = '' }: { className?: string }) {
  return (
    <svg
      className={`pointer-events-none absolute inset-x-0 bottom-0 h-20 w-full ${className}`}
      viewBox="0 0 320 80"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M-20 62c38-26 74-26 112 0s74 22 112-4 78-14 116 6v26H-20Z"
        fill="currentColor"
        opacity="0.1"
      />
      <path
        d="M-20 70c44-20 80-16 118 4s72 10 110-8 74-6 112 10v14H-20Z"
        fill="currentColor"
        opacity="0.18"
      />
    </svg>
  );
}

/**
 * A solid snow crest, for where a dark photo header meets the white body of a
 * card. Set the text colour to whatever the body is and it reads as snow piled
 * against the bottom edge.
 */
export function SnowCrest({ className = '' }: { className?: string }) {
  return (
    <svg
      className={`pointer-events-none absolute inset-x-0 bottom-0 h-9 w-full ${className}`}
      viewBox="0 0 400 36"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M0 20c52-14 96 6 148 2s78-16 128-10 86 14 124 8v16H0Z"
        fill="currentColor"
        opacity="0.35"
      />
      <path d="M0 27c54-11 92 5 146 1s80-13 130-7 86 11 124 6v9H0Z" fill="currentColor" />
    </svg>
  );
}
