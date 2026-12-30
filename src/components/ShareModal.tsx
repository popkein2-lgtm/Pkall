import { useEffect, useState } from 'react';
import { Check, Copy, EnvelopeSimple, X } from '@phosphor-icons/react';
import {
  FacebookLogo,
  InstagramLogo,
  TelegramLogo,
  ThreadsLogo,
  TikTokLogo,
  WhatsAppChannelLogo,
  WhatsAppLogo,
  XLogo,
  YouTubeLogo,
} from './SocialIcons2026.tsx';

interface ShareModalProps {
  open: boolean;
  title: string;
  shareUrl: string;
  whatsappChannelUrl: string;
  onClose: () => void;
}

export function ShareModal({
  open,
  title,
  shareUrl,
  whatsappChannelUrl,
  onClose,
}: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [resolvedShareUrl, setResolvedShareUrl] = useState(shareUrl);

  useEffect(() => {
    setResolvedShareUrl(shareUrl);
    if (!open || !shareUrl) return;
    if (shareUrl.includes('/pkall/')) return;
    let active = true;
    const controller = new AbortController();
    void fetch('/api/links/shorten', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUrl: shareUrl, title }),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { shortUrl?: string } | null) => {
        if (active && data?.shortUrl) {
          setResolvedShareUrl(data.shortUrl);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, shareUrl, title]);

  if (!open) return null;

  const activeShareUrl = resolvedShareUrl || shareUrl;
  const encodedText = encodeURIComponent(`Watch "${title}" on PK All: ${activeShareUrl}`);

  const apps = [
    {
      name: 'WhatsApp',
      icon: WhatsAppLogo,
      color: 'bg-[#25D366] text-[#050806] border-[#6BFF9E]/75 shadow-[0_4px_14px_rgba(37,211,102,0.4)]',
      href: `https://wa.me/?text=${encodedText}`,
    },
    {
      name: 'WA Channel',
      icon: WhatsAppChannelLogo,
      color: 'bg-[#128C7E] text-white border-[#25D366]/80 shadow-[0_4px_14px_rgba(18,140,126,0.4)]',
      href: whatsappChannelUrl,
    },
    {
      name: 'Instagram',
      icon: InstagramLogo,
      color: 'bg-gradient-to-tr from-[#FEDA75] via-[#DD2A7B] to-[#515BD4] text-white border-white/55 shadow-[0_4px_14px_rgba(221,42,123,0.45)]',
      href: 'https://www.instagram.com/',
    },
    {
      name: 'Facebook',
      icon: FacebookLogo,
      color: 'bg-[#1877F2] text-white border-[#6CB2FF]/75 shadow-[0_4px_14px_rgba(24,119,242,0.45)]',
      href: 'https://www.facebook.com/profile.php?id=61597677483722',
    },
    {
      name: 'Telegram',
      icon: TelegramLogo,
      color: 'bg-[#26A5E4] text-white border-[#7FD4FF]/75 shadow-[0_4px_14px_rgba(38,165,228,0.45)]',
      href: `https://t.me/share/url?url=${encodeURIComponent(activeShareUrl)}&text=${encodeURIComponent(title)}`,
    },
    {
      name: 'TikTok',
      icon: TikTokLogo,
      color: 'bg-neutral-950 text-white border-[#00F2EA]/85 shadow-[0_4px_14px_rgba(255,0,80,0.35)]',
      href: 'https://www.tiktok.com/',
    },
    {
      name: 'X',
      icon: XLogo,
      color: 'bg-white text-black border-white shadow-[0_4px_14px_rgba(255,255,255,0.28)]',
      href: `https://x.com/intent/tweet?text=${encodedText}`,
    },
    {
      name: 'Threads',
      icon: ThreadsLogo,
      color: 'bg-neutral-900 text-white border-white/80 shadow-[0_4px_14px_rgba(255,255,255,0.2)]',
      href: 'https://www.threads.net/',
    },
    {
      name: 'YouTube',
      icon: YouTubeLogo,
      color: 'bg-[#FF0000] text-white border-[#FF7A7A]/75 shadow-[0_4px_14px_rgba(255,0,0,0.45)]',
      href: 'https://www.youtube.com/',
    },
    {
      name: 'Email',
      icon: EnvelopeSimple,
      color: 'bg-[#00FF66] text-[#050806] border-white/50 shadow-[0_4px_14px_rgba(0,255,102,0.35)]',
      href: `mailto:?subject=${encodeURIComponent(title)}&body=${encodedText}`,
    },
  ];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeShareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
      <div className="w-full max-w-md rounded-2xl border border-[#00FF66]/25 bg-[#0B110D] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h3 className="font-display text-base font-semibold text-white">Share to Apps</h3>
            <p className="mt-0.5 truncate text-xs text-neutral-400 max-w-[260px]">{title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-neutral-400 hover:bg-white/10 hover:text-white"
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-5 gap-3">
          {apps.map((app) => {
            const Icon = app.icon;
            return (
              <a
                key={app.name}
                href={app.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="flex flex-col items-center gap-1.5 rounded-xl p-1.5 text-center transition-transform duration-150 hover:scale-105"
              >
                <span
                  className={`flex h-12 w-12 items-center justify-center rounded-2xl border ${app.color}`}
                >
                  <Icon size={23} />
                </span>
                <span className="text-[11px] font-bold text-white">{app.name}</span>
              </a>
            );
          })}
        </div>

        <div className="mt-5 flex items-center gap-2 rounded-xl border border-white/10 bg-[#050806] p-2">
          <input
            type="text"
            readOnly
            value={activeShareUrl}
            aria-label="Share URL"
            className="min-w-0 flex-1 bg-transparent px-2 text-xs text-neutral-300 outline-none"
          />
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 rounded-lg bg-[#00FF66] px-3 py-2 text-xs font-semibold text-[#050806] hover:bg-[#00E676]"
          >
            {copied ? <Check size={14} weight="bold" /> : <Copy size={14} weight="duotone" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <a
          href={whatsappChannelUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-[#25D366]/35 bg-[#25D366]/10 py-2.5 text-xs font-semibold text-[#25D366] hover:bg-[#25D366]/20"
        >
          <WhatsAppLogo className="h-4 w-4" />
          Join PK All Official WhatsApp Channel
        </a>
      </div>
    </div>
  );
}
