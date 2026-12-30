import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ClockCounterClockwise,
  CloudArrowUp,
  Copy,
  LinkSimple,
  MagnifyingGlass,
  Play,
  Trash,
} from '@phosphor-icons/react';
import { WatermarkPlayer } from './WatermarkPlayer.tsx';
import { HERO_TRAILER_IMG } from '../data/seedData.ts';

export interface LinkFinderResult {
  originalUrl: string;
  normalizedUrl: string;
  playableUrl: string;
  embedUrl: string | null;
  directStreamUrl: string | null;
  streamType: 'direct' | 'embed' | 'hls';
  providerLabel: string;
  wallpaperUrl: string | null;
  title: string | null;
  description: string | null;
  year: string | null;
  duration?: string | null;
  artistName?: string | null;
  mediaKindHint?: 'music_video' | 'music_audio' | 'reel' | 'trailer' | 'agasobanuye' | 'gaming' | 'sports_player';
  resolvedFromPage: boolean;
  foundPlayerInPage: boolean;
  frameBlocked?: boolean;
  isWebPageFallback?: boolean;
  candidates?: Array<{
    label: string;
    url: string;
    streamType: 'direct' | 'embed' | 'hls';
  }>;
  message?: string;
}

interface SavedLinkHistoryItem {
  id: string;
  sourceUrl: string;
  directLink: string;
  streamType: 'direct' | 'embed' | 'hls';
  providerLabel: string;
  title: string;
  description?: string | null;
  year?: string | null;
  duration?: string | null;
  artistName?: string | null;
  wallpaperUrl: string | null;
  createdAt: number;
}

interface QpkLinkFinderTabProps {
  onUseInUpload: (payload: {
    url: string;
    embedUrl?: string;
    directStreamUrl?: string;
    streamType: 'direct' | 'embed' | 'hls';
    title?: string | null;
    description?: string | null;
    year?: string | null;
    duration?: string | null;
    artistName?: string | null;
    wallpaperUrl?: string | null;
  }) => void;
}

const HISTORY_STORAGE_KEY = 'pkall-qpk-direct-links';

function loadHistory(): SavedLinkHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SavedLinkHistoryItem[]).slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveHistory(items: SavedLinkHistoryItem[]) {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, 20)));
  } catch {
    // Ignore storage quota errors
  }
}

function streamBadgeLabel(streamType: 'direct' | 'embed' | 'hls'): string {
  if (streamType === 'hls') return 'REAL HLS .M3U8';
  if (streamType === 'direct') return 'REAL DIRECT VIDEO';
  return 'EMBED FALLBACK';
}

