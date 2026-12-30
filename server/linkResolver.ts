import { execFile } from 'node:child_process';
import {
  detectVideoLink,
  extractUrlFromEmbedSnippet,
  getDailymotionId,
  getGoogleDriveFileId,
  getGoogleDriveResourceKey,
  getStreamableId,
  isDirectVideoFilenameUrl,
  isLikelyEmbedPlayerUrl,
  senseMediaSource,
} from '../src/utils/videoLinks.ts';

export interface ResolvedLinkCandidate {
  label: string;
  url: string;
  streamType: 'direct' | 'embed' | 'hls';
}

export interface ResolvedLinkResult {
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
  refererHint?: string | null;
  candidates?: ResolvedLinkCandidate[];
  message: string;
}

const DIRECT_VIDEO_EXT_RE = /\.(mp4|webm|ogg|ogv|mov|m4v|mkv|avi|flv|wmv|3gp|ts|mpd|mp3|wav|aac|m4a|flac)(?:[?#].*)?$/i;
const HLS_EXT_RE = /\.m3u8(?:[?#].*)?$/i;
const IGNORE_URL_RE =
  /(doubleclick|googlesyndication|googletagmanager|google-analytics|facebook\.com\/plugins\/like|twitter\.com\/widgets|disqus|recaptcha|hcaptcha|cloudflare|challenges\.|ads\.|adserver|popads|adsterra|exoclick|juicyads|banner|comment|gravatar|favicon|\.(css|js|png|jpg|jpeg|webp|gif|svg|woff2?)(\?|$))/i;

export function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (/^(fc|fd|fe80|::ffff:127|::ffff:10|::ffff:192\.168|::ffff:169\.254)/i.test(host)) {
    return true;
  }
  return false;
}

export function isYouTubeUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host === 'youtu.be' ||
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtube-nocookie.com' ||
      host.endsWith('.youtube-nocookie.com')
    );
  } catch {
    return false;
  }
}

export function isFrameBlockedHeaders(headers: Headers): boolean {
  const xfo = (headers.get('x-frame-options') || '').trim().toLowerCase();
  if (xfo && (xfo.includes('deny') || xfo.includes('sameorigin') || xfo.includes('allow-from'))) {
    return true;
  }
  const csp = headers.get('content-security-policy') || '';
  const faMatch = csp.match(/frame-ancestors\s+([^;]+)/i);
  if (faMatch?.[1]) {
    const rule = faMatch[1].trim().toLowerCase();
    if (!rule.includes('*') && !/^https:\s*$/.test(rule)) {
      return true;
    }
  }
  return false;
}

function safeAbsUrl(raw: string | undefined | null, base: string): string | null {
  if (!raw) return null;
  let cleaned = raw
    .trim()
    .replace(/&amp;/gi, '&')
    .replace(/\\u002f/gi, '/')
    .replace(/\\\//g, '/');
  if (
    !cleaned ||
    cleaned.startsWith('data:') ||
    cleaned.startsWith('javascript:') ||
    cleaned.startsWith('about:') ||
    cleaned.startsWith('blob:')
  ) {
    return null;
  }
  if (cleaned.startsWith('//')) {
    cleaned = `https:${cleaned}`;
  }
  try {
    const abs = new URL(cleaned, base);
    if (abs.protocol !== 'https:' && abs.protocol !== 'http:') return null;
    if (isPrivateOrBlockedHost(abs.hostname)) return null;
    return abs.toString();
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number.parseInt(n, 10);
      return Number.isFinite(code) && code > 0 && code < 65536 ? String.fromCharCode(code) : '';
    })
    .trim();
}

function extractMetaContent(html: string, names: string[]): string | null {
  for (const name of names) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re1 = new RegExp(
      `<meta[^>]+(?:property|name|itemprop)\\s*=\\s*["']${esc}["'][^>]+content\\s*=\\s*["']([^"']+)["']`,
      'i'
    );
    const re2 = new RegExp(
      `<meta[^>]+content\\s*=\\s*["']([^"']+)["'][^>]+(?:property|name|itemprop)\\s*=\\s*["']${esc}["']`,
      'i'
    );
    const match = html.match(re1) || html.match(re2);
    if (match?.[1]) {
      return decodeHtmlEntities(match[1]);
    }
  }
  return null;
}

function cleanMediaTitle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let cleaned = decodeHtmlEntities(raw.replace(/\s+/g, ' ')).trim();
  if (!cleaned) return null;
  cleaned = cleaned
    .replace(/\s*[-|–—]\s*(?:YouTube|TikTok|Vimeo|Dailymotion|Facebook|Instagram|SoundCloud|Spotify|Google Drive|Watch(?:\s+Online)?(?:\s+Free)?|Stream(?:\s+Online)?|Internet Archive|Archive\.org|Streamable|Twitch)\s*$/i, '')
    .replace(/\s+on\s+(?:Vimeo|TikTok|Instagram|Facebook|SoundCloud|Spotify|YouTube|Dailymotion)\s*$/i, '')
    .replace(/^\(\d+\)\s+/, '')
    .trim();
  if (!cleaned || /^(?:home|index|video|watch|player|untitled|error|403|404|just a moment\.{0,3}|access denied|sign in|log in)$/i.test(cleaned)) {
    return null;
  }
  return cleaned.slice(0, 140);
}

function extractTitle(html: string): string | null {
  const og = extractMetaContent(html, ['og:title', 'twitter:title']);
  const cleanedOg = cleanMediaTitle(og);
  if (cleanedOg) return cleanedOg;
  const t = html.match(/<title[^>]*>([\s\S]{1,220}?)<\/title>/i);
  if (t?.[1]) return cleanMediaTitle(t[1]);
  return null;
}

function extractYearHint(text: string): string | null {
  const match = text.match(/\b(202[0-9]|201[0-9]|200[0-9]|19[89][0-9])\b/);
  return match ? match[1] : null;
}

