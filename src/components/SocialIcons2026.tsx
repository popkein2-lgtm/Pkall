import type { SVGProps } from 'react';
import {
  Broadcast,
  FacebookLogo as PhFacebookLogo,
  InstagramLogo as PhInstagramLogo,
  TelegramLogo as PhTelegramLogo,
  ThreadsLogo as PhThreadsLogo,
  TiktokLogo as PhTiktokLogo,
  WhatsappLogo as PhWhatsappLogo,
  XLogo as PhXLogo,
  YoutubeLogo as PhYoutubeLogo,
} from '@phosphor-icons/react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number | string };

export function WhatsAppLogo({ className, size = 20 }: IconProps) {
  return <PhWhatsappLogo size={size} weight="fill" className={className} />;
}

export function WhatsAppChannelLogo({ className, size = 20 }: IconProps) {
  const numSize = typeof size === 'number' ? size : Number.parseInt(String(size), 10) || 20;
  const badgeSize = Math.max(9, Math.round(numSize * 0.55));
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center ${className || ''}`}>
      <PhWhatsappLogo size={numSize} weight="fill" />
      <Broadcast
        size={badgeSize}
        weight="bold"
        className="absolute -right-1 -top-1 rounded-full bg-[#050806] p-[1px] text-white"
      />
    </span>
  );
}

export function InstagramLogo({ className, size = 20 }: IconProps) {
  return <PhInstagramLogo size={size} weight="bold" className={className} />;
}

export function FacebookLogo({ className, size = 20 }: IconProps) {
  return <PhFacebookLogo size={size} weight="fill" className={className} />;
}

export function YouTubeLogo({ className, size = 20 }: IconProps) {
  return <PhYoutubeLogo size={size} weight="fill" className={className} />;
}

export function XLogo({ className, size = 20 }: IconProps) {
  return <PhXLogo size={size} weight="bold" className={className} />;
}

export function ThreadsLogo({ className, size = 20 }: IconProps) {
  return <PhThreadsLogo size={size} weight="bold" className={className} />;
}

export function TikTokLogo({ className, size = 20 }: IconProps) {
  return <PhTiktokLogo size={size} weight="fill" className={className} />;
}

export function TelegramLogo({ className, size = 20 }: IconProps) {
  return <PhTelegramLogo size={size} weight="fill" className={className} />;
}