export function QpkLinkFinderTab({ onUseInUpload }: QpkLinkFinderTabProps) {
  const [inputUrl, setInputUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<LinkFinderResult | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [showExtras, setShowExtras] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [history, setHistory] = useState<SavedLinkHistoryItem[]>(() => loadHistory());
  const autoScanRef = useRef('');

  useEffect(() => {
    const trimmed = inputUrl.trim();
    if (!trimmed) return;
    if (autoScanRef.current === trimmed) return;
    const looksLikeLink =
      /^https?:\/\//i.test(trimmed) ||
      /<iframe\b[^>]*src=/i.test(trimmed) ||
      (/^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S+/i.test(trimmed) && !/\s/.test(trimmed));
    if (!looksLikeLink) return;
    const timer = window.setTimeout(() => {
      autoScanRef.current = trimmed;
      void runExtract(trimmed, false);
    }, 450);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputUrl]);

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } catch {
        // Ignore fallback failure
      }
      document.body.removeChild(textarea);
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? '' : prev));
    }, 1800);
  };

  const runExtract = async (raw: string, deep = false) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setError('Paste a video URL or <iframe> embed code from any source.');
      return;
    }
    setLoading(true);
    setError('');
    if (!deep) {
      setResult(null);
      setPreviewOpen(false);
      setShowExtras(false);
    }
    try {
      const res = await fetch('/api/media/resolve-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, deep }),
      });
      const data = (await res.json()) as LinkFinderResult & { error?: string };
      if (!res.ok) {
        setError(data.error || 'Unable to extract a real video link from that URL.');
        return;
      }
      setResult(data);
      const isFallbackPage = Boolean(
        data.isWebPageFallback || (!data.directStreamUrl && !data.embedUrl)
      );
      const bestLink = data.directStreamUrl || data.embedUrl || '';
      if (bestLink && !isFallbackPage) {
        const entry: SavedLinkHistoryItem = {
          id: `link-${Date.now()}`,
          sourceUrl: trimmed,
          directLink: bestLink,
          streamType: data.streamType,
          providerLabel: data.providerLabel || 'Web Source',
          title: data.title || data.providerLabel || bestLink,
          description: data.description || null,
          year: data.year || null,
          duration: data.duration || null,
          artistName: data.artistName || null,
          wallpaperUrl: data.wallpaperUrl || null,
          createdAt: Date.now(),
        };
        setHistory((prev) => {
          const deduped = [entry, ...prev.filter((item) => item.directLink !== bestLink)].slice(0, 20);
          saveHistory(deduped);
          return deduped;
        });
      }
    } catch {
      setError('Network error while scanning that URL. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    await runExtract(inputUrl, false);
  };

  const isWebPageOnly = Boolean(
    result && (result.isWebPageFallback || (!result.directStreamUrl && !result.embedUrl))
  );
  const primaryDirectLink = result
    ? result.directStreamUrl || (!isWebPageOnly ? result.embedUrl || '' : '')
    : '';

  const handleClearHistory = () => {
    setHistory([]);
    saveHistory([]);
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-[#00FF66]/25 bg-[#0B110D] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-white sm:text-lg">
              <LinkSimple size={20} weight="bold" className="text-[#00FF66]" />
              <span>Universal Direct Link Extractor</span>
            </h2>
            <p className="text-xs text-neutral-400">
              Paste a video URL or &lt;iframe&gt; embed code from any source to get the clean direct link ready to copy or send straight to the Upload tab.
            </p>
          </div>
          <span className="rounded-lg border border-[#00FF66]/35 bg-[#00FF66]/10 px-2.5 py-1 text-[10px] font-bold text-[#00FF66]">
            Never swaps to YouTube
          </span>
        </div>

        <form onSubmit={(e) => void handleExtract(e)} className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={inputUrl}
              onChange={(e) => {
                setInputUrl(e.target.value);
                setError('');
              }}
              placeholder="Paste ANY video page URL, player link, .mp4/.m3u8, or <iframe> code..."
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#050806] px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#00FF66]"
            />
            <button
              type="submit"
              disabled={loading || !inputUrl.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#00FF66] px-4 py-2.5 text-xs font-extrabold text-[#050806] hover:bg-[#00E676] disabled:opacity-50"
            >
              <MagnifyingGlass size={14} weight="bold" />
              {loading ? 'Extracting...' : 'Get Direct Link'}
            </button>
          </div>
          <p className="text-[11px] text-neutral-400">
            Supports MP4, WebM, HLS (.m3u8), Vimeo, Dailymotion, Google Drive, Dropbox, TikTok, Instagram, Facebook, Streamable, Wistia, Twitch, YouTube, and external movie/player sites.
          </p>
        </form>

        {error ? (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        ) : null}

        {result && isWebPageOnly ? (
          <div className="space-y-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-[#050806]">
                NO DIRECT VIDEO EXPOSED
              </span>
              <span className="text-xs font-semibold text-white">{result.providerLabel}</span>
            </div>
            <p className="text-xs leading-relaxed text-amber-100">
              {result.message ||
                'This site hides its video behind dynamic JavaScript instead of exposing a direct .mp4 or .m3u8 stream.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void runExtract(result.normalizedUrl || inputUrl, true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-3.5 py-2 text-xs font-extrabold text-[#050806] hover:bg-[#00E676] disabled:opacity-50"
              >
                <MagnifyingGlass size={14} weight="bold" />
                {loading ? 'Deep-Scanning...' : 'Deep-Scan Again'}
              </button>
            </div>
          </div>
        ) : null}

        {result && !isWebPageOnly && primaryDirectLink ? (
          <div className={`space-y-4 rounded-2xl border p-4 ${result.directStreamUrl ? 'border-[#00FF66]/45 bg-[#050806]' : 'border-amber-400/40 bg-[#050806]'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold text-[#050806] ${result.directStreamUrl ? 'bg-[#00FF66]' : 'bg-amber-400'}`}>
                  {streamBadgeLabel(result.streamType)}
                </span>
                <span className="text-xs font-semibold text-white">{result.providerLabel}</span>
              </div>
              {result.message ? (
                <p className={`text-[11px] ${result.directStreamUrl ? 'text-[#00FF66]' : 'text-amber-300'}`}>
                  {result.message}
                </p>
              ) : null}
            </div>

            {result.title || result.year || result.description || result.artistName || result.duration ? (
              <div className="space-y-1 rounded-xl border border-white/10 bg-[#0B110D] p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  {result.title ? (
                    <span className="font-bold text-white">{result.title}</span>
                  ) : null}
                  {result.year ? (
                    <span className="rounded bg-[#00FF66]/15 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[#00FF66]">
                      {result.year}
                    </span>
                  ) : null}
                  {result.duration ? (
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-neutral-200">
                      {result.duration}
                    </span>
                  ) : null}
                  {result.artistName ? (
                    <span className="text-[11px] font-semibold text-neutral-300">
                      {result.artistName}
                    </span>
                  ) : null}
                </div>
                {result.description ? (
                  <p className="line-clamp-3 text-[11px] leading-relaxed text-neutral-400">
                    {result.description}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-neutral-300">
                {result.directStreamUrl
                  ? 'Real Direct Video Link (plays video directly inside PK All)'
                  : 'In-App Player Link (tap Deep-Scan to keep searching inside for a raw video stream)'}
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  readOnly
                  value={primaryDirectLink}
                  onFocus={(e) => e.currentTarget.select()}
                  className="min-w-0 flex-1 rounded-xl border border-[#00FF66]/40 bg-[#0B110D] px-3 py-2 font-mono-tabular text-xs text-[#00FF66] outline-none"
                />
                <button
                  type="button"
                  onClick={() => void copyText(primaryDirectLink, 'primary')}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/10 px-3.5 py-2 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
                >
                  {copiedKey === 'primary' ? (
                    <>
                      <Check size={14} weight="bold" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy size={14} weight="bold" />
                      Copy Link
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onUseInUpload({
                    url: result.directStreamUrl || primaryDirectLink,
                    embedUrl: result.directStreamUrl ? undefined : result.embedUrl || undefined,
                    directStreamUrl: result.directStreamUrl || undefined,
                    streamType: result.directStreamUrl ? result.streamType : 'embed',
                    title: result.title,
                    description: result.description,
                    year: result.year,
                    duration: result.duration,
                    artistName: result.artistName,
                    wallpaperUrl: result.wallpaperUrl,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-extrabold text-[#050806] hover:bg-[#00E676]"
              >
                <CloudArrowUp size={14} weight="bold" />
                Use in Upload Form
              </button>
              {!result.directStreamUrl ? (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void runExtract(result.embedUrl || inputUrl, true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/10 px-3.5 py-2 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/20 disabled:opacity-50"
                >
                  <MagnifyingGlass size={13} weight="bold" />
                  {loading ? 'Scanning...' : 'Deep-Scan for Real Video'}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setPreviewOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-[#0B110D] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#00FF66]/50 hover:text-[#00FF66]"
              >
                <Play size={13} weight="fill" />
                {previewOpen ? 'Hide Preview' : 'Test Player'}
              </button>
            </div>

            {previewOpen ? (
              <WatermarkPlayer
                key={`finder-preview-${primaryDirectLink}`}
                mediaId={`finder-${primaryDirectLink.slice(0, 48)}`}
                title={result.title || result.providerLabel || 'Direct Link Preview'}
                subtitle={`Live test · ${streamBadgeLabel(result.streamType)}`}
                thumbnailUrl={result.wallpaperUrl || HERO_TRAILER_IMG}
                mediaUrl={result.directStreamUrl || primaryDirectLink}
                embedUrlOverride={result.directStreamUrl ? undefined : result.embedUrl || undefined}
                streamTypeOverride={result.streamType}
                qualityBadge="TEST"
                isPremium={false}
                alwaysWatermark
                autoPlay={false}
                compact
                onRequestPremium={() => {}}
              />
            ) : null}

            {result.candidates && result.candidates.length > 0 ? (
              <div className="space-y-2 border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={() => setShowExtras((prev) => !prev)}
                  className="text-[11px] font-semibold text-[#00FF66] hover:underline"
                >
                  {showExtras
                    ? 'Hide alternate links'
                    : `Show ${result.candidates.length} alternate link${result.candidates.length === 1 ? '' : 's'}`}
                </button>
                {showExtras ? (
                <div className="space-y-2">
                  {result.candidates.map((cand, idx) => (
                    <div
                      key={`${cand.url}-${idx}`}
                      className="flex flex-col gap-2 rounded-xl border border-white/10 bg-[#0B110D] p-2.5 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold text-[#00FF66]">
                            {streamBadgeLabel(cand.streamType)}
                          </span>
                          <span className="text-[11px] font-semibold text-white">{cand.label}</span>
                        </div>
                        <p className="truncate font-mono-tabular text-[11px] text-neutral-400">
                          {cand.url}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void copyText(cand.url, `cand-${idx}`)}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 text-[11px] font-semibold text-neutral-200 hover:border-[#00FF66]/50 hover:text-[#00FF66]"
                        >
                          {copiedKey === `cand-${idx}` ? <Check size={12} weight="bold" /> : <Copy size={12} weight="bold" />}
                          {copiedKey === `cand-${idx}` ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUseInUpload({
                              url: cand.url,
                              embedUrl: cand.streamType === 'embed' ? cand.url : undefined,
                              directStreamUrl: cand.streamType === 'embed' ? undefined : cand.url,
                              streamType: cand.streamType,
                              title: result.title,
                              description: result.description,
                              year: result.year,
                              duration: result.duration,
                              artistName: result.artistName,
                              wallpaperUrl: result.wallpaperUrl,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-[#00FF66]/15 px-2.5 py-1.5 text-[11px] font-bold text-[#00FF66] hover:bg-[#00FF66]/25"
                        >
                          <CloudArrowUp size={12} weight="bold" />
                          Use
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {history.length > 0 ? (
        <div className="rounded-3xl border border-white/10 bg-[#0B110D] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 font-display text-sm font-bold text-white">
              <ClockCounterClockwise size={16} weight="bold" className="text-[#00FF66]" />
              <span>Recent Direct Links ({history.length})</span>
            </h3>
            <button
              type="button"
              onClick={handleClearHistory}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-neutral-300 hover:border-rose-400/50 hover:text-rose-300"
            >
              <Trash size={12} weight="bold" />
              Clear
            </button>
          </div>
          <div className="space-y-2">
            {history.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-2 rounded-xl border border-white/10 bg-[#050806] p-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-[#00FF66]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#00FF66]">
                      {streamBadgeLabel(item.streamType)}
                    </span>
                    <span className="truncate text-xs font-semibold text-white">{item.title}</span>
                  </div>
                  <p className="truncate font-mono-tabular text-[11px] text-neutral-400">
                    {item.directLink}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void copyText(item.directLink, item.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 text-[11px] font-semibold text-neutral-200 hover:border-[#00FF66]/50 hover:text-[#00FF66]"
                  >
                    {copiedKey === item.id ? <Check size={12} weight="bold" /> : <Copy size={12} weight="bold" />}
                    {copiedKey === item.id ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUseInUpload({
                        url: item.directLink,
                        embedUrl: item.streamType === 'embed' ? item.directLink : undefined,
                        directStreamUrl: item.streamType === 'embed' ? undefined : item.directLink,
                        streamType: item.streamType,
                        title: item.title,
                        description: item.description,
                        year: item.year,
                        duration: item.duration,
                        artistName: item.artistName,
                        wallpaperUrl: item.wallpaperUrl,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-[#00FF66] px-2.5 py-1.5 text-[11px] font-extrabold text-[#050806] hover:bg-[#00E676]"
                  >
                    Use in Upload
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
