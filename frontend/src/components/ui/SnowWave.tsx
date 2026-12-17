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
