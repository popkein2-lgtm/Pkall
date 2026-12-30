import { useEffect, useState } from 'react';
import { PK_TRANSPARENT_WATERMARK_SVG } from './PkAiLogo.tsx';

interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  sizeClass?: string;
  textClass?: string;
  className?: string;
  alt?: string;
}

const AVATAR_GRADIENTS = [
  'from-[#00C853] to-[#007E33]',
  'from-[#FF7A00] to-[#C84B00]',
  'from-[#2563EB] to-[#1D4ED8]',
  'from-[#9333EA] to-[#6B21A8]',
  'from-[#E11D48] to-[#9F1239]',
  'from-[#0D9488] to-[#115E59]',
  'from-[#D97706] to-[#92400E]',
  'from-[#4F46E5] to-[#3730A3]',
] as const;

export function isBrandLogoAvatar(url?: string | null): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed === PK_TRANSPARENT_WATERMARK_SVG) return true;
  const lower = trimmed.toLowerCase();
  return (
    lower.includes('pk_favicon') ||
    lower.includes('pk-watermark') ||
    lower.includes('favicon.svg') ||
    (lower.startsWith('data:image/svg+xml') && lower.includes('pk'))
  );
}

export function getAvatarInitial(name?: string | null): string {
  const clean = (name || '').trim().replace(/^@+/, '');
  if (!clean) return 'U';
  const match = clean.match(/[a-zA-Z0-9]/);
  return (match ? match[0] : clean[0]).toUpperCase();
}

function getGradientForName(name?: string | null): string {
  const key = (name || 'user').trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) % 100000;
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

export function UserAvatar({
  src,
  name,
  sizeClass = 'h-9 w-9',
  textClass = 'text-xs',
  className = '',
  alt,
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const validPhoto = Boolean(src && !isBrandLogoAvatar(src) && !imgFailed);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  if (validPhoto) {
    return (
      <img
        src={src as string}
        alt={alt || name || 'User'}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} shrink-0 rounded-full object-cover ${className}`}
      />
    );
  }

  const initial = getAvatarInitial(name);
  const gradient = getGradientForName(name);

  return (
    <span
      role="img"
      aria-label={alt || name || 'User avatar'}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full bg-gradient-to-br ${gradient} font-display font-extrabold text-white shadow-inner ${sizeClass} ${textClass} ${className}`}
    >
      {initial}
    </span>
  );
}
