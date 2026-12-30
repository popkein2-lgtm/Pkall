import { EnvelopeSimple } from '@phosphor-icons/react';
import type { PublicRuntimeConfig } from '../types/pkall.ts';
import {
  FacebookLogo,
  InstagramLogo,
  TelegramLogo,
  ThreadsLogo,
  TikTokLogo,
  WhatsAppChannelLogo,
  WhatsAppLogo,
  YouTubeLogo,
} from './SocialIcons2026.tsx';

interface SocialConnectBarProps {
  runtimeConfig: PublicRuntimeConfig | null;
  compact?: boolean;
}

export function SocialConnectBar({ runtimeConfig, compact = false }: SocialConnectBarProps) {
  const channelUrl =
    runtimeConfig?.whatsappChannelUrl ||
    'https://whatsapp.com/channel/0029VaPKAllChannel';

  const items = [
    {
      name: 'WhatsApp',
      href: 'https://wa.me/?text=Join%20PK%20All',
      icon: WhatsAppLogo,
      color: 'bg-[#25D366] text-[#050806] border-[#6BFF9E]/75 shadow-[0_3px_12px_rgba(37,211,102,0.35)]',
    },
    {
      name: 'WhatsApp Channel',
      href: channelUrl,
      icon: WhatsAppChannelLogo,
      color: 'bg-[#128C7E] text-white border-[#25D366]/80 shadow-[0_3px_12px_rgba(18,140,126,0.4)]',
    },
    {
      name: 'Facebook',
      href: runtimeConfig?.socialLinks.facebook || 'https://www.facebook.com/profile.php?id=61597677483722',
      icon: FacebookLogo,
      color: 'bg-[#1877F2] text-white border-[#6CB2FF]/75 shadow-[0_3px_12px_rgba(24,119,242,0.4)]',
    },
    {
      name: 'Threads',
      href: runtimeConfig?.socialLinks.threads || 'https://threads.net',
      icon: ThreadsLogo,
      color: 'bg-neutral-900 text-white border-white/80 shadow-[0_3px_12px_rgba(255,255,255,0.18)]',
    },
    {
      name: 'TikTok',
      href: runtimeConfig?.socialLinks.tiktok || 'https://tiktok.com',
      icon: TikTokLogo,
      color: 'bg-neutral-950 text-white border-[#00F2EA]/85 shadow-[0_3px_12px_rgba(255,0,80,0.32)]',
    },
    {
      name: 'Instagram',
      href: runtimeConfig?.socialLinks.instagram || 'https://instagram.com',
      icon: InstagramLogo,
      color: 'bg-gradient-to-tr from-[#FEDA75] via-[#DD2A7B] to-[#515BD4] text-white border-white/55 shadow-[0_3px_12px_rgba(221,42,123,0.4)]',
    },
    {
      name: 'YouTube',
      href: runtimeConfig?.socialLinks.youtube || 'https://youtube.com',
      icon: YouTubeLogo,
      color: 'bg-[#FF0000] text-white border-[#FF7A7A]/75 shadow-[0_3px_12px_rgba(255,0,0,0.4)]',
    },
    {
      name: 'Telegram',
      href: runtimeConfig?.socialLinks.telegram || 'https://t.me',
      icon: TelegramLogo,
      color: 'bg-[#26A5E4] text-white border-[#7FD4FF]/75 shadow-[0_3px_12px_rgba(38,165,228,0.4)]',
    },
    ...(runtimeConfig?.socialLinks.email
      ? [
          {
            name: 'Email',
            href: runtimeConfig.socialLinks.email,
            icon: EnvelopeSimple,
            color: 'bg-[#00FF66] text-[#050806] border-white/50 shadow-[0_3px_12px_rgba(0,255,102,0.35)]',
          },
        ]
      : []),
  ];

  return (
    <footer className="space-y-3 border-t border-white/10 pt-5 text-center">
      {!compact ? (
        <p className="text-xs font-bold text-neutral-200">
          Connect &amp; Get Support on Official PK All Channels
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <a
              key={item.name}
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
              title={item.name}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-transform duration-150 hover:-translate-y-0.5 hover:scale-105 ${item.color}`}
            >
              <Icon size={18} />
              <span>{item.name}</span>
            </a>
          );
        })}
      </div>
      {!compact ? (
        <p className="text-[11px] font-medium text-neutral-400">
          © 2026 PK All — All rights reserved.
        </p>
      ) : null}
    </footer>
  );
}
