export const ADMIN_DISPLAY_NAME = 'Admin pop_Kein';

export function isAdminIdentity(
  name?: string | null,
  isAdminFlag?: boolean | null,
  isVerifiedFlag?: boolean | null
): boolean {
  if (isAdminFlag || isVerifiedFlag) return true;
  const normalized = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return (
    normalized === 'admin pop_kein' ||
    normalized === 'admin popkein' ||
    normalized === 'pop_kein'
  );
}

interface VerifiedBadgeProps {
  size?: number;
  className?: string;
  title?: string;
}

/**
 * Meta / Instagram-style blue scalloped rosette verified badge.
 */
export function VerifiedBadge({
  size = 14,
  className = '',
  title = 'Verified',
}: VerifiedBadgeProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role="img"
      aria-label={title}
      className={`inline-block shrink-0 align-middle ${className}`}
    >
      <title>{title}</title>
      <path
        d="M12 1.6l2.38 1.98 3.06-.42 1.24 2.83 2.83 1.24-.42 3.06L23.07 12l-1.98 2.38.42 3.06-2.83 1.24-1.24 2.83-3.06-.42L12 22.4l-2.38-1.98-3.06.42-1.24-2.83-2.83-1.24.42-3.06L.93 12l1.98-2.38-.42-3.06 2.83-1.24 1.24-2.83 3.06.42L12 1.6z"
        fill="#0095F6"
      />
      <path
        d="M10.25 15.85l-3.2-3.2 1.35-1.35 1.85 1.85 4.8-4.8 1.35 1.35-6.15 6.15z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

interface UserNameWithBadgeProps {
  name: string;
  isAdmin?: boolean | null;
  isVerified?: boolean | null;
  badgeSize?: number;
  className?: string;
}

export function UserNameWithBadge({
  name,
  isAdmin,
  isVerified,
  badgeSize = 14,
  className = '',
}: UserNameWithBadgeProps) {
  const verified = isAdminIdentity(name, isAdmin, isVerified);
  const label = isAdmin ? ADMIN_DISPLAY_NAME : name;
  return (
    <span className={`inline-flex max-w-full items-center gap-1 ${className}`}>
      <span className="truncate">{label}</span>
      {verified ? <VerifiedBadge size={badgeSize} title="Verified by Meta" /> : null}
    </span>
  );
}