function formatMetaDuration(totalSeconds: number): string | null {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0 || totalSeconds > 86_400 * 2) return null;
  const safe = Math.floor(totalSeconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function extractFilenameMeta(urlStr: string): {
  title: string | null;
  year: string | null;
  mediaKindHint?: ResolvedLinkResult['mediaKindHint'];
} {
  try {
    const u = new URL(urlStr);
    const segments = u.pathname.split('/').filter(Boolean);
    const lastSeg = segments[segments.length - 1] || '';
    const decoded = decodeURIComponent(lastSeg);
    const isAudio = /\.(mp3|wav|aac|m4a|flac|ogg)$/i.test(decoded);
    const stripped = decoded
      .replace(/\.(mp4|webm|ogg|ogv|mov|m4v|mkv|avi|flv|wmv|3gp|ts|mpd|mp3|wav|aac|m4a|flac|m3u8)$/i, '')
      .replace(/[._+]+/g, ' ')
      .replace(/[-]+/g, ' ')
      .replace(/\b(1080p|720p|480p|360p|2160p|4k|8k|hdr|bluray|brrip|webrip|web dl|hdrip|x264|x265|hevc|aac|mp3|official\s+audio|master|playlist|index)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const year = extractYearHint(decoded) || extractYearHint(stripped);
    const generic = /^(video|movie|stream|media|watch|embed|master|playlist|index|output|download|file|\d+)$/i.test(stripped);
    return {
      title: !generic && stripped.length >= 2 ? stripped.slice(0, 120) : null,
      year,
      mediaKindHint: isAudio ? 'music_audio' : undefined,
    };
  } catch {
    return { title: null, year: null };
  }
}

interface ExtractedRichMeta {
  title: string | null;
  description: string | null;
  year: string | null;
  wallpaperUrl: string | null;
  duration: string | null;
  artistName: string | null;
  mediaKindHint?: ResolvedLinkResult['mediaKindHint'];
}

function extractRichMetaFromHtml(html: string, baseUrl: string): ExtractedRichMeta {
  const result: ExtractedRichMeta = {
    title: extractTitle(html),
    description:
      decodeHtmlEntities(
        (extractMetaContent(html, ['og:description', 'twitter:description', 'description']) || '').replace(/\s+/g, ' ')
      ).slice(0, 500) || null,
    year: null,
    wallpaperUrl: null,
    duration: null,
    artistName: null,
  };

  const rawPoster =
    extractMetaContent(html, ['og:image:secure_url', 'og:image', 'twitter:image']) ||
    html.match(/<video[^>]+poster\s*=\s*["']([^"']+)["']/i)?.[1] ||
    null;
  result.wallpaperUrl = safeAbsUrl(rawPoster, baseUrl);

  const metaDate = extractMetaContent(html, [
    'video:release_date',
    'article:published_time',
    'og:article:published_time',
    'datePublished',
    'uploadDate',
    'releaseDate',
    'music:release_date',
  ]);
  if (metaDate) {
    result.year = extractYearHint(metaDate);
  }

  const metaArtist = extractMetaContent(html, [
    'music:musician',
    'music:musician_description',
    'author',
    'og:site_name',
  ]);
  if (metaArtist && !/^(youtube|tiktok|vimeo|instagram|facebook|dailymotion|spotify|soundcloud|web)$/i.test(metaArtist.trim())) {
    result.artistName = metaArtist.trim().slice(0, 80);
  }

  const isoMatch = html.match(
    /["']?duration["']?\s*[:=]\s*["']PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?["']/i
  );
  if (isoMatch && (isoMatch[1] || isoMatch[2] || isoMatch[3])) {
    const h = Number.parseInt(isoMatch[1] || '0', 10);
    const m = Number.parseInt(isoMatch[2] || '0', 10);
    const s = Number.parseInt(isoMatch[3] || '0', 10);
    result.duration = formatMetaDuration(h * 3600 + m * 60 + s);
  }
  if (!result.duration) {
    const metaDur = extractMetaContent(html, ['video:duration', 'og:video:duration']);
    if (metaDur && /^\d+$/.test(metaDur.trim())) {
      result.duration = formatMetaDuration(Number.parseInt(metaDur.trim(), 10));
    }
  }
  if (!result.duration) {
    const numMatch = html.match(/["'](?:lengthSeconds|duration)["']\s*:\s*["']?(\d{2,6})(?:\.\d+)?["']?\s*[,}]/i);
    if (numMatch) {
      result.duration = formatMetaDuration(Number.parseInt(numMatch[1], 10));
    }
  }

  // Parse JSON-LD for structured title/description/year/artist/mediaKind
  const ldRe = /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let lm: RegExpExecArray | null;
  let ldCount = 0;
  const walkLd = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walkLd(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    const typeStr = typeof obj['@type'] === 'string' ? obj['@type'].toLowerCase() : '';
    if (!result.title && typeof obj.name === 'string') result.title = cleanMediaTitle(obj.name);
    if (!result.title && typeof obj.headline === 'string') result.title = cleanMediaTitle(obj.headline);
    if (!result.description && typeof obj.description === 'string') {
      result.description = decodeHtmlEntities(obj.description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).slice(0, 500) || null;
    }
    if (!result.year) {
      for (const dk of ['uploadDate', 'datePublished', 'releaseDate', 'dateCreated']) {
        if (typeof obj[dk] === 'string') {
          const y = extractYearHint(obj[dk] as string);
          if (y) {
            result.year = y;
            break;
          }
        }
      }
    }
    if (!result.wallpaperUrl && typeof obj.thumbnailUrl === 'string') {
      result.wallpaperUrl = safeAbsUrl(obj.thumbnailUrl, baseUrl);
    } else if (!result.wallpaperUrl && Array.isArray(obj.thumbnailUrl) && typeof obj.thumbnailUrl[0] === 'string') {
      result.wallpaperUrl = safeAbsUrl(obj.thumbnailUrl[0], baseUrl);
    }
    if (!result.artistName) {
      const byArtist = obj.byArtist as Record<string, unknown> | undefined;
      const author = obj.author as Record<string, unknown> | undefined;
      if (byArtist && typeof byArtist.name === 'string') result.artistName = byArtist.name.slice(0, 80);
      else if (author && typeof author.name === 'string') result.artistName = author.name.slice(0, 80);
    }
    if (!result.mediaKindHint) {
      if (typeStr.includes('musicrecording') || typeStr.includes('audioobject')) result.mediaKindHint = 'music_audio';
      else if (typeStr.includes('musicvideo')) result.mediaKindHint = 'music_video';
    }
  };
  while ((lm = ldRe.exec(html)) !== null && ldCount < 10) {
    ldCount += 1;
    try {
      walkLd(JSON.parse(lm[1].trim()));
    } catch {
      // Skip invalid JSON-LD
    }
  }

  // Fallback year from embedded YouTube/social date strings
  if (!result.year) {
    const rawDateMatch = html.match(/"(?:publishDate|uploadDate|releaseDate|datePublished)"\s*:\s*"((?:19|20)\d{2}[^"]*)"/i);
    if (rawDateMatch?.[1]) result.year = extractYearHint(rawDateMatch[1]);
  }
  if (!result.year) {
    result.year = extractYearHint(`${result.title || ''} ${result.description || ''}`);
  }

  const ogType = (extractMetaContent(html, ['og:type']) || '').toLowerCase();
  if (!result.mediaKindHint) {
    if (/youtube\.com\/shorts|instagram\.com\/reel|tiktok\.com|facebook\.com\/reel/i.test(baseUrl)) {
      result.mediaKindHint = 'reel';
    } else if (ogType.includes('music.song') || /soundcloud\.com|open\.spotify\.com/i.test(baseUrl)) {
      result.mediaKindHint = 'music_audio';
    }
  }

  return result;
}

async function fetchOembedMetadata(targetUrl: string): Promise<Partial<ExtractedRichMeta>> {
  let host = '';
  try {
    host = new URL(targetUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return {};
  }
  let endpoint: string | null = null;
  let mediaKindHint: ResolvedLinkResult['mediaKindHint'] | undefined;
  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(targetUrl)}&format=json`;
    if (/\/shorts\//i.test(targetUrl)) mediaKindHint = 'reel';
  } else if (host.includes('vimeo.com')) {
    endpoint = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(targetUrl)}`;
  } else if (host.includes('tiktok.com')) {
    endpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(targetUrl)}`;
    mediaKindHint = 'reel';
  } else if (host.includes('soundcloud.com')) {
    endpoint = `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(targetUrl)}`;
    mediaKindHint = 'music_audio';
  } else if (host === 'open.spotify.com') {
    endpoint = `https://open.spotify.com/oembed?url=${encodeURIComponent(targetUrl)}`;
    mediaKindHint = 'music_audio';
  }
  if (!endpoint) return {};

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(endpoint, {
      signal: controller.signal,
      headers: {
        'User-Agent': CHROME_UA,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return { mediaKindHint };
    const data = (await res.json()) as {
      title?: string;
      description?: string;
      author_name?: string;
      thumbnail_url?: string;
      upload_date?: string;
      duration?: number;
      provider_name?: string;
    };
    return {
      title: cleanMediaTitle(data.title),
      description:
        typeof data.description === 'string'
          ? decodeHtmlEntities(data.description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).slice(0, 500) || null
          : null,
      artistName: typeof data.author_name === 'string' ? data.author_name.trim().slice(0, 80) : null,
      wallpaperUrl: data.thumbnail_url ? safeAbsUrl(data.thumbnail_url, targetUrl) : null,
      year: typeof data.upload_date === 'string' ? extractYearHint(data.upload_date) : null,
      duration: typeof data.duration === 'number' ? formatMetaDuration(data.duration) : null,
      mediaKindHint,
    };
  } catch {
    return { mediaKindHint };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchExternalMetadata(targetUrl: string): Promise<ExtractedRichMeta> {
  const filenameMeta = extractFilenameMeta(targetUrl);
  const oembed = await fetchOembedMetadata(targetUrl);
  let htmlMeta: ExtractedRichMeta = {
    title: null,
    description: null,
    year: null,
    wallpaperUrl: null,
    duration: null,
    artistName: null,
  };

  // If description, year, or title is still missing, inspect page HTML for OG/meta/JSON-LD tags
  if (!oembed.title || !oembed.description || !oembed.year || !oembed.duration) {
    try {
      const page = await fetchPageWithTimeout(targetUrl, 4500);
      if (page?.html) {
        htmlMeta = extractRichMetaFromHtml(page.html, page.finalUrl);
      }
    } catch {
      // Non-blocking metadata enrichment
    }
  }

  const finalTitle = oembed.title || htmlMeta.title || filenameMeta.title || null;
  const finalDesc = oembed.description || htmlMeta.description || null;
  const finalYear =
    oembed.year ||
    htmlMeta.year ||
    filenameMeta.year ||
    extractYearHint(`${finalTitle || ''} ${finalDesc || ''}`);
  return {
    title: finalTitle,
    description: finalDesc,
    year: finalYear,
    wallpaperUrl: oembed.wallpaperUrl || htmlMeta.wallpaperUrl || null,
    duration: oembed.duration || htmlMeta.duration || null,
    artistName: oembed.artistName || htmlMeta.artistName || null,
    mediaKindHint: oembed.mediaKindHint || htmlMeta.mediaKindHint || filenameMeta.mediaKindHint,
  };
}

function scoreIframeCandidate(url: string, allowYouTube: boolean): number {
  const lower = url.toLowerCase();
  if (IGNORE_URL_RE.test(lower)) return -100;
  // Strictly NEVER allow YouTube trailer iframes to hijack a pasted non-YouTube website link
  if (!allowYouTube && isYouTubeUrl(url)) return -100;

  let score = 0;
  // Strongest priority for URLs with "player" inside them (user's exact rule)
  if (/(^|[./_-])player([./_=?&-]|$)/i.test(lower)) score += 70;
  if (/\/embed\//i.test(lower)) score += 45;
  if (/\/e\//i.test(lower)) score += 35;
  if (/\.m3u8/i.test(lower)) score += 75;
  if (/\.mp4/i.test(lower)) score += 70;
  if (/stream|video|watch|hls|jwplayer|vidsrc|dood|streamtape|filemoon|mixdrop|voe|hglink|wish|ok\.ru|dailymotion|vimeo|vk\.com/i.test(lower)) {
    score += 25;
  }
  return score;
}

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const SAFARI_MAC_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15';
const RETRYABLE_FORBIDDEN_STATUSES = new Set([401, 403, 406, 412, 416, 429]);

export interface ForbiddenBypassOptions {
  method?: 'GET' | 'HEAD';
  referer?: string;
  range?: string;
  accept?: string;
  mode?: 'video' | 'image' | 'document';
  timeoutMs?: number;
  maxRedirects?: number;
  cookie?: string;
}

export interface ForbiddenBypassResult {
  response: Response;
  finalUrl: string;
  workingHeaders: Record<string, string>;
  status: number;
}

function validateSafeRedirectTarget(rawTarget: string, baseUrl: string): URL | null {
  try {
    const resolved = new URL(rawTarget, baseUrl);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return null;
    if (isPrivateOrBlockedHost(resolved.hostname)) return null;
    return resolved;
  } catch {
    return null;
  }
}

function extractGoogleDriveConfirmUrl(html: string, currentUrl: string): string | null {
  // Handle modern drive.usercontent.google.com download confirmation forms
  const formMatch = html.match(/<form[^>]+id=["']download-form["'][^>]+action=["']([^"']+)["'][^>]*>([\s\S]*?)<\/form>/i);
  if (formMatch?.[1]) {
    const actionUrl = validateSafeRedirectTarget(decodeHtmlEntities(formMatch[1]), currentUrl);
    if (actionUrl) {
      const inputs = formMatch[2] || '';
      const inputRe = /<input[^>]+name=["']([^"']+)["'][^>]+value=["']([^"']*)["']/gi;
      let im: RegExpExecArray | null;
      while ((im = inputRe.exec(inputs)) !== null) {
        actionUrl.searchParams.set(decodeHtmlEntities(im[1]), decodeHtmlEntities(im[2]));
      }
      return actionUrl.toString();
    }
  }
  const confirmMatch = html.match(/href=["']([^"']*confirm=[^"']+)["']/i);
  if (confirmMatch?.[1]) {
    const abs = validateSafeRedirectTarget(decodeHtmlEntities(confirmMatch[1]), currentUrl);
    if (abs) return abs.toString();
  }
  const uuidMatch = html.match(/name=["']uuid["'][^>]+value=["']([^"']+)["']/i);
  const idMatch = html.match(/name=["']id["'][^>]+value=["']([^"']+)["']/i);
  if (uuidMatch?.[1] && idMatch?.[1]) {
    const u = new URL('https://drive.usercontent.google.com/download');
    u.searchParams.set('id', idMatch[1]);
    u.searchParams.set('export', 'download');
    u.searchParams.set('confirm', 't');
    u.searchParams.set('uuid', uuidMatch[1]);
    return u.toString();
  }
  return null;
}

function isGoogleDriveHost(urlStr: string): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return host.includes('drive.google.com') || host === 'drive.usercontent.google.com';
  } catch {
    return false;
  }
}

const MULTI_PART_PUBLIC_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk',
  'com.au', 'net.au', 'org.au',
  'co.nz', 'co.za', 'co.in', 'co.jp', 'co.kr', 'co.ke', 'co.rw', 'co.tz', 'co.ug',
  'com.br', 'com.mx', 'com.tr', 'com.ng', 'com.sg', 'com.hk', 'com.cn',
]);

const MAX_ORIGIN_HINT_CACHE = 200;
const ORIGIN_HINT_TTL_MS = 60 * 60 * 1000;
const workingOriginHintCache = new Map<string, { origin: string; expiresAt: number }>();

function getCachedWorkingOrigin(hostname: string): string | null {
  const key = hostname.toLowerCase();
  const hit = workingOriginHintCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    workingOriginHintCache.delete(key);
    return null;
  }
  return hit.origin;
}

function setCachedWorkingOrigin(hostname: string, origin: string): void {
  const key = hostname.toLowerCase();
  if (workingOriginHintCache.size >= MAX_ORIGIN_HINT_CACHE && !workingOriginHintCache.has(key)) {
    const oldest = workingOriginHintCache.keys().next().value;
    if (oldest) workingOriginHintCache.delete(oldest);
  }
  workingOriginHintCache.set(key, { origin, expiresAt: Date.now() + ORIGIN_HINT_TTL_MS });
}

export function deriveParentSiteOrigins(target: URL): string[] {
  const host = target.hostname.toLowerCase();
  // Skip raw IPv4 / IPv6 literals and single-label hosts
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':')) return [];
  const parts = host.split('.').filter(Boolean);
  if (parts.length < 3) return [];

  const lastTwo = parts.slice(-2).join('.');
  const apexPartCount = MULTI_PART_PUBLIC_SUFFIXES.has(lastTwo) ? 3 : 2;
  if (parts.length <= apexPartCount) return [];

  const apexHost = parts.slice(-apexPartCount).join('.');
  const protocol = target.protocol === 'http:' ? 'http:' : 'https:';
  const candidates = [`${protocol}//${apexHost}`, `${protocol}//www.${apexHost}`];
  return candidates.filter((o) => o !== target.origin && validateSafeRedirectTarget(o, o) !== null);
}

function extractAcaoOriginHint(headers: Headers): string | null {
  const raw = (headers.get('access-control-allow-origin') || '').trim();
  if (!raw || raw === '*' || raw.toLowerCase() === 'null') return null;
  const parsed = validateSafeRedirectTarget(raw, raw);
  if (!parsed) return null;
  return parsed.origin;
}

function buildHeaderProfiles(
  target: URL,
  options: ForbiddenBypassOptions
): Array<Record<string, string>> {
  const mode = options.mode || 'video';
  const accept =
    options.accept ||
    (mode === 'image'
      ? 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
      : mode === 'document'
        ? 'text/html,application/xhtml+xml,application/xml;q=0.9,video/*,*/*;q=0.8'
        : '*/*');
  const secDest = mode === 'image' ? 'image' : mode === 'document' ? 'iframe' : 'video';
  const secMode = mode === 'document' ? 'navigate' : 'no-cors';
  const profiles: Array<Record<string, string>> = [];
  const triedReferers = new Set<string>();

  const withCommon = (
    ua: string,
    extra: Record<string, string>,
    includeRange: boolean
  ): Record<string, string> => {
    const h: Record<string, string> = {
      'User-Agent': ua,
      Accept: accept,
      'Accept-Language': 'en-US,en;q=0.9',
      ...extra,
    };
    if (includeRange && options.range) {
      h.Range = options.range;
    }
    if (options.cookie) {
      h.Cookie = options.cookie;
    }
    return h;
  };

  const pushOriginProfile = (rawRef: string) => {
    try {
      const refUrl = new URL(rawRef);
      if (refUrl.protocol !== 'https:' && refUrl.protocol !== 'http:') return;
      if (!validateSafeRedirectTarget(refUrl.toString(), target.toString())) return;
      const refStr = refUrl.toString();
      if (triedReferers.has(refStr)) return;
      triedReferers.add(refStr);
      profiles.push(
        withCommon(
          CHROME_UA,
          {
            Referer: refStr,
            Origin: refUrl.origin,
            'Sec-Fetch-Dest': secDest,
            'Sec-Fetch-Mode': secMode,
            'Sec-Fetch-Site': refUrl.origin === target.origin ? 'same-origin' : 'cross-site',
          },
          true
        )
      );
    } catch {
      // ignore invalid referer
    }
  };

  // Profile A: Cached winning origin for this host (makes Range seeking instant!)
  const cachedOrigin = getCachedWorkingOrigin(target.hostname);
  if (cachedOrigin) {
    pushOriginProfile(`${cachedOrigin}/`);
  }

  // Profile B: Caller-supplied referer (e.g. parent page that embedded the stream)
  if (options.referer) {
    pushOriginProfile(options.referer);
  }

  // Profile C: Same-origin Referer + Origin (bypasses strict same-origin hotlink rules)
  pushOriginProfile(`${target.origin}/`);

  // Profile D: Parent / apex domain origins (fixes subdomain CDNs like media.example.com -> https://example.com/)
  for (const parentOrigin of deriveParentSiteOrigins(target)) {
    pushOriginProfile(`${parentOrigin}/`);
  }

  // Profile E: Clean Chrome without Referer/Origin (bypasses hosts rejecting spoofed Origin/Referer)
  profiles.push(withCommon(CHROME_UA, {}, true));

  // Profile F: Safari macOS UA without Referer/Origin (bypasses UA-based blocks & stricter CDNs)
  profiles.push(withCommon(SAFARI_MAC_UA, {}, true));

  // Profile G: Retry without Range header if a ranged request triggers 403/416
  if (options.range) {
    profiles.push(withCommon(CHROME_UA, {}, false));
  }

  return profiles;
}

async function fetchSingleWithManualRedirects(
  startUrl: string,
  headers: Record<string, string>,
  method: 'GET' | 'HEAD',
  maxRedirects: number,
  timeoutMs: number
): Promise<{ response: Response; finalUrl: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let currentUrl = startUrl;
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const parsed = validateSafeRedirectTarget(currentUrl, startUrl);
      if (!parsed) return null;

      const reqHeaders: Record<string, string> = { ...headers };
      // If we crossed to a different origin, keep Origin aligned or drop same-origin sec-fetch
      if (hop > 0 && reqHeaders['Sec-Fetch-Site'] === 'same-origin') {
        try {
          const refOrigin = reqHeaders.Referer ? new URL(reqHeaders.Referer).origin : '';
          if (refOrigin && refOrigin !== parsed.origin) {
            reqHeaders['Sec-Fetch-Site'] = 'cross-site';
          }
        } catch {
          delete reqHeaders['Sec-Fetch-Site'];
        }
      }

      const res = await fetch(parsed.toString(), {
        method,
        headers: reqHeaders,
        redirect: 'manual',
        signal: controller.signal,
      });

      const isRedirect = res.status >= 300 && res.status < 400;
      const location = res.headers.get('location');
      if (isRedirect && location) {
        try {
          await res.body?.cancel();
        } catch {
          // ignore
        }
        const nextUrl = validateSafeRedirectTarget(location, parsed.toString());
        if (!nextUrl) return null;
        currentUrl = nextUrl.toString();
        continue;
      }
      return { response: res, finalUrl: parsed.toString() };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * SSRF-safe anti-403 HTTP fetcher:
 * - Manually follows up to 5 redirects, blocking private/internal hosts on EVERY hop.
 * - Rotates Referer/Origin/UA/Range header profiles when upstream returns 401/403/406/412/416/429.
 * - Automatically bypasses Google Drive virus-scan confirmation pages for large unlisted videos.
 */
export async function fetchWithForbiddenBypass(
  targetUrl: string,
  options: ForbiddenBypassOptions = {}
): Promise<ForbiddenBypassResult | null> {
  const initialTarget = validateSafeRedirectTarget(targetUrl, targetUrl);
  if (!initialTarget) return null;

  const method = options.method || 'GET';
  const maxRedirects = options.maxRedirects ?? 5;
  const timeoutMs = options.timeoutMs ?? 12_000;
  const profiles = buildHeaderProfiles(initialTarget, options);
  const triedOrigins = new Set<string>();
  for (const p of profiles) {
    if (p.Origin) triedOrigins.add(p.Origin);
  }
  let acaoRetryInserted = false;
  let lastResult: ForbiddenBypassResult | null = null;

  for (let i = 0; i < profiles.length; i += 1) {
    const hdrs = profiles[i];
    const attempt = await fetchSingleWithManualRedirects(
      initialTarget.toString(),
      hdrs,
      method,
      maxRedirects,
      timeoutMs
    );
    if (!attempt) continue;

    let { response, finalUrl } = attempt;
    let workingHeaders = hdrs;

    // Handle Google Drive virus-scan confirmation HTML page when streaming/downloading videos
    if (
      method === 'GET' &&
      options.mode !== 'document' &&
      response.ok &&
      isGoogleDriveHost(finalUrl) &&
      (response.headers.get('content-type') || '').toLowerCase().includes('text/html')
    ) {
      try {
        const html = await response.text();
        const confirmUrl = extractGoogleDriveConfirmUrl(html, finalUrl);
        if (confirmUrl) {
          const confirmed = await fetchSingleWithManualRedirects(
            confirmUrl,
            hdrs,
            method,
            maxRedirects,
            timeoutMs
          );
          if (confirmed) {
            response = confirmed.response;
            finalUrl = confirmed.finalUrl;
          }
        }
      } catch {
        // leave original response if confirm parse fails
      }
    }

    lastResult = {
      response,
      finalUrl,
      workingHeaders,
      status: response.status,
    };

    if (response.ok || response.status === 206) {
      if (workingHeaders.Origin) {
        setCachedWorkingOrigin(initialTarget.hostname, workingHeaders.Origin);
      }
      return lastResult;
    }

    if (!RETRYABLE_FORBIDDEN_STATUSES.has(response.status)) {
      return lastResult;
    }

    // Dynamic ACAO discovery: if a 403/401 response advertises its allowed Origin in
    // Access-Control-Allow-Origin (common on Cloudflare/R2/B2/CDN hotlink rules), try it next!
    if (!acaoRetryInserted && response.status >= 400 && response.status <= 412) {
      const hintedOrigin = extractAcaoOriginHint(response.headers);
      if (hintedOrigin && !triedOrigins.has(hintedOrigin)) {
        acaoRetryInserted = true;
        triedOrigins.add(hintedOrigin);
        const mode = options.mode || 'video';
        const accept =
          options.accept ||
          (mode === 'image'
            ? 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
            : mode === 'document'
              ? 'text/html,application/xhtml+xml,application/xml;q=0.9,video/*,*/*;q=0.8'
              : '*/*');
        const acaoHeaders: Record<string, string> = {
          'User-Agent': CHROME_UA,
          Accept: accept,
          'Accept-Language': 'en-US,en;q=0.9',
          Referer: `${hintedOrigin}/`,
          Origin: hintedOrigin,
          'Sec-Fetch-Dest': mode === 'image' ? 'image' : mode === 'document' ? 'iframe' : 'video',
          'Sec-Fetch-Mode': mode === 'document' ? 'navigate' : 'no-cors',
          'Sec-Fetch-Site': hintedOrigin === initialTarget.origin ? 'same-origin' : 'cross-site',
        };
        if (options.range) acaoHeaders.Range = options.range;
        if (options.cookie) acaoHeaders.Cookie = options.cookie;
        profiles.splice(i + 1, 0, acaoHeaders);
      }
    }

    // Cancel body before retrying next header profile
    if (i < profiles.length - 1) {
      try {
        await response.body?.cancel();
      } catch {
        // ignore
      }
    }
  }

  return lastResult;
}

interface FetchedPage {
  finalUrl: string;
  contentType: string;
  frameBlocked: boolean;
  html: string;
  status: number;
  workingHeaders: Record<string, string>;
}

async function fetchPageWithTimeout(
  url: string,
  timeoutMs = 7500,
  referer?: string
): Promise<FetchedPage | null> {
  const bypassed = await fetchWithForbiddenBypass(url, {
    method: 'GET',
    mode: 'document',
    referer,
    timeoutMs,
    maxRedirects: 5,
  });
  if (!bypassed) return null;

  const { response: res, finalUrl, workingHeaders, status } = bypassed;
  try {
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const contentDisposition = (res.headers.get('content-disposition') || '').toLowerCase();
    const contentLength = Number.parseInt(res.headers.get('content-length') || '0', 10) || 0;
    const frameBlocked = isFrameBlockedHeaders(res.headers);

    const looksLikeMediaDisposition =
      /\.(mp4|webm|ogg|ogv|mov|m4v|mkv|avi|flv|3gp|mp3|wav|aac|m4a|flac|m3u8)\b/i.test(contentDisposition);
    const looksLikeBinaryVideo =
      (contentType.includes('octet-stream') || contentType === '') &&
      (looksLikeMediaDisposition ||
        isDirectVideoFilenameUrl(finalUrl) ||
        contentLength > 250_000);

    if (
      res.ok &&
      (contentType.startsWith('video/') ||
        contentType.startsWith('audio/') ||
        contentType.includes('mpegurl') ||
        contentType.includes('application/x-mpegurl') ||
        contentType.includes('application/vnd.apple.mpegurl') ||
        looksLikeBinaryVideo)
    ) {
      try {
        await res.body?.cancel();
      } catch {
        // ignore
      }
      const effectiveType = HLS_EXT_RE.test(finalUrl) || contentType.includes('mpegurl')
        ? 'application/vnd.apple.mpegurl'
        : contentType.startsWith('audio/')
          ? contentType
          : 'video/mp4';
      return { finalUrl, contentType: effectiveType, frameBlocked: false, html: '', status, workingHeaders };
    }
    if (!contentType.includes('html') && !contentType.includes('text/plain') && !contentType.includes('xml')) {
      try {
        await res.body?.cancel();
      } catch {
        // ignore
      }
      return { finalUrl, contentType, frameBlocked, html: '', status, workingHeaders };
    }
    const reader = res.body?.getReader();
    if (!reader) {
      const html = await res.text();
      return { finalUrl, contentType, frameBlocked, html: html.slice(0, 1_800_000), status, workingHeaders };
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    const maxBytes = 1_800_000;
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
    void reader.cancel().catch(() => {});
    const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return { finalUrl, contentType, frameBlocked, html: buf.toString('utf8'), status, workingHeaders };
  } catch {
    return null;
  }
}

function unpackDeanEdwardsScript(source: string, depth = 0): string[] {
  if (depth > 2) return [];
  const unpacked: string[] = [];
  const re =
    /eval\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[dr]\s*\)\s*\{[\s\S]*?\}\(\s*(['"`])([\s\S]*?)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"`])([\s\S]*?)\5\.split\(\s*['"]\|['"]\s*\)/gi;
  let m: RegExpExecArray | null;
  let count = 0;
  while ((m = re.exec(source)) !== null && count < 8) {
    count += 1;
    try {
      const payload = m[2].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      const radix = Number.parseInt(m[3], 10);
      const symtab = m[6].split('|');
      if (!Number.isFinite(radix) || radix < 2 || radix > 62 || symtab.length === 0) continue;
      const toBase = (num: number): string => {
        const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
        if (num === 0) return '0';
        let out = '';
        let n = num;
        while (n > 0) {
          out = alphabet[n % radix] + out;
          n = Math.floor(n / radix);
        }
        return out;
      };
      const dict = new Map<string, string>();
      for (let i = 0; i < symtab.length; i += 1) {
        if (symtab[i]) dict.set(toBase(i), symtab[i]);
      }
      const expanded = payload.replace(/\b[0-9a-zA-Z]+\b/g, (tok) => dict.get(tok) ?? tok);
      if (expanded && expanded.length < 400_000) {
        unpacked.push(expanded);
        // Handle double-packed scripts
        if (/eval\(\s*function\s*\(\s*p\s*,/i.test(expanded)) {
          unpacked.push(...unpackDeanEdwardsScript(expanded, depth + 1));
        }
      }
    } catch {
      // Ignore malformed packed script block
    }
  }
  return unpacked;
}

export function extractRedirectFromHtml(html: string, baseUrl: string): string | null {
  const metaRefresh = html.match(
    /<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+content\s*=\s*["'][^"']*url\s*=\s*([^"';\s>]+)["']/i
  );
  if (metaRefresh?.[1]) {
    const abs = safeAbsUrl(metaRefresh[1], baseUrl);
    if (abs && abs !== baseUrl) return abs;
  }
  const jsRedirect = html.match(
    /(?:window\.|document\.)?location(?:\.href)?\s*=\s*["']((?:https?:)?\/\/[^"'\s<>]+)["']|location\.(?:replace|assign)\(\s*["']((?:https?:)?\/\/[^"'\s<>]+)["']\s*\)/i
  );
  if (jsRedirect?.[1] || jsRedirect?.[2]) {
    const abs = safeAbsUrl(jsRedirect[1] || jsRedirect[2], baseUrl);
    if (abs && abs !== baseUrl && !IGNORE_URL_RE.test(abs)) return abs;
  }
  return null;
}

function collectJsonLdMedia(
  node: unknown,
  baseUrl: string,
  outDirect: Array<{ url: string; streamType: 'hls' | 'direct'; sourceLabel: string }>,
  outEmbed: string[]
) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdMedia(item, baseUrl, outDirect, outEmbed);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.contentUrl === 'string') {
    const abs = safeAbsUrl(obj.contentUrl, baseUrl);
    if (abs) {
      if (HLS_EXT_RE.test(abs)) {
        outDirect.push({ url: abs, streamType: 'hls', sourceLabel: 'JSON-LD HLS' });
      } else if (DIRECT_VIDEO_EXT_RE.test(abs)) {
        outDirect.push({ url: abs, streamType: 'direct', sourceLabel: 'JSON-LD video' });
      }
    }
  }
  if (typeof obj.embedUrl === 'string') {
    const abs = safeAbsUrl(obj.embedUrl, baseUrl);
    if (abs) outEmbed.push(abs);
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      collectJsonLdMedia(val, baseUrl, outDirect, outEmbed);
    }
  }
}

function extractJsonLdFromHtml(
  html: string,
  baseUrl: string
): {
  direct: Array<{ url: string; streamType: 'hls' | 'direct'; sourceLabel: string }>;
  embeds: string[];
} {
  const direct: Array<{ url: string; streamType: 'hls' | 'direct'; sourceLabel: string }> = [];
  const embeds: string[] = [];
  const re = /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  let count = 0;
  while ((m = re.exec(html)) !== null && count < 12) {
    count += 1;
    try {
      const parsed = JSON.parse(m[1].trim());
      collectJsonLdMedia(parsed, baseUrl, direct, embeds);
    } catch {
      // Skip invalid JSON-LD block
    }
  }
  return { direct, embeds };
}

function decodeEncodedTextCandidates(html: string): string[] {
  const extra: string[] = [];
  // URL-encoded https%3A%2F%2F... stream URLs
  const pctMatches = html.match(/https%3A%2F%2F[^\s"'<>\\]+/gi) || [];
  for (const enc of pctMatches.slice(0, 12)) {
    try {
      const dec = decodeURIComponent(enc);
      if (HLS_EXT_RE.test(dec) || DIRECT_VIDEO_EXT_RE.test(dec)) {
        extra.push(dec);
      }
    } catch {
      // ignore invalid encoding
    }
  }
  // Safe base64 atob("...") strings containing http(s) media URLs
  const atobRe = /atob\(\s*["']([A-Za-z0-9+/=]{24,600})["']\s*\)/gi;
  let am: RegExpExecArray | null;
  let ac = 0;
  while ((am = atobRe.exec(html)) !== null && ac < 10) {
    ac += 1;
    try {
      const decoded = Buffer.from(am[1], 'base64').toString('utf8').trim();
      if (/^https?:\/\//i.test(decoded)) {
        extra.push(decoded);
      }
    } catch {
      // ignore
    }
  }
  return extra;
}

function extractAllDirectStreamsFromHtml(
  html: string,
  baseUrl: string,
  allowYouTube: boolean
): Array<{ url: string; streamType: 'hls' | 'direct'; sourceLabel: string }> {
  const results: Array<{ url: string; streamType: 'hls' | 'direct'; sourceLabel: string }> = [];
  const seen = new Set<string>();
  const push = (url: string | null | undefined, streamType: 'hls' | 'direct', sourceLabel: string) => {
    if (!url || seen.has(url)) return;
    if (IGNORE_URL_RE.test(url)) return;
    if (!allowYouTube && isYouTubeUrl(url)) return;
    if (/(?:^|[/_.-])(trailer_preview|preview\.mp4|sample\.mp4|banner|ads?|promo|teaser_thumb|intro_logo)(?:[/_.-]|$)/i.test(url)) {
      return;
    }
    seen.add(url);
    results.push({ url, streamType, sourceLabel });
  };

  // Unpack Dean Edwards packed scripts often used by video hosts (Streamwish, Filemoon, Vidhide, etc.)
  const unpackedBlocks = unpackDeanEdwardsScript(html);
  const scanBlobs: Array<{ text: string; labelPrefix: string }> = [
    { text: html, labelPrefix: '' },
    ...unpackedBlocks.map((text) => ({ text, labelPrefix: 'unpacked ' })),
  ];

  // 1) og:video / twitter:player:stream (including extensionless streams when og:video:type declares video/HLS)
  const metaVideoType = (extractMetaContent(html, ['og:video:type']) || '').toLowerCase();
  const metaVideo = safeAbsUrl(
    extractMetaContent(html, ['og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream']),
    baseUrl
  );
  if (metaVideo) {
    if (HLS_EXT_RE.test(metaVideo) || metaVideoType.includes('mpegurl')) {
      push(metaVideo, 'hls', 'meta HLS stream');
    } else if (DIRECT_VIDEO_EXT_RE.test(metaVideo) || metaVideoType.startsWith('video/')) {
      push(metaVideo, 'direct', 'meta video stream');
    }
  }

  // 2) JSON-LD contentUrl
  const jsonLd = extractJsonLdFromHtml(html, baseUrl);
  for (const item of jsonLd.direct) {
    push(item.url, item.streamType, item.sourceLabel);
  }

  // 3) <video src="..."> / <source src="..." type="video/..."> / data-hls / data-mp4 / data-stream / <a href="...mp4">
  const fullSourceTagRe = /<(?:video|source)\b([^>]+)>/gi;
  let stm: RegExpExecArray | null;
  while ((stm = fullSourceTagRe.exec(html)) !== null) {
    const attrs = stm[1];
    const srcMatch = attrs.match(/(?:^|\s)(?:src|data-src|data-file|data-hls|data-mp4|data-stream)\s*=\s*["']([^"']+)["']/i);
    if (!srcMatch?.[1]) continue;
    const abs = safeAbsUrl(srcMatch[1], baseUrl);
    if (!abs) continue;
    const typeAttr = (attrs.match(/(?:^|\s)type\s*=\s*["']([^"']+)["']/i)?.[1] || '').toLowerCase();
    if (HLS_EXT_RE.test(abs) || typeAttr.includes('mpegurl') || /data-hls/i.test(attrs)) {
      push(abs, 'hls', '<video> HLS');
    } else if (DIRECT_VIDEO_EXT_RE.test(abs) || typeAttr.startsWith('video/') || typeAttr.startsWith('audio/')) {
      push(abs, 'direct', '<video> tag');
    }
  }
  const dataStreamAttrRe =
    /data-(?:hls|m3u8|mp4|stream|video-src|file-url)\s*=\s*["']((?:https?:)?\/\/[^"']+)["']/gi;
  let dam: RegExpExecArray | null;
  while ((dam = dataStreamAttrRe.exec(html)) !== null) {
    const abs = safeAbsUrl(dam[1], baseUrl);
    if (!abs) continue;
    if (HLS_EXT_RE.test(abs) || /data-(?:hls|m3u8)/i.test(dam[0])) {
      push(abs, 'hls', 'player data HLS');
    } else if (DIRECT_VIDEO_EXT_RE.test(abs) || /data-mp4/i.test(dam[0])) {
      push(abs, 'direct', 'player data video');
    }
  }
  const mfTagMatch =
    html.match(/<a\b[^>]*\bid\s*=\s*["']downloadButton["'][^>]*>/i) ||
    html.match(/<a\b[^>]*\bhref\s*=\s*["']https?:\/\/download\d*\.mediafire\.com\/[^"']+["'][^>]*>/i);
  const mfHref = mfTagMatch?.[0]?.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
  if (mfHref) {
    const absMf = safeAbsUrl(mfHref, baseUrl);
    if (absMf && /download\d*\.mediafire\.com/i.test(absMf)) {
      push(absMf, 'direct', 'MediaFire direct video');
    }
  }
  const dlLinkRe = /<a[^>]+href\s*=\s*["']([^"']+\.(?:mp4|webm|m4v|mov|m3u8)(?:\?[^"']*)?)["']/gi;
  let dm: RegExpExecArray | null;
  while ((dm = dlLinkRe.exec(html)) !== null) {
    const abs = safeAbsUrl(dm[1], baseUrl);
    if (abs) {
      push(abs, HLS_EXT_RE.test(abs) ? 'hls' : 'direct', 'direct link');
      if (results.length >= 10) break;
    }
  }

  // 4) Scan raw HTML + unpacked JS blocks for player configs, escaped URLs, .m3u8, .mp4, .webm, .m4v, and JWPlayer/Plyr sources
  for (const blob of scanBlobs) {
    const unescaped = blob.text
      .replace(/\\x3a/gi, ':')
      .replace(/\\x2f/gi, '/')
      .replace(/\\x3f/gi, '?')
      .replace(/\\x26/gi, '&')
      .replace(/\\x3d/gi, '=')
      .replace(/\\u002f/gi, '/')
      .replace(/\\u003a/gi, ':')
      .replace(/\\u0026/gi, '&')
      .replace(/\\u003d/gi, '=')
      .replace(/\\u003f/gi, '?')
      .replace(/\\\\\//g, '/')
      .replace(/\\\//g, '/')
      .replace(/&amp;/gi, '&');

    // Explicit JS player object with type hint: { file: "https://cdn.../master.txt", type: "hls" }
    const typedSourceRe =
      /["']?(?:file|src|source|url)["']?\s*:\s*["']((?:https?:)?\/\/[^"'\s<>\\]+)["'][^}]{0,120}["']?type["']?\s*:\s*["']([^"']+)["']/gi;
    let tsm: RegExpExecArray | null;
    while ((tsm = typedSourceRe.exec(unescaped)) !== null) {
      const abs = safeAbsUrl(tsm[1], baseUrl);
      const t = (tsm[2] || '').toLowerCase();
      if (!abs) continue;
      if (t.includes('hls') || t.includes('mpegurl') || t.includes('m3u8') || HLS_EXT_RE.test(abs)) {
        push(abs, 'hls', `${blob.labelPrefix}player HLS`);
      } else if (t.includes('mp4') || t.includes('webm') || t.includes('video') || DIRECT_VIDEO_EXT_RE.test(abs)) {
        push(abs, 'direct', `${blob.labelPrefix}player video`);
      }
    }

    // Explicit JS player keys: file: "...", src: "...", source: "...", hls: "...", video_url: "...", mp4: "..."
    const jsKeyRe =
      /(?:["']?(?:file|src|source|hls|hls2|hls3|hls4|mp4|webm|video_url|stream_url|contentUrl|playbackUrl|hlsUrl|mp4Url|playlist|manifest|url)["']?\s*[:=]\s*["'])((?:https?:)?\/\/[^"'\s<>\\]+|\/[^"'\s<>\\]+\.(?:m3u8|mp4|webm|m4v|mov)(?:\?[^"'\s<>\\]*)?)["']/gi;
    let km: RegExpExecArray | null;
    while ((km = jsKeyRe.exec(unescaped)) !== null) {
      const abs = safeAbsUrl(km[1], baseUrl);
      if (!abs) continue;
      if (HLS_EXT_RE.test(abs) || /\/(?:master|playlist|index)\.(?:m3u8|txt)(\?|$)/i.test(abs)) {
        push(abs, 'hls', `${blob.labelPrefix}player HLS`);
      } else if (DIRECT_VIDEO_EXT_RE.test(abs)) {
        push(abs, 'direct', `${blob.labelPrefix}player MP4`);
      }
      if (results.length >= 12) break;
    }

    const scriptHlsMatches =
      unescaped.match(/https?:\/\/[^\s"'<>\\]+?(?:\.m3u8|\/master\.txt|\/playlist\.txt)(?:\?[^\s"'<>\\]*)?/gi) || [];
    for (const cand of scriptHlsMatches) {
      const absHls = safeAbsUrl(cand, baseUrl);
      if (absHls) {
        push(absHls, 'hls', `${blob.labelPrefix}HLS stream`);
        if (results.length >= 12) break;
      }
    }

    const scriptDirectMatches =
      unescaped.match(/https?:\/\/[^\s"'<>\\]+?\.(?:mp4|webm|m4v|mov)(?:\?[^\s"'<>\\]*)?/gi) || [];
    for (const cand of scriptDirectMatches) {
      const absDirect = safeAbsUrl(cand, baseUrl);
      if (absDirect) {
        push(absDirect, 'direct', `${blob.labelPrefix}direct video`);
        if (results.length >= 12) break;
      }
    }
  }

  // 5) URL-encoded or atob() base64 encoded stream URLs
  for (const dec of decodeEncodedTextCandidates(html)) {
    const abs = safeAbsUrl(dec, baseUrl);
    if (!abs) continue;
    if (HLS_EXT_RE.test(abs)) {
      push(abs, 'hls', 'decoded HLS stream');
    } else if (DIRECT_VIDEO_EXT_RE.test(abs)) {
      push(abs, 'direct', 'decoded video stream');
    }
  }

  return results;
}

export function extractBestDirectStreamFromHtml(
  html: string,
  baseUrl: string,
  allowYouTube: boolean
): { url: string; streamType: 'hls' | 'direct'; sourceLabel: string } | null {
  const all = extractAllDirectStreamsFromHtml(html, baseUrl, allowYouTube);
  return all.find((c) => c.streamType === 'hls') || all[0] || null;
}

function extractDirectStreamsFromHtml(
  html: string,
  baseUrl: string,
  allowYouTube: boolean
): { url: string; streamType: 'hls' | 'direct'; sourceLabel: string } | null {
  return extractBestDirectStreamFromHtml(html, baseUrl, allowYouTube);
}

export function extractIframeCandidatesFromHtml(
  html: string,
  baseUrl: string,
  allowYouTube: boolean
): Array<{ url: string; score: number }> {
  const candidates: Array<{ url: string; score: number }> = [];
  const seen = new Set<string>();
  const addCandidate = (raw: string | null | undefined, bonus = 0) => {
    const abs = safeAbsUrl(raw, baseUrl);
    if (!abs || seen.has(abs)) return;
    seen.add(abs);
    const sc = scoreIframeCandidate(abs, allowYouTube) + bonus;
    if (sc > -50) {
      candidates.push({ url: abs, score: sc });
    }
  };

  // <iframe ...>, <embed src>, <object data>, data-player/data-embed/data-video (handles unquoted/escaped quotes)
  const unescapedHtml = html
    .replace(/\\"/g, '"')
    .replace(/\\\//g, '/')
    .replace(/\\u002f/gi, '/');

  const iframeRe =
    /(?:<(?:iframe|embed)[^>]+(?:src|data-src|data-lazy-src)\s*=\s*(?:["']([^"']+)["']|([^\s>]+)))|(?:<object[^>]+data\s*=\s*["']([^"']+)["'])|(?:data-(?:player|embed|video-url|iframe|file|src)\s*=\s*["']([^"']+)["'])|(?:(?:innerHTML|document\.write)\s*(?:=|\()\s*[^;]{0,200}<iframe[^>]+src\s*=\s*["']([^"']+)["'])/gi;
  let im: RegExpExecArray | null;
  while ((im = iframeRe.exec(unescapedHtml)) !== null) {
    addCandidate(im[1] || im[2] || im[3] || im[4] || im[5], 0);
  }

  // JSON-LD embedUrl
  const jsonLd = extractJsonLdFromHtml(html, baseUrl);
  for (const emb of jsonLd.embeds) {
    addCandidate(emb, 25);
  }

  // JS config strings like player_url: "https://...", embed_url: "https://..."
  const jsPlayerRe =
    /(?:player_url|embed_url|iframe_url|video_url|stream_url|playerUrl|embedUrl|videoUrl)\s*[:=]\s*["']((?:https?:)?\/\/[^"'\s<>\\]+)["']/gi;
  let jm: RegExpExecArray | null;
  while ((jm = jsPlayerRe.exec(unescapedHtml)) !== null) {
    addCandidate(jm[1], 15);
  }

  // Encoded atob(...) player URLs
  for (const dec of decodeEncodedTextCandidates(html)) {
    if (!DIRECT_VIDEO_EXT_RE.test(dec) && !HLS_EXT_RE.test(dec)) {
      addCandidate(dec, 10);
    }
  }

  const metaPlayer = safeAbsUrl(extractMetaContent(html, ['twitter:player']), baseUrl);
  if (metaPlayer) {
    addCandidate(metaPlayer, 20);
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

/**
 * Automated link & player discovery engine:
 * - Strictly NEVER substitutes YouTube for a non-YouTube pasted link.
 * - Extracts URLs from pasted <iframe> / <video> embed code snippets.
 * - Hyperfocuses on URLs containing "player" inside them or inside page iframes.
 * - Follows 1-hop into nested player iframes to uncover .m3u8/.mp4 or detect X-Frame-Options blocking.
 */
export async function resolvePastedMediaLink(
  rawInput: string,
  options?: { deep?: boolean }
): Promise<ResolvedLinkResult> {
  const deepMode = Boolean(options?.deep);
  const originalUrl = (rawInput || '').trim();
  const extracted = extractUrlFromEmbedSnippet(originalUrl);
  if (!extracted) {
    throw new Error('Paste a valid HTTPS video link or iframe embed code.');
  }

  let candidateUrl = extracted;
  if (/^(blob|file|content):/i.test(candidateUrl)) {
    throw new Error('Local device paths (blob:, file:, content:) cannot be pasted as a link. Use Upload Video File instead.');
  }
  if (!/^https?:\/\//i.test(candidateUrl) && /^[a-z0-9.-]+\.[a-z]{2,}(\/|$|\?)/i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    throw new Error('That link is not a valid HTTP/HTTPS URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS links are supported.');
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error('Private or local network links cannot be resolved.');
  }

  const normalizedUrl = parsed.toString();
  const allowYouTube = isYouTubeUrl(normalizedUrl);
  const hostLabel = parsed.hostname.replace(/^www\./, '').slice(0, 28) || 'Web Player';
  const detected = detectVideoLink(normalizedUrl);
  const pathAndSearch = parsed.pathname + parsed.search;

  // 1) Already a direct HLS stream (.m3u8)
  if (HLS_EXT_RE.test(pathAndSearch)) {
    const fileMeta = extractFilenameMeta(normalizedUrl);
    return {
      originalUrl,
      normalizedUrl,
      playableUrl: normalizedUrl,
      embedUrl: null,
      directStreamUrl: normalizedUrl,
      streamType: 'hls',
      providerLabel: hostLabel,
      wallpaperUrl: null,
      title: fileMeta.title,
      description: null,
      year: fileMeta.year,
      mediaKindHint: fileMeta.mediaKindHint,
      resolvedFromPage: false,
      foundPlayerInPage: false,
      frameBlocked: false,
      message: `Direct HLS stream ready from ${hostLabel}.`,
    };
  }

  // 1B) If detectVideoLink already transformed a known host (Streamtape, MEGA, Pixeldrain, GitHub raw, Dropbox CDN)
  // to a different direct or embed URL, return it immediately even if the original link ended in .mp4
  if (
    detected?.embedUrl &&
    detected.embedUrl !== normalizedUrl &&
    detected.provider !== 'dailymotion' &&
    detected.provider !== 'streamable'
  ) {
    const rich = await fetchExternalMetadata(normalizedUrl);
    return {
      originalUrl,
      normalizedUrl,
      playableUrl: detected.embedUrl,
      embedUrl: detected.embedUrl,
      directStreamUrl: null,
      streamType: 'embed',
      providerLabel: detected.label || hostLabel,
      wallpaperUrl: rich.wallpaperUrl || detected.autoPosterUrl || null,
      title: rich.title,
      description: rich.description,
      year: rich.year,
      duration: rich.duration,
      artistName: rich.artistName,
      mediaKindHint: rich.mediaKindHint,
      resolvedFromPage: true,
      foundPlayerInPage: true,
      frameBlocked: false,
      message: `${detected.label || hostLabel} in-app player ready.`,
    };
  }
  if (detected?.directStreamUrl && detected.directStreamUrl !== normalizedUrl) {
    const fileMeta = extractFilenameMeta(normalizedUrl);
    return {
      originalUrl,
      normalizedUrl: detected.directStreamUrl,
      playableUrl: detected.directStreamUrl,
      embedUrl: null,
      directStreamUrl: detected.directStreamUrl,
      streamType: 'direct',
      providerLabel: detected.label || hostLabel,
      wallpaperUrl: detected.autoPosterUrl || null,
      title: fileMeta.title,
      description: null,
      year: fileMeta.year,
      mediaKindHint: fileMeta.mediaKindHint,
      resolvedFromPage: true,
      foundPlayerInPage: true,
      frameBlocked: false,
      message: `Direct media stream ready from ${detected.label || hostLabel}.`,
    };
  }

  // 2) Already a direct video/audio file (.mp4, .webm, .mkv, .mp3, ?file=video.mp4, etc.)
  const isDirectCandidate =
    isDirectVideoFilenameUrl(normalizedUrl) ||
    detected?.provider === 'cloudinary' ||
    detected?.provider === 'dropbox';
  if (!deepMode && isDirectCandidate) {
    const directUrl = detected?.directStreamUrl || normalizedUrl;
    const fileMeta = extractFilenameMeta(directUrl);
    return {
      originalUrl,
      normalizedUrl: directUrl,
      playableUrl: directUrl,
      embedUrl: null,
      directStreamUrl: directUrl,
      streamType: 'direct',
      providerLabel: detected?.label || hostLabel,
      wallpaperUrl: detected?.autoPosterUrl || null,
      title: fileMeta.title,
      description: null,
      year: fileMeta.year,
      mediaKindHint: fileMeta.mediaKindHint,
      resolvedFromPage: false,
      foundPlayerInPage: false,
      frameBlocked: false,
      message: `Direct media stream ready from ${detected?.label || hostLabel}.`,
    };
  }

  // 2B) Resolve REAL direct video streams for supported video platforms instead of stopping at an iframe embed URL
  const dmId = getDailymotionId(normalizedUrl);
  if (dmId) {
    try {
      const dmController = new AbortController();
      const dmTimer = setTimeout(() => dmController.abort(), 5000);
      const dmRes = await fetch(`https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(dmId)}`, {
        signal: dmController.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
      });
      clearTimeout(dmTimer);
      if (dmRes.ok) {
        const meta = (await dmRes.json()) as {
          title?: string;
          description?: string;
          created_time?: number;
          duration?: number;
          poster_url?: string;
          owner?: { screenname?: string };
          qualities?: Record<string, Array<{ type?: string; url?: string }>>;
        };
        const autoList = meta.qualities?.auto || [];
        const allItems = Object.values(meta.qualities || {}).flat();
        const hlsHit =
          autoList.find((q) => q.url && (q.type?.includes('mpegurl') || /\.m3u8/i.test(q.url))) ||
          allItems.find((q) => q.url && (q.type?.includes('mpegurl') || /\.m3u8/i.test(q.url)));
        const mp4Hit = allItems.find((q) => q.url && (q.type?.includes('mp4') || /\.mp4/i.test(q.url)));
        const bestDirect = hlsHit || mp4Hit;
        if (bestDirect?.url && /^https?:\/\//i.test(bestDirect.url)) {
          const isHls = Boolean(hlsHit);
          const dmYear =
            typeof meta.created_time === 'number' && meta.created_time > 0
              ? String(new Date(meta.created_time * 1000).getUTCFullYear())
              : extractYearHint(`${meta.title || ''} ${meta.description || ''}`);
          return {
            originalUrl,
            normalizedUrl,
            playableUrl: bestDirect.url,
            embedUrl: null,
            directStreamUrl: bestDirect.url,
            streamType: isHls ? 'hls' : 'direct',
            providerLabel: 'Dailymotion',
            wallpaperUrl: meta.poster_url || `https://www.dailymotion.com/thumbnail/video/${dmId}`,
            title: cleanMediaTitle(meta.title),
            description:
              typeof meta.description === 'string'
                ? decodeHtmlEntities(meta.description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).slice(0, 500) || null
                : null,
            year: dmYear,
            duration: typeof meta.duration === 'number' ? formatMetaDuration(meta.duration) : null,
            artistName: meta.owner?.screenname?.trim().slice(0, 80) || null,
            resolvedFromPage: true,
            foundPlayerInPage: true,
            frameBlocked: false,
            message: `Extracted real ${isHls ? 'HLS' : 'MP4'} direct video stream from Dailymotion.`,
          };
        }
      }
    } catch {
      // Fall through to clean embed fallback if metadata endpoint is blocked
    }
  }

  const streamableId = getStreamableId(normalizedUrl);
  if (streamableId) {
    try {
      const sController = new AbortController();
      const sTimer = setTimeout(() => sController.abort(), 5000);
      const sRes = await fetch(`https://api.streamable.com/videos/${encodeURIComponent(streamableId)}`, {
        signal: sController.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
      });
      clearTimeout(sTimer);
      if (sRes.ok) {
        const meta = (await sRes.json()) as {
          title?: string;
          thumbnail_url?: string;
          duration?: number;
          files?: Record<string, { url?: string; duration?: number }>;
        };
        const mp4Obj = meta.files?.mp4 || meta.files?.['mp4-mobile'];
        const absMp4 = mp4Obj?.url ? safeAbsUrl(mp4Obj.url, normalizedUrl) : null;
        if (absMp4) {
          const cleanT = cleanMediaTitle(meta.title);
          return {
            originalUrl,
            normalizedUrl,
            playableUrl: absMp4,
            embedUrl: null,
            directStreamUrl: absMp4,
            streamType: 'direct',
            providerLabel: 'Streamable',
            wallpaperUrl: meta.thumbnail_url ? safeAbsUrl(meta.thumbnail_url, normalizedUrl) : null,
            title: cleanT,
            description: null,
            year: cleanT ? extractYearHint(cleanT) : null,
            duration: formatMetaDuration(meta.duration || mp4Obj?.duration || 0),
            resolvedFromPage: true,
            foundPlayerInPage: true,
            frameBlocked: false,
            message: 'Extracted real MP4 direct video stream from Streamable.',
          };
        }
      }
    } catch {
      // Fall through to embed fallback
    }
  }

  const gdriveId = getGoogleDriveFileId(normalizedUrl);
  if (gdriveId) {
    const rk = getGoogleDriveResourceKey(normalizedUrl);
    const previewParams = new URLSearchParams({ rm: 'minimal' });
    if (rk) previewParams.set('resourcekey', rk);
    const dlParams = new URLSearchParams({ export: 'download', id: gdriveId });
    if (rk) dlParams.set('resourcekey', rk);
    const viewUrl = `https://drive.google.com/file/d/${encodeURIComponent(gdriveId)}/view${rk ? `?resourcekey=${encodeURIComponent(rk)}` : ''}`;
    const driveEmbedUrl = `https://drive.google.com/file/d/${encodeURIComponent(gdriveId)}/preview?${previewParams.toString()}`;
    const driveDirectUrl = `https://drive.usercontent.google.com/download?${dlParams.toString()}&confirm=t`;
    const driveMeta = await fetchExternalMetadata(viewUrl);
    return {
      originalUrl,
      normalizedUrl: viewUrl,
      playableUrl: driveEmbedUrl,
      embedUrl: driveEmbedUrl,
      directStreamUrl: null,
      streamType: 'embed',
      providerLabel: 'Google Drive',
      wallpaperUrl: driveMeta.wallpaperUrl,
      title: driveMeta.title,
      description: driveMeta.description,
      year: driveMeta.year,
      duration: driveMeta.duration,
      artistName: driveMeta.artistName,
      resolvedFromPage: true,
      foundPlayerInPage: true,
      frameBlocked: false,
      candidates: [{ label: 'Google Drive Direct', url: driveDirectUrl, streamType: 'direct' }],
      message: 'Google Drive player ready. Make sure the file sharing is set to "Anyone with the link".',
    };
  }

  if (parsed.hostname.toLowerCase().includes('archive.org')) {
    const archMatch = parsed.pathname.match(/^\/(?:details|embed|download)\/([^/?#]+)/i);
    if (archMatch?.[1]) {
      try {
        const archId = archMatch[1];
        const aController = new AbortController();
        const aTimer = setTimeout(() => aController.abort(), 5000);
        const aRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(archId)}`, {
          signal: aController.signal,
          headers: { Accept: 'application/json' },
        });
        clearTimeout(aTimer);
        if (aRes.ok) {
          const meta = (await aRes.json()) as {
            metadata?: {
              title?: string | string[];
              description?: string | string[];
              year?: string | number;
              date?: string;
              creator?: string | string[];
              mediatype?: string;
            };
            files?: Array<{ name?: string; format?: string; length?: string | number }>;
          };
          const videoFile = (meta.files || []).find(
            (f) => f.name && /\.(mp4|webm|m4v|ogv|mp3|flac)$/i.test(f.name) && !/\.ia\.mp4$/i.test(f.name)
          ) || (meta.files || []).find((f) => f.name && /\.(mp4|webm|mp3)$/i.test(f.name));
          if (videoFile?.name) {
            const directArchUrl = `https://archive.org/download/${encodeURIComponent(archId)}/${videoFile.name.split('/').map(encodeURIComponent).join('/')}`;
            const rawArchTitle = Array.isArray(meta.metadata?.title)
              ? meta.metadata?.title[0]
              : meta.metadata?.title;
            const rawArchDesc = Array.isArray(meta.metadata?.description)
              ? meta.metadata?.description.join(' ')
              : meta.metadata?.description;
            const rawArchCreator = Array.isArray(meta.metadata?.creator)
              ? meta.metadata?.creator[0]
              : meta.metadata?.creator;
            const rawYear =
              meta.metadata?.year != null
                ? String(meta.metadata.year)
                : typeof meta.metadata?.date === 'string'
                  ? meta.metadata.date
                  : '';
            const durSec =
              typeof videoFile.length === 'number'
                ? videoFile.length
                : typeof videoFile.length === 'string'
                  ? Number.parseFloat(videoFile.length)
                  : 0;
            const isArchAudio = /\.(mp3|flac|wav|ogg)$/i.test(videoFile.name) || meta.metadata?.mediatype === 'audio';
            return {
              originalUrl,
              normalizedUrl,
              playableUrl: directArchUrl,
              embedUrl: null,
              directStreamUrl: directArchUrl,
              streamType: 'direct',
              providerLabel: 'Archive.org',
              wallpaperUrl: `https://archive.org/services/img/${encodeURIComponent(archId)}`,
              title: typeof rawArchTitle === 'string' ? cleanMediaTitle(rawArchTitle) : null,
              description:
                typeof rawArchDesc === 'string'
                  ? decodeHtmlEntities(rawArchDesc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).slice(0, 500) || null
                  : null,
              year: extractYearHint(rawYear) || extractYearHint(`${rawArchTitle || ''} ${rawArchDesc || ''}`),
              duration: durSec > 0 ? formatMetaDuration(durSec) : null,
              artistName: typeof rawArchCreator === 'string' ? rawArchCreator.trim().slice(0, 80) : null,
              mediaKindHint: isArchAudio ? 'music_audio' : undefined,
              resolvedFromPage: true,
              foundPlayerInPage: true,
              frameBlocked: false,
              message: `Extracted real direct ${isArchAudio ? 'audio' : 'MP4 video'} stream from Archive.org.`,
            };
          }
        }
      } catch {
        // Fall through
      }
    }
  }

  // 3) Already a known embed provider (YouTube, Vimeo, TikTok, Instagram, Facebook, SoundCloud, Spotify, etc.)
  // Always enrich title, year, description, duration, artist & poster via oEmbed / page meta!
  if (detected && detected.embedUrl && detected.provider !== 'player') {
    const rich = await fetchExternalMetadata(normalizedUrl);
    return {
      originalUrl,
      normalizedUrl,
      playableUrl: detected.embedUrl,
      embedUrl: detected.embedUrl,
      directStreamUrl: null,
      streamType: 'embed',
      providerLabel: detected.label,
      wallpaperUrl: rich.wallpaperUrl || detected.autoPosterUrl || null,
      title: rich.title,
      description: rich.description,
      year: rich.year,
      duration: rich.duration,
      artistName: rich.artistName,
      mediaKindHint: rich.mediaKindHint,
      resolvedFromPage: false,
      foundPlayerInPage: false,
      frameBlocked: false,
      message: rich.title
        ? `${detected.label} ready — auto-filled metadata for "${rich.title.slice(0, 60)}".`
        : `${detected.label} in-app player ready.`,
    };
  }

  // 4) Fetch the actual page / player link to discover stream, embedded player iframe, frame policy, and wallpaper
  const inputIsPlayer = isLikelyEmbedPlayerUrl(normalizedUrl);
  const fetched = await fetchPageWithTimeout(normalizedUrl, 7500);

  if (!fetched) {
    if (isDirectCandidate) {
      const directUrl = detected?.directStreamUrl || normalizedUrl;
      return {
        originalUrl,
        normalizedUrl: directUrl,
        playableUrl: directUrl,
        embedUrl: null,
        directStreamUrl: directUrl,
        streamType: HLS_EXT_RE.test(directUrl) ? 'hls' : 'direct',
        providerLabel: detected?.label || hostLabel,
        wallpaperUrl: detected?.autoPosterUrl || null,
        title: null,
        description: null,
        year: null,
        resolvedFromPage: false,
        foundPlayerInPage: false,
        frameBlocked: false,
        isWebPageFallback: false,
        message: `Playing direct video stream from ${detected?.label || hostLabel} via proxy.`,
      };
    }
    return {
      originalUrl,
      normalizedUrl,
      playableUrl: normalizedUrl,
      embedUrl: inputIsPlayer ? normalizedUrl : null,
      directStreamUrl: null,
      streamType: 'embed',
      providerLabel: hostLabel,
      wallpaperUrl: null,
      title: null,
      description: null,
      year: null,
      resolvedFromPage: false,
      foundPlayerInPage: inputIsPlayer,
      frameBlocked: false,
      isWebPageFallback: !inputIsPlayer,
      message: inputIsPlayer
        ? `Loaded embedded player directly from ${hostLabel}.`
        : `Could not read ${hostLabel} directly to extract a video file. Paste its inner .mp4/.m3u8 or <iframe> embed code.`,
    };
  }

  // If a direct video URL (.mp4, .webm, .mkv, etc.) returned 401/403/406/429/5xx or non-HTML binary,
  // ALWAYS preserve it as a direct stream so the video player can try direct -> stream-proxy -> transcode!
  if (
    isDirectCandidate &&
    (fetched.status >= 400 ||
      !fetched.html ||
      (!fetched.contentType.includes('html') && !fetched.contentType.includes('xml')))
  ) {
    const directUrl = detected?.directStreamUrl || fetched.finalUrl || normalizedUrl;
    return {
      originalUrl,
      normalizedUrl: directUrl,
      playableUrl: directUrl,
      embedUrl: null,
      directStreamUrl: directUrl,
      streamType: HLS_EXT_RE.test(directUrl) ? 'hls' : 'direct',
      providerLabel: detected?.label || hostLabel,
      wallpaperUrl: detected?.autoPosterUrl || null,
      title: null,
      description: null,
      year: null,
      resolvedFromPage: false,
      foundPlayerInPage: false,
      frameBlocked: false,
      isWebPageFallback: false,
      refererHint: fetched.workingHeaders.Referer || null,
      message:
        fetched.status === 401 || fetched.status === 403
          ? `Direct video preserved for ${detected?.label || hostLabel} (protected stream — proxy fallback enabled).`
          : `Direct media stream ready from ${detected?.label || hostLabel}.`,
    };
  }

  if (fetched.contentType.includes('mpegurl')) {
    return {
      originalUrl,
      normalizedUrl: fetched.finalUrl,
      playableUrl: fetched.finalUrl,
      embedUrl: null,
      directStreamUrl: fetched.finalUrl,
      streamType: 'hls',
      providerLabel: hostLabel,
      wallpaperUrl: null,
      title: null,
      description: null,
      year: null,
      resolvedFromPage: true,
      foundPlayerInPage: false,
      frameBlocked: false,
      message: `Discovered HLS video stream from ${hostLabel}.`,
    };
  }
  if (fetched.contentType.startsWith('video/') || fetched.contentType.startsWith('audio/')) {
    return {
      originalUrl,
      normalizedUrl: fetched.finalUrl,
      playableUrl: fetched.finalUrl,
      embedUrl: null,
      directStreamUrl: fetched.finalUrl,
      streamType: 'direct',
      providerLabel: hostLabel,
      wallpaperUrl: null,
      title: null,
      description: null,
      year: null,
      resolvedFromPage: true,
      foundPlayerInPage: false,
      frameBlocked: false,
      message: `Discovered direct media stream from ${hostLabel}.`,
    };
  }

  const html = fetched.html;
  const richMeta = html
    ? extractRichMetaFromHtml(html, fetched.finalUrl)
    : {
        title: null,
        description: null,
        year: null,
        wallpaperUrl: null,
        duration: null,
        artistName: null,
      };
  const fallbackFileMeta = extractFilenameMeta(fetched.finalUrl);
  const pageTitle = richMeta.title || fallbackFileMeta.title;
  const pageDescription = richMeta.description;
  const wallpaperUrl = richMeta.wallpaperUrl;
  const pageDuration = richMeta.duration;
  const pageArtist = richMeta.artistName;
  const pageKindHint = richMeta.mediaKindHint || fallbackFileMeta.mediaKindHint;
  const year = richMeta.year || fallbackFileMeta.year || extractYearHint(`${pageTitle || ''} ${pageDescription || ''}`);

  if (html) {
    const allDirectFound = extractAllDirectStreamsFromHtml(html, fetched.finalUrl, allowYouTube);
    const allIframeCandidates = extractIframeCandidatesFromHtml(html, fetched.finalUrl, allowYouTube);
    const buildCandidates = (primaryUrl: string): ResolvedLinkCandidate[] => {
      const list: ResolvedLinkCandidate[] = [];
      const seen = new Set<string>([primaryUrl]);
      const pushCand = (label: string, url: string, streamType: 'direct' | 'embed' | 'hls') => {
        if (!url || seen.has(url) || list.length >= 6) return;
        if (!allowYouTube && isYouTubeUrl(url)) return;
        seen.add(url);
        list.push({ label, url, streamType });
      };
      for (const d of allDirectFound) {
        pushCand(d.sourceLabel, d.url, d.streamType);
      }
      for (const ifr of allIframeCandidates) {
        const det = detectVideoLink(ifr.url);
        const embedCand =
          det?.embedUrl && (allowYouTube || det.provider !== 'youtube') ? det.embedUrl : ifr.url;
        const label = det?.label || (() => {
          try {
            return new URL(embedCand).hostname.replace(/^www\./, '');
          } catch {
            return 'Embed Player';
          }
        })();
        pushCand(label, embedCand, 'embed');
      }
      return list;
    };

    // Priority A: Direct .m3u8 / .mp4 from meta, <video>/<source>, or player scripts
    const directFound = allDirectFound.find((c) => c.streamType === 'hls') || allDirectFound[0] || null;
    if (directFound) {
      return {
        originalUrl,
        normalizedUrl: fetched.finalUrl,
        playableUrl: directFound.url,
        embedUrl: null,
        directStreamUrl: directFound.url,
        streamType: directFound.streamType,
        providerLabel: hostLabel,
        wallpaperUrl,
        title: pageTitle,
        description: pageDescription,
        year,
        duration: pageDuration,
        artistName: pageArtist,
        mediaKindHint: pageKindHint,
        resolvedFromPage: true,
        foundPlayerInPage: true,
        frameBlocked: false,
        refererHint: fetched.finalUrl,
        candidates: buildCandidates(directFound.url),
        message: `Found ${directFound.streamType.toUpperCase()} video inside ${hostLabel} (${directFound.sourceLabel}).`,
      };
    }

    // Priority B: Inspect <iframe> / <embed> / data-player / JS player URL inside the page.
    // Exhaustively check top candidates (up to 5) and chase up to 3 hops (plus meta/JS redirects)
    // to uncover the REAL direct video (.m3u8/.mp4) before ever falling back to an iframe embed!
    const iframeCandidates = allIframeCandidates.filter((c) => c.url !== fetched.finalUrl);
    if (iframeCandidates.length > 0) {
      const maxCandidates = deepMode ? 6 : 5;
      const maxHops = deepMode ? 4 : 3;
      const topCandidates = iframeCandidates.slice(0, maxCandidates);
      let bestEmbedFallback: {
        url: string;
        providerLabel: string;
        wallpaperUrl: string | null;
        frameBlocked: boolean;
      } | null = null;

      for (const top of topCandidates) {
        const best = top.url;
        const bestDetected = detectVideoLink(best);
        const candidateEmbed =
          bestDetected?.embedUrl && (allowYouTube || bestDetected.provider !== 'youtube')
            ? bestDetected.embedUrl
            : best;
        const bestHost = (() => {
          try {
            return new URL(candidateEmbed).hostname.replace(/^www\./, '').slice(0, 26);
          } catch {
            return hostLabel;
          }
        })();

        // Remember known embed provider (Vimeo, Dailymotion, etc.) as fallback,
        // but keep checking sibling candidates in case one exposes a direct video!
        if (bestDetected && bestDetected.provider !== 'player' && bestDetected.provider !== 'external') {
          if (!bestEmbedFallback) {
            bestEmbedFallback = {
              url: candidateEmbed,
              providerLabel: bestDetected.label || bestHost,
              wallpaperUrl: wallpaperUrl || bestDetected.autoPosterUrl || null,
              frameBlocked: false,
            };
          }
          continue;
        }

        let hopUrl = candidateEmbed;
        let hopReferer = fetched.finalUrl;
        let nestedFrameBlocked = false;
        const visitedHops = new Set<string>([fetched.finalUrl]);

        for (let hop = 0; hop < maxHops; hop += 1) {
          if (visitedHops.has(hopUrl)) break;
          visitedHops.add(hopUrl);
          const nested = await fetchPageWithTimeout(hopUrl, deepMode ? 6500 : 5000, hopReferer);
          if (!nested) break;
          nestedFrameBlocked = nested.frameBlocked;
          const hopHost = (() => {
            try {
              return new URL(nested.finalUrl).hostname.replace(/^www\./, '').slice(0, 26);
            } catch {
              return bestHost;
            }
          })();
          if (nested.contentType.includes('mpegurl')) {
            return {
              originalUrl,
              normalizedUrl: fetched.finalUrl,
              playableUrl: nested.finalUrl,
              embedUrl: null,
              directStreamUrl: nested.finalUrl,
              streamType: 'hls',
              providerLabel: hopHost,
              wallpaperUrl,
              title: pageTitle,
              description: pageDescription,
              year,
              resolvedFromPage: true,
              foundPlayerInPage: true,
              frameBlocked: false,
              candidates: buildCandidates(nested.finalUrl),
              message: `Extracted real HLS video stream from ${hopHost}.`,
            };
          }
          if (nested.contentType.startsWith('video/') || nested.contentType.startsWith('audio/')) {
            return {
              originalUrl,
              normalizedUrl: fetched.finalUrl,
              playableUrl: nested.finalUrl,
              embedUrl: null,
              directStreamUrl: nested.finalUrl,
              streamType: 'direct',
              providerLabel: hopHost,
              wallpaperUrl,
              title: pageTitle,
              description: pageDescription,
              year,
              resolvedFromPage: true,
              foundPlayerInPage: true,
              frameBlocked: false,
              candidates: buildCandidates(nested.finalUrl),
              message: `Extracted real direct video from ${hopHost}.`,
            };
          }
          if (nested.html) {
            const nestedDirect = extractDirectStreamsFromHtml(nested.html, nested.finalUrl, allowYouTube);
            if (nestedDirect) {
              return {
                originalUrl,
                normalizedUrl: fetched.finalUrl,
                playableUrl: nestedDirect.url,
                embedUrl: null,
                directStreamUrl: nestedDirect.url,
                streamType: nestedDirect.streamType,
                providerLabel: hopHost,
                wallpaperUrl,
                title: pageTitle,
                description: pageDescription,
                year,
                resolvedFromPage: true,
                foundPlayerInPage: true,
                frameBlocked: false,
                refererHint: nested.finalUrl,
                candidates: buildCandidates(nestedDirect.url),
                message: `Extracted real ${nestedDirect.streamType.toUpperCase()} video stream from ${hopHost}.`,
              };
            }
            // Follow JS / meta refresh redirect inside iframe
            const redirectUrl = extractRedirectFromHtml(nested.html, nested.finalUrl);
            if (redirectUrl && !visitedHops.has(redirectUrl)) {
              hopReferer = nested.finalUrl;
              hopUrl = redirectUrl;
              continue;
            }
            // Follow deeper nested player iframe
            const deeper = extractIframeCandidatesFromHtml(nested.html, nested.finalUrl, allowYouTube).find(
              (c) => !visitedHops.has(c.url)
            );
            if (deeper) {
              hopReferer = nested.finalUrl;
              hopUrl = deeper.url;
              continue;
            }
          }
          break;
        }

        if (!bestEmbedFallback) {
          bestEmbedFallback = {
            url: hopUrl,
            providerLabel: bestDetected?.label || bestHost,
            wallpaperUrl: wallpaperUrl || bestDetected?.autoPosterUrl || null,
            frameBlocked: nestedFrameBlocked,
          };
        }
      }

      if (bestEmbedFallback) {
        return {
          originalUrl,
          normalizedUrl: fetched.finalUrl,
          playableUrl: bestEmbedFallback.url,
          embedUrl: bestEmbedFallback.url,
          directStreamUrl: null,
          streamType: 'embed',
          providerLabel: bestEmbedFallback.providerLabel,
          wallpaperUrl: bestEmbedFallback.wallpaperUrl,
          title: pageTitle,
          description: pageDescription,
          year,
          duration: pageDuration,
          artistName: pageArtist,
          mediaKindHint: pageKindHint,
          resolvedFromPage: true,
          foundPlayerInPage: true,
          frameBlocked: bestEmbedFallback.frameBlocked,
          candidates: buildCandidates(bestEmbedFallback.url),
          message: `In-app player prepared from ${bestEmbedFallback.providerLabel} — direct stream is loaded dynamically.`,
        };
      }
    }

    // Priority B2: Follow a top-level meta/JS redirect if no direct stream or iframe was on the initial page
    const topRedirect = extractRedirectFromHtml(html, fetched.finalUrl);
    if (topRedirect && topRedirect !== fetched.finalUrl) {
      const redirected = await fetchPageWithTimeout(topRedirect, 5500, fetched.finalUrl);
      if (redirected?.html) {
        const rd = extractDirectStreamsFromHtml(redirected.html, redirected.finalUrl, allowYouTube);
        if (rd) {
          return {
            originalUrl,
            normalizedUrl: fetched.finalUrl,
            playableUrl: rd.url,
            embedUrl: null,
            directStreamUrl: rd.url,
            streamType: rd.streamType,
            providerLabel: hostLabel,
            wallpaperUrl,
            title: pageTitle,
            description: pageDescription,
            year,
            duration: pageDuration,
            resolvedFromPage: true,
            foundPlayerInPage: true,
            frameBlocked: false,
            message: `Extracted real ${rd.streamType.toUpperCase()} video after redirect from ${hostLabel}.`,
          };
        }
      }
    }

    // Priority C: If the pasted link itself looks like a standalone embed player (e.g. /embed/... or /player/...)
    if (inputIsPlayer) {
      return {
        originalUrl,
        normalizedUrl: fetched.finalUrl,
        playableUrl: fetched.finalUrl,
        embedUrl: fetched.finalUrl,
        directStreamUrl: null,
        streamType: 'embed',
        providerLabel: hostLabel,
        wallpaperUrl,
        title: pageTitle,
        description: pageDescription,
        year,
        duration: pageDuration,
        resolvedFromPage: true,
        foundPlayerInPage: true,
        frameBlocked: fetched.frameBlocked,
        isWebPageFallback: false,
        message: fetched.frameBlocked
          ? `Embedded player ready from ${hostLabel} (compat frame mode enabled).`
          : `Embedded player ready from ${hostLabel}.`,
      };
    }
  }

  // Honest fallback: NO direct video stream or player iframe was exposed in static HTML.
  // If the pasted URL itself looks like a direct video file (e.g. .mp4 behind a WAF challenge page),
  // NEVER replace it with a broken webpage iframe — preserve it as a direct stream!
  if (isDirectCandidate) {
    const directUrl = detected?.directStreamUrl || fetched.finalUrl || normalizedUrl;
    return {
      originalUrl,
      normalizedUrl: directUrl,
      playableUrl: directUrl,
      embedUrl: null,
      directStreamUrl: directUrl,
      streamType: HLS_EXT_RE.test(directUrl) ? 'hls' : 'direct',
      providerLabel: detected?.label || hostLabel,
      wallpaperUrl: wallpaperUrl || detected?.autoPosterUrl || null,
      title: pageTitle,
      description: pageDescription,
      year,
      resolvedFromPage: false,
      foundPlayerInPage: false,
      frameBlocked: false,
      isWebPageFallback: false,
      refererHint: fetched.workingHeaders.Referer || null,
      message: `Direct video stream preserved from ${detected?.label || hostLabel}.`,
    };
  }

  return {
    originalUrl,
    normalizedUrl: fetched.finalUrl,
    playableUrl: fetched.finalUrl,
    embedUrl: null,
    directStreamUrl: null,
    streamType: 'embed',
    providerLabel: hostLabel,
    wallpaperUrl,
    title: pageTitle,
    description: pageDescription,
    year,
    resolvedFromPage: true,
    foundPlayerInPage: false,
    frameBlocked: fetched.frameBlocked,
    isWebPageFallback: true,
    message: `No direct video file was exposed on ${hostLabel}. This page loads its player dynamically — paste the inner .mp4/.m3u8 URL or <iframe> embed code instead.`,
  };
}

const MAX_DURATION_CACHE_ENTRIES = 200;
const DURATION_CACHE_TTL_MS = 60 * 60 * 1000;
const probedDurationCache = new Map<string, { durationSec: number; expiresAt: number }>();

function getCachedDuration(url: string): number | null {
  const entry = probedDurationCache.get(url);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    probedDurationCache.delete(url);
    return null;
  }
  return entry.durationSec;
}

function setCachedDuration(url: string, durationSec: number): void {
  if (probedDurationCache.size >= MAX_DURATION_CACHE_ENTRIES) {
    const oldestKey = probedDurationCache.keys().next().value;
    if (oldestKey) probedDurationCache.delete(oldestKey);
  }
  probedDurationCache.set(url, { durationSec, expiresAt: Date.now() + DURATION_CACHE_TTL_MS });
}

/**
 * SSRF-safe real duration detector for direct video/audio links using ffprobe.
 * Resolves anti-403 headers automatically (e.g. apex-domain Referer/Origin for subdomain CDNs)
 * so the app always records the true original duration (e.g. 47:17 / 53:00).
 */
export async function probeMediaDurationSeconds(
  rawUrl: string,
  options?: { referer?: string; headers?: Record<string, string>; timeoutMs?: number }
): Promise<number | null> {
  const safeInitial = validateSafeRedirectTarget(rawUrl, rawUrl);
  if (!safeInitial) return null;
  const cacheKey = safeInitial.toString();
  const cached = getCachedDuration(cacheKey);
  if (cached !== null) return cached;

  let finalUrl = cacheKey;
  let workingHeaders: Record<string, string> = options?.headers ? { ...options.headers } : {};
  const timeoutMs = Math.min(Math.max(options?.timeoutMs ?? 6500, 2000), 12_000);

  if (!workingHeaders['User-Agent'] && !workingHeaders.Referer) {
    const sensed = senseMediaSource(cacheKey);
    const refHint = options?.referer || sensed.refererHint || undefined;
    const bypassed = await fetchWithForbiddenBypass(cacheKey, {
      method: 'GET',
      mode: 'video',
      referer: refHint,
      range: 'bytes=0-1024',
      timeoutMs: Math.min(timeoutMs, 5000),
      maxRedirects: 5,
    });
    if (bypassed) {
      const checkedFinal = validateSafeRedirectTarget(bypassed.finalUrl, cacheKey);
      const ct = (bypassed.response.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
      void bypassed.response.body?.cancel().catch(() => {});
      if (!checkedFinal || ct === 'text/html' || ct === 'application/xhtml+xml' || ct === 'application/json') {
        return null;
      }
      if (!bypassed.response.ok && bypassed.response.status !== 206) {
        return null;
      }
      finalUrl = checkedFinal.toString();
      workingHeaders = bypassed.workingHeaders;
    }
  }

  const ua = (workingHeaders['User-Agent'] || CHROME_UA).replace(/[\r\n]+/g, '');
  const headerLines: string[] = [];
  if (workingHeaders.Referer) {
    headerLines.push(`Referer: ${workingHeaders.Referer.replace(/[\r\n]+/g, '')}`);
  }
  if (workingHeaders.Origin) {
    headerLines.push(`Origin: ${workingHeaders.Origin.replace(/[\r\n]+/g, '')}`);
  }
  if (workingHeaders['Accept-Language']) {
    headerLines.push(`Accept-Language: ${workingHeaders['Accept-Language'].replace(/[\r\n]+/g, '')}`);
  }

  const args: string[] = [
    '-v',
    'error',
    '-probesize',
    '5M',
    '-analyzeduration',
    '5M',
    '-user_agent',
    ua,
  ];
  if (headerLines.length > 0) {
    args.push('-headers', `${headerLines.join('\r\n')}\r\n`);
  }
  args.push(
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    finalUrl
  );

  const durationSec = await new Promise<number | null>((resolve) => {
    execFile('ffprobe', args, { timeout: timeoutMs, maxBuffer: 64 * 1024 }, (err, stdout) => {
      if (err) {
        resolve(null);
        return;
      }
      const parsed = Number.parseFloat(String(stdout || '').trim());
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 86_400) {
        resolve(parsed);
      } else {
        resolve(null);
      }
    });
  });

  if (durationSec !== null) {
    setCachedDuration(cacheKey, durationSec);
    if (finalUrl !== cacheKey) setCachedDuration(finalUrl, durationSec);
  }
  return durationSec;
}

