interface LyricsIconProps {
  size?: number;
  className?: string;
}

/**
 * Modern minimalist lyrics glyph: rounded lyric bars paired with a crisp note.
 */
export function LyricsIcon({ size = 16, className = '' }: LyricsIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="3" y="4.5" width="12.5" height="2.4" rx="1.2" fill="currentColor" opacity="0.95" />
      <rect x="3" y="9.8" width="9.5" height="2.4" rx="1.2" fill="currentColor" opacity="0.72" />
      <rect x="3" y="15.1" width="7" height="2.4" rx="1.2" fill="currentColor" opacity="0.52" />
      <path
        d="M17.2 6.2V15.4"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M17.2 6.2C18.9 6.6 20.4 7.7 21 9.2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="15" cy="16.2" r="2.7" fill="currentColor" />
    </svg>
  );
}
