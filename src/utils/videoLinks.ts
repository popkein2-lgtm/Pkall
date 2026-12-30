import { PK_TRANSPARENT_WATERMARK_SVG } from './brandAssets.ts';

export type VideoLinkProvider =
  | 'cloudinary'
  | 'youtube'
  | 'vimeo'
  | 'dailymotion'
  | 'gdrive'
  | 'tiktok'
  | 'instagram'
  | 'facebook'
  | 'streamable'
  | 'wistia'
  | 'twitch'
  | 'dropbox'
  | 'player'
  | 'direct'
  | 'external';

export const MEDIA_GENRES = [
  'Action',
  'Fantasy',
  'Drama',
  'Musical',
  'Comedy',
  'Horror',
  'Animation',
  'Cartoon',
  'Life Tricks & Tips',
  'Adventure',
  'Series',
] as const;

export const MEDIA_COUNTRIES = [
  'Rwanda',
  'Burundi',
  'Kenya',
  'Uganda',
  'Tanzania',
  'DRC',
  'Nigeria',
  'South Africa',
  'Ghana',
  'USA',
  'United Kingdom',
  'France',
  'Canada',
  'India',
  'South Korea',
  'China',
  'Japan',
  'Turkey',
  'Spain',
  'Germany',
  'Brazil',
  'Mexico',
  'International',
] as const;

export interface VideoLinkInfo {
  provider: VideoLinkProvider;
  label: string;
  normalizedUrl: string;
  embedUrl: string | null;
  directStreamUrl: string | null;
  autoPosterUrl: string | null;
  videoId: string | null;
}

export type MediaSourceKind =
  | 'gdrive'
  | 'dropbox'
  | 'onedrive'
  | 'github'
  | 'gitlab'
  | 'pixeldrain'
  | 'mediafire'
  | 'archive'
  | 'cloudinary'
  | 'youtube'
  | 'vimeo'
  | 'dailymotion'
  | 'tiktok'
  | 'instagram'
  | 'facebook'
  | 'streamable'
  | 'wistia'
  | 'twitch'
  | 'mega'
  | 'streamtape'
  | 'subdomain_cdn'
  | 'direct_host'
  | 'embed_player'
  | 'webpage';

export interface SensedMediaSource {
  kind: MediaSourceKind;
  label: string;
  host: string;
  preferProxy: boolean;
  refererHint: string | null;
  isGoogleDrive: boolean;
  isDirectStream: boolean;
  playbackErrorHint: string;
}

const MULTI_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk',
  'com.au', 'net.au', 'org.au',
  'co.nz', 'co.za', 'co.in', 'co.jp', 'co.kr', 'co.ke', 'co.rw', 'co.tz', 'co.ug',
  'com.br', 'com.mx', 'com.tr', 'com.ng', 'com.sg', 'com.hk', 'com.cn',
]);

const HOTLINK_SUBDOMAIN_PREFIXES = new Set([
  'media', 'cdn', 'dl', 'download', 'downloads', 'video', 'videos',
  'stream', 'streams', 'storage', 'file', 'files', 'asset', 'assets',
  'static', 'edge', 'play', 'movie', 'movies', 'vod', 'srv', 'server',
  'data', 'content', 'mirror', 'node', 'box', 's3', 'r2', 'b2',
]);

function deriveParentDomainReferer(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase();
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':')) return null;
  const parts = host.split('.').filter(Boolean);
  if (parts.length < 3) return null;
  const lastTwo = parts.slice(-2).join('.');
  const apexCount = MULTI_PART_SUFFIXES.has(lastTwo) ? 3 : 2;
  if (parts.length <= apexCount) return null;
  const apexHost = parts.slice(-apexCount).join('.');
  const protocol = parsed.protocol === 'http:' ? 'http:' : 'https:';
  return `${protocol}//${apexHost}/`;
}

/**
 * Automatically senses the true source platform of any pasted media URL so players
 * and the server proxy route each host cleanly with the right headers and guidance.
 * Never blames Google Drive sharing settings for non-Google-Drive links.
 */
export function senseMediaSource(rawUrl: string): SensedMediaSource {
  const cleaned = extractUrlFromEmbedSnippet(rawUrl || '');
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return {
      kind: 'webpage',
      label: 'Video Link',
      host: '',
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'This video link could not be played. Check the URL and try again.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const cleanHost = host.replace(/^www\./, '');
  const isDirect = isDirectVideoFilenameUrl(cleaned);
  const parentRef = deriveParentDomainReferer(parsed);
  const firstSub = cleanHost.split('.')[0] || '';
  const isSubdomainCdn = Boolean(parentRef && HOTLINK_SUBDOMAIN_PREFIXES.has(firstSub));

  if (host.includes('drive.google.com') || host === 'drive.usercontent.google.com' || host.includes('docs.google.com')) {
    return {
      kind: 'gdrive',
      label: 'Google Drive',
      host: cleanHost,
      preferProxy: false,
      refererHint: 'https://drive.google.com/',
      isGoogleDrive: true,
      isDirectStream: false,
      playbackErrorHint: 'Google Drive blocked playback. Open file sharing and set it to "Anyone with the link" (Viewer), then retry.',
    };
  }
  if (host.includes('dropbox.com') || host === 'dl.dropboxusercontent.com') {
    return {
      kind: 'dropbox',
      label: 'Dropbox',
      host: cleanHost,
      preferProxy: true,
      refererHint: 'https://www.dropbox.com/',
      isGoogleDrive: false,
      isDirectStream: true,
      playbackErrorHint: 'This Dropbox video could not play. Make sure the link has not expired or been removed.',
    };
  }
  if (host === 'onedrive.live.com' || host.endsWith('.sharepoint.com') || host === '1drv.ms') {
    return {
      kind: 'onedrive',
      label: 'OneDrive',
      host: cleanHost,
      preferProxy: true,
      refererHint: `${parsed.origin}/`,
      isGoogleDrive: false,
      isDirectStream: isDirect,
      playbackErrorHint: 'This OneDrive link could not play directly. Make sure downloading/viewing is enabled for the link.',
    };
  }
  if (host === 'github.com' || host === 'raw.githubusercontent.com') {
    return {
      kind: 'github',
      label: 'GitHub',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: isDirect,
      playbackErrorHint: 'This GitHub video could not load. Check that the repository is reachable and the file path is valid.',
    };
  }
  if (host === 'gitlab.com') {
    return {
      kind: 'gitlab',
      label: 'GitLab',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: isDirect,
      playbackErrorHint: 'This GitLab video could not load. Check that the file path is valid and accessible.',
    };
  }
  if (host === 'pixeldrain.com' || host.endsWith('.pixeldrain.com')) {
    return {
      kind: 'pixeldrain',
      label: 'Pixeldrain',
      host: cleanHost,
      preferProxy: true,
      refererHint: 'https://pixeldrain.com/',
      isGoogleDrive: false,
      isDirectStream: true,
      playbackErrorHint: 'This Pixeldrain video could not play. The file may have been removed or rate-limited.',
    };
  }
  if (host.includes('mediafire.com')) {
    return {
      kind: 'mediafire',
      label: 'MediaFire',
      host: cleanHost,
      preferProxy: true,
      refererHint: 'https://www.mediafire.com/',
      isGoogleDrive: false,
      isDirectStream: isDirect,
      playbackErrorHint: 'This MediaFire link could not play. The temporary download link may have expired — paste the page link again.',
    };
  }
  if (host.includes('archive.org')) {
    return {
      kind: 'archive',
      label: 'Archive.org',
      host: cleanHost,
      preferProxy: false,
      refererHint: 'https://archive.org/',
      isGoogleDrive: false,
      isDirectStream: isDirect,
      playbackErrorHint: 'This Archive.org video could not load right now. Tap Retry to try again.',
    };
  }
  if (host.includes('res.cloudinary.com')) {
    return {
      kind: 'cloudinary',
      label: 'Cloudinary',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: true,
      playbackErrorHint: 'This video asset could not be loaded. Check that the link is valid and tap Retry.',
    };
  }
  if (host.includes('youtube.com') || host === 'youtu.be' || host.includes('youtube-nocookie.com')) {
    return {
      kind: 'youtube',
      label: 'YouTube',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'YouTube embedding is restricted for this video. Try another link or tap Retry.',
    };
  }
  if (host.includes('vimeo.com')) {
    return {
      kind: 'vimeo',
      label: 'Vimeo',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'Vimeo restricted playback for this video. Check its embed permissions and try again.',
    };
  }
  if (host.includes('dailymotion.com') || host === 'dai.ly') {
    return {
      kind: 'dailymotion',
      label: 'Dailymotion',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'Dailymotion could not play this video right now. Tap Retry to try again.',
    };
  }
  if (host.includes('tiktok.com')) {
    return {
      kind: 'tiktok',
      label: 'TikTok',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'TikTok could not play this clip inside the player. Tap Retry to try again.',
    };
  }
  if (host.includes('instagram.com')) {
    return {
      kind: 'instagram',
      label: 'Instagram',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'Instagram restricted embedded playback for this post.',
    };
  }
  if (host.includes('facebook.com') || host === 'fb.watch' || host.endsWith('.fb.watch')) {
    return {
      kind: 'facebook',
      label: 'Facebook',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'Facebook restricted embedded playback for this video.',
    };
  }
  if (host.includes('streamable.com')) {
    return {
      kind: 'streamable',
      label: 'Streamable',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'Streamable could not play this video right now. Tap Retry to try again.',
    };
  }
  if (host.includes('wistia.com') || host.includes('wistia.net')) {
    return {
      kind: 'wistia',
      label: 'Wistia',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'Wistia could not play this video right now.',
    };
  }
  if (host.includes('twitch.tv')) {
    return {
      kind: 'twitch',
      label: 'Twitch',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'Twitch could not play this video right now.',
    };
  }
  if (host === 'mega.nz' || host.endsWith('.mega.nz')) {
    return {
      kind: 'mega',
      label: 'MEGA',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'MEGA player could not load this video right now.',
    };
  }
  if (host.includes('streamtape.')) {
    return {
      kind: 'streamtape',
      label: 'Streamtape',
      host: cleanHost,
      preferProxy: false,
      refererHint: null,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'Streamtape could not play this video right now.',
    };
  }

  // Subdomain media/download CDNs (e.g., media.agasobanuyenow.com, cdn.example.com, dl.site.org)
  // These very frequently require their parent domain as Referer/Origin, so route straight through our proxy!
  if (isSubdomainCdn && isDirect) {
    return {
      kind: 'subdomain_cdn',
      label: cleanHost,
      host: cleanHost,
      preferProxy: true,
      refererHint: parentRef,
      isGoogleDrive: false,
      isDirectStream: true,
      playbackErrorHint: 'This direct video stream could not be reached through the proxy right now. Tap Retry to try again.',
    };
  }

  if (isDirect) {
    return {
      kind: 'direct_host',
      label: cleanHost || 'Direct Video',
      host: cleanHost,
      preferProxy: false,
      refererHint: parentRef || `${parsed.origin}/`,
      isGoogleDrive: false,
      isDirectStream: true,
      playbackErrorHint: 'This video stream could not play right now. The host may be temporarily unavailable or blocking external playback — tap Retry.',
    };
  }

  if (isLikelyEmbedPlayerUrl(cleaned)) {
    return {
      kind: 'embed_player',
      label: cleanHost || 'Web Player',
      host: cleanHost,
      preferProxy: false,
      refererHint: parentRef || `${parsed.origin}/`,
      isGoogleDrive: false,
      isDirectStream: false,
      playbackErrorHint: 'This embedded player could not load. Tap Retry or paste a direct video link.',
    };
  }

  return {
    kind: 'webpage',
    label: cleanHost || 'External Link',
    host: cleanHost,
    preferProxy: false,
    refererHint: parentRef || `${parsed.origin}/`,
    isGoogleDrive: false,
    isDirectStream: false,
    playbackErrorHint: 'No playable video stream was detected at this link. Tap Retry or paste the direct video link.',
  };
}

const DIRECT_MEDIA_RE = /\.(mp4|webm|ogg|ogv|mov|m4v|mkv|avi|flv|3gp|ts|m3u8|mpd|mp3|wav|aac|m4a|flac)(?:[?#].*)?$/i;
const DIRECT_QUERY_HINT_RE = /(?:[?&](?:file|filename|name|video|media|src|path)=[^&#]*\.(?:mp4|webm|ogg|ogv|mov|m4v|mkv|avi|m3u8|mp3|m4a)|[?&](?:mime|content[-_]?type|format)=(?:video|audio)(?:%2f|\/)(?:mp4|webm|ogg|quicktime|mpeg|x-matroska|x-mpegurl))/i;
const TRANSCODE_PREFERRED_EXT_RE = /\.(mkv|avi|flv|wmv|ts|3gp)(?:[?#].*)?$/i;

export function isDirectVideoFilenameUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  return DIRECT_MEDIA_RE.test(trimmed) || DIRECT_QUERY_HINT_RE.test(trimmed);
}

export function needsLiveTranscodeByExtension(rawUrl: string): boolean {
  return TRANSCODE_PREFERRED_EXT_RE.test((rawUrl || '').trim());
}

const EMBED_ONLY_PROVIDERS = new Set<VideoLinkProvider>([
  'youtube',
  'vimeo',
  'dailymotion',
  'tiktok',
  'instagram',
  'facebook',
  'streamable',
  'wistia',
  'twitch',
  'player',
]);

const KNOWN_PLAYER_HOST_RE =
  /(^|\.)(streamtape|doodstream|dood|ds2play|d0000d|d000d|mixdrop|filemoon|voe\.sx|vidsrc|hglink|streamwish|wishfast|vidhide|luluvdo|lulustream|mp4upload|upstream|embedgram|vidplay|rabbitstream|megacloud|superembed|2embed|autoembed|vidlink|smashystream|playerwish|earnvid|awish|filelions|sendvid|rutube|bitchute|rumble|odysee|vidyard|brightcove|jwplatform|jwpcdn|ok\.ru|vk\.com|my\.mail\.ru|sibnet|uqload|netu|waaw|hqq|vidoza|streamlare|streamhub|videovard|wolfstream|playtube|vtube|vembed|embedsu|multiembed|moviesapi|flixhq|paterofirms|rebamovie|oshakur|agasobanuyenow)\b/i;

/**
 * Extracts a clean HTTP(S) URL from raw text or pasted HTML snippets like
 * `<iframe src="https://example.com/player/abc"></iframe>`, `<video src="...">`, or `<source src="...">`.
 */
export function extractUrlFromEmbedSnippet(rawInput: string): string {
  const input = (rawInput || '').trim().replace(/^["'`]+|["'`]+$/g, '').trim();
  if (!input) return '';
  if (/^https?:\/\/\S+$/i.test(input)) return input;
  if (input.startsWith('//') && /^\/\/[a-z0-9.-]+\.[a-z]{2,}\S*$/i.test(input)) {
    return `https:${input}`;
  }
  if (input.startsWith('data:video/') || input.startsWith('data:audio/')) return input;

  // Decode common HTML entities inside pasted embed code
  const decoded = input
    .replace(/&amp;/gi, '&')
    .replace(/&#x2f;/gi, '/')
    .replace(/&#47;/gi, '/');

  // Prefer src attribute inside iframe / video / source tags
  const srcMatches: string[] = [];
  const srcRe = /\b(?:iframe|video|source|embed)[^>]*?\b(?:src|data-src|data-player|data-embed)\s*=\s*["']((?:https?:)?\/\/[^"'\s>]+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = srcRe.exec(decoded)) !== null) {
    const candidate = m[1].startsWith('//') ? `https:${m[1]}` : m[1];
    srcMatches.push(candidate);
  }
  if (srcMatches.length > 0) {
    const playerFirst = srcMatches.find((u) => /player|embed|\/e\/|\/v\/|\.m3u8|\.mp4|\.webm|\.m4v/i.test(u));
    return playerFirst ?? srcMatches[0] ?? input;
  }

  // Fallback: extract any protocol-relative or http(s) URL inside text
  const urlMatches = decoded.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  if (urlMatches.length > 0) {
    const playerFirst = urlMatches.find((u) => /player|embed|\/e\/|\/v\/|\.m3u8|\.mp4|\.webm|\.m4v/i.test(u));
    return playerFirst ?? urlMatches[0] ?? input;
  }

  // Auto-prepend https:// for bare domain URLs like cdn.example.com/movie.mp4
  if (/^[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s"'<>]*)?$/i.test(input)) {
    return `https://${input}`;
  }

  return input;
}

/**
 * Returns true if the URL looks like an embedded web player (especially URLs containing "player"
 * in the middle of the host/path/query, "/embed/", "/e/", or known video-hosting player domains).
 */
export function isLikelyEmbedPlayerUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    // Never treat direct video/audio files as iframe embeds
    if (isDirectVideoFilenameUrl(rawUrl)) return false;
    const host = parsed.hostname.toLowerCase();
    const full = `${host}${parsed.pathname}${parsed.search}`.toLowerCase();

    // Hyperfocus: URLs with "player" inside host/path/query (e.g. player.site.com, /player/123, ?player=1)
    if (/(^|[./_-])player([./_=?&-]|$)/i.test(full)) return true;
    // Standard embed path patterns
    if (/\/(embed|embeds|e|videoembed|iframe|play|vplayer|jwplayer|watch-embed)\b/i.test(parsed.pathname)) {
      return true;
    }
    if (host.includes('archive.org') && parsed.pathname.includes('/embed/')) return true;
    if (host.includes('mega.nz') && parsed.pathname.includes('/embed/')) return true;
    if (host.includes('ok.ru') && parsed.pathname.includes('videoembed')) return true;
    if (host.includes('vk.com') && parsed.pathname.includes('video_ext')) return true;
    if (KNOWN_PLAYER_HOST_RE.test(host) && !/\.(jpg|jpeg|png|webp|gif|svg)$/i.test(parsed.pathname)) {
      return /embed|\/e\/|\/v\/|video|watch|player|file|d\//i.test(parsed.pathname + parsed.search);
    }
    return false;
  } catch {
    return false;
  }
}

export function isEmbedOnlyVideoProvider(provider: VideoLinkProvider): boolean {
  return EMBED_ONLY_PROVIDERS.has(provider);
}

export function isEmbedOnlyUrl(rawUrl: string): boolean {
  const info = detectVideoLink(rawUrl);
  return Boolean(info && isEmbedOnlyVideoProvider(info.provider));
}

const POST_MESSAGE_CONTROLLABLE_PROVIDERS = new Set<VideoLinkProvider>([
  'youtube',
  'vimeo',
  'dailymotion',
  'tiktok',
]);

export function supportsEmbedPostMessage(provider?: VideoLinkProvider | null): boolean {
  return Boolean(provider && POST_MESSAGE_CONTROLLABLE_PROVIDERS.has(provider));
}

function getSafeBrowserOrigin(): string | null {
  try {
    if (typeof window !== 'undefined' && window.location?.origin) {
      const origin = window.location.origin;
      if (/^https?:\/\//i.test(origin)) return origin;
    }
  } catch {
    return null;
  }
  return null;
}

export function getEmbedCropScaleClass(provider?: VideoLinkProvider | null): string {
  switch (provider) {
    case 'youtube':
      return 'scale-[1.16]';
    case 'tiktok':
      return 'scale-[1.16]';
    case 'instagram':
      return 'scale-[1.12]';
    case 'dailymotion':
      return 'scale-[1.14]';
    case 'facebook':
    case 'streamable':
      return 'scale-[1.08]';
    case 'vimeo':
    case 'wistia':
    case 'twitch':
      return 'scale-[1.10]';
    case 'gdrive':
      return 'scale-[1.02]';
    case 'player':
      return 'scale-100';
    default:
      return 'scale-[1.06]';
  }
}

export interface EmbedPlaybackOptions {
  muted?: boolean;
  autoplay?: boolean;
  showControls?: boolean;
}

export function buildYouTubeEmbedUrl(
  videoId: string,
  useNoCookie = false,
  opts?: EmbedPlaybackOptions
): string {
  const startMuted = opts?.muted ?? true;
  const autoplay = opts?.autoplay ?? true;
  const showControls = opts?.showControls ?? false;
  const ytParams = new URLSearchParams({
    rel: '0',
    modestbranding: '1',
    iv_load_policy: '3',
    playsinline: '1',
    controls: showControls ? '1' : '0',
    disablekb: showControls ? '0' : '1',
    fs: '1',
    enablejsapi: '1',
    autoplay: autoplay ? '1' : '0',
    mute: startMuted ? '1' : '0',
  });
  const browserOrigin = getSafeBrowserOrigin();
  if (browserOrigin) {
    ytParams.set('origin', browserOrigin);
    ytParams.set('widget_referrer', browserOrigin);
  }
  const host = useNoCookie ? 'www.youtube-nocookie.com' : 'www.youtube.com';
  return `https://${host}/embed/${videoId}?${ytParams.toString()}`;
}

export function applyEmbedAudioParams(
  embedUrl: string,
  provider: VideoLinkProvider | null | undefined,
  opts?: EmbedPlaybackOptions
): string {
  if (!embedUrl || !provider) return embedUrl;
  const muted = opts?.muted ?? false;
  const autoplay = opts?.autoplay ?? true;
  const showControls = opts?.showControls ?? !supportsEmbedPostMessage(provider);
  try {
    const u = new URL(embedUrl);
    if (provider === 'youtube') {
      u.searchParams.set('mute', muted ? '1' : '0');
      u.searchParams.set('autoplay', autoplay ? '1' : '0');
      u.searchParams.set('controls', showControls ? '1' : '0');
      u.searchParams.set('enablejsapi', '1');
      u.searchParams.set('playsinline', '1');
      return u.toString();
    }
    if (provider === 'vimeo') {
      u.searchParams.set('muted', muted ? '1' : '0');
      u.searchParams.set('autoplay', autoplay ? '1' : '0');
      u.searchParams.set('controls', showControls ? '1' : '0');
      u.searchParams.set('api', '1');
      return u.toString();
    }
    if (provider === 'dailymotion') {
      u.searchParams.set('mute', muted ? '1' : '0');
      u.searchParams.set('autoplay', autoplay ? '1' : '0');
      u.searchParams.set('controls', showControls ? '1' : '0');
      u.searchParams.set('api', 'postMessage');
      return u.toString();
    }
    if (provider === 'tiktok') {
      u.searchParams.set('muted', muted ? '1' : '0');
      u.searchParams.set('autoplay', autoplay ? '1' : '0');
      u.searchParams.set('controls', showControls ? '1' : '0');
      return u.toString();
    }
    if (provider === 'facebook') {
      u.searchParams.set('muted', muted ? 'true' : 'false');
      u.searchParams.set('autoplay', autoplay ? 'true' : 'false');
      u.searchParams.set('controls', 'true');
      return u.toString();
    }
    if (provider === 'streamable') {
      u.searchParams.set('muted', muted ? '1' : '0');
      u.searchParams.set('autoplay', autoplay ? '1' : '0');
      u.searchParams.delete('nocontrols');
      return u.toString();
    }
    if (provider === 'wistia') {
      u.searchParams.set('muted', muted ? 'true' : 'false');
      u.searchParams.set('autoPlay', autoplay ? 'true' : 'false');
      u.searchParams.set('playbar', 'true');
      u.searchParams.set('volumeControl', 'true');
      u.searchParams.set('controlsVisibleOnLoad', 'true');
      return u.toString();
    }
    if (provider === 'twitch') {
      u.searchParams.set('muted', muted ? 'true' : 'false');
      u.searchParams.set('autoplay', autoplay ? 'true' : 'false');
      u.searchParams.set('controls', 'true');
      return u.toString();
    }
    return embedUrl;
  } catch {
    return embedUrl;
  }
}

export function getYouTubeId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) =>
        ['embed', 'shorts', 'live', 'v'].includes(p.toLowerCase())
      );
      if (markerIdx !== -1 && parts[markerIdx + 1]) {
        const candidate = parts[markerIdx + 1];
        if (/^[a-zA-Z0-9_-]{11}$/.test(candidate)) return candidate;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function getVimeoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('vimeo.com')) return null;
    const match = parsed.pathname.match(/\/(?:video\/)?(\d{6,12})/);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

function getVimeoHash(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const hParam = parsed.searchParams.get('h');
    if (hParam && /^[a-zA-Z0-9]{6,20}$/.test(hParam)) return hParam;
    const match = parsed.pathname.match(/\/\d{6,12}\/([a-zA-Z0-9]{6,20})/);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

export function getDailymotionId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (host === 'dai.ly') {
      const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9]+$/.test(id) ? id : null;
    }
    if (host.includes('dailymotion.com')) {
      const match = parsed.pathname.match(/\/video\/([a-zA-Z0-9]+)/);
      return match?.[1] || null;
    }
  } catch {
    return null;
  }
  return null;
}

export function getGoogleDriveFileId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (
      !host.includes('drive.google.com') &&
      host !== 'drive.usercontent.google.com' &&
      !host.includes('docs.google.com')
    ) {
      return null;
    }
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (fileMatch?.[1]) return fileMatch[1];
    const idParam = parsed.searchParams.get('id');
    return idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam) ? idParam : null;
  } catch {
    return null;
  }
}

export function getGoogleDriveResourceKey(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const rk = parsed.searchParams.get('resourcekey') || parsed.searchParams.get('resourceKey');
    return rk && /^[a-zA-Z0-9_-]{4,80}$/.test(rk) ? rk : null;
  } catch {
    return null;
  }
}

export function getTikTokVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('tiktok.com')) return null;
    const match = parsed.pathname.match(/\/(?:video|embed\/v2|player\/v1)\/(\d{10,25})/);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

export function getInstagramMedia(rawUrl: string): { kind: 'reel' | 'p' | 'tv'; id: string } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('instagram.com')) return null;
    const match = parsed.pathname.match(/\/(reels?|p|tv)\/([a-zA-Z0-9_-]{5,30})/);
    if (!match) return null;
    const kind = match[1].startsWith('reel') ? 'reel' : (match[1] as 'p' | 'tv');
    return { kind, id: match[2] };
  } catch {
    return null;
  }
}

export function isFacebookVideoUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (host === 'fb.watch' || host.endsWith('.fb.watch')) return true;
    if (host.includes('facebook.com')) {
      return (
        /\/(videos|reel|watch)\b/i.test(parsed.pathname) ||
        Boolean(parsed.searchParams.get('v')) ||
        parsed.pathname.includes('/plugins/video.php')
      );
    }
    return false;
  } catch {
    return false;
  }
}

export function getStreamableId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (!parsed.hostname.toLowerCase().includes('streamable.com')) return null;
    const match = parsed.pathname.match(/\/(?:e\/|o\/)?([a-zA-Z0-9]{4,16})\/?$/);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

export function getWistiaId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('wistia.com') && !host.includes('wistia.net')) return null;
    const match = parsed.pathname.match(/\/(?:medias|embed\/iframe)\/([a-zA-Z0-9]{6,16})/);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

export function getTwitchVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (!parsed.hostname.toLowerCase().includes('twitch.tv')) return null;
    const match = parsed.pathname.match(/\/videos\/(\d{6,15})/);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

function normalizeDropboxDirectUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('dropbox.com') && host !== 'dl.dropboxusercontent.com') return rawUrl.trim();
    if (host === 'www.dropbox.com' || host === 'dropbox.com' || host === 'dl.dropbox.com') {
      parsed.hostname = 'dl.dropboxusercontent.com';
    }
    parsed.searchParams.set('raw', '1');
    parsed.searchParams.delete('dl');
    return parsed.toString();
  } catch {
    return rawUrl.trim();
  }
}

function normalizeGitHubRawVideoUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname.toLowerCase() !== 'github.com') return null;
    const match = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+\.(?:mp4|webm|ogg|ogv|mov|m4v|mkv|avi|flv|3gp|ts|mp3|wav|m4a|aac|flac))$/i);
    if (!match) return null;
    return `https://raw.githubusercontent.com/${match[1]}/${match[2]}/${match[3]}`;
  } catch {
    return null;
  }
}

function normalizeGitLabRawVideoUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname.toLowerCase() !== 'gitlab.com') return null;
    if (!/\/-\/blob\/.+\.(?:mp4|webm|ogg|ogv|mov|m4v|mkv|avi|flv|3gp|ts|mp3|wav|m4a|aac|flac)$/i.test(parsed.pathname)) {
      return null;
    }
    parsed.pathname = parsed.pathname.replace('/-/blob/', '/-/raw/');
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeOneDriveDirectUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    const isOneDrive =
      host === 'onedrive.live.com' ||
      host.endsWith('.sharepoint.com') ||
      host === '1drv.ms';
    if (!isOneDrive) return null;
    if (host.endsWith('.sharepoint.com') && /\/:(?:v|u):\/[a-z]\//i.test(parsed.pathname)) {
      parsed.searchParams.set('download', '1');
      return parsed.toString();
    }
    if (host === 'onedrive.live.com' && (parsed.pathname.includes('/embed') || parsed.pathname.includes('/download'))) {
      parsed.pathname = parsed.pathname.replace('/embed', '/download');
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function buildCloudinaryVideoPoster(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (!parsed.hostname.toLowerCase().includes('res.cloudinary.com')) return null;
    if (!parsed.pathname.includes('/video/upload/')) return null;
    const replacedPath = parsed.pathname.replace(/\.(mp4|webm|mov|m4v|ogv|ogg)$/i, '.jpg');
    const [prefix, rest] = replacedPath.split('/video/upload/');
    if (!rest) return null;
    parsed.pathname = `${prefix}/video/upload/so_1,w_1280,h_720,c_fill,q_auto/${rest.replace(/^\/+/, '')}`;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isValidAnyMediaLink(rawUrl: string): boolean {
  const trimmed = extractUrlFromEmbedSnippet(rawUrl);
  if (!trimmed) return false;
  if (trimmed.startsWith('data:video/') || trimmed.startsWith('data:audio/')) {
    return trimmed.length < 18_000_000;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function detectVideoLink(rawUrl: string): VideoLinkInfo | null {
  const trimmed = extractUrlFromEmbedSnippet(rawUrl);
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

  const host = parsed.hostname.toLowerCase();

  // YouTube / Shorts / Live (use standard youtube.com/embed for smoother session playback)
  const ytId = getYouTubeId(trimmed);
  if (ytId) {
    return {
      provider: 'youtube',
      label: 'YouTube',
      normalizedUrl: trimmed,
      embedUrl: buildYouTubeEmbedUrl(ytId, false),
      directStreamUrl: null,
      autoPosterUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      videoId: ytId,
    };
  }

  // Vimeo (hide title, byline, portrait, badge, sidedock, controls & tracking; start muted for reliable autoplay)
  const vimeoId = getVimeoId(trimmed);
  if (vimeoId) {
    const vimeoParams = new URLSearchParams({
      title: '0',
      byline: '0',
      portrait: '0',
      badge: '0',
      controls: '0',
      dnt: '1',
      autoplay: '1',
      muted: '1',
      playsinline: '1',
      api: '1',
      autopause: '0',
      pip: '0',
      sidedock: '0',
    });
    const vimeoHash = getVimeoHash(trimmed);
    if (vimeoHash) {
      vimeoParams.set('h', vimeoHash);
    }
    return {
      provider: 'vimeo',
      label: 'Vimeo',
      normalizedUrl: trimmed,
      embedUrl: `https://player.vimeo.com/video/${vimeoId}?${vimeoParams.toString()}`,
      directStreamUrl: null,
      autoPosterUrl: null,
      videoId: vimeoId,
    };
  }

  // Dailymotion (hide logo, start-screen info, sharing, queue, endscreen & controls; start muted for reliable autoplay)
  const dmId = getDailymotionId(trimmed);
  if (dmId) {
    return {
      provider: 'dailymotion',
      label: 'Dailymotion',
      normalizedUrl: trimmed,
      embedUrl: `https://www.dailymotion.com/embed/video/${dmId}?ui-logo=0&ui-start-screen-info=0&ui-theme=dark&sharing-enable=0&controls=0&autoplay=1&mute=1&queue-enable=0&endscreen-enable=0&api=postMessage`,
      directStreamUrl: null,
      autoPosterUrl: `https://www.dailymotion.com/thumbnail/video/${dmId}`,
      videoId: dmId,
    };
  }

  // Google Drive (minimal chrome, preserve resourcekey for unlisted/older shared files)
  const driveId = getGoogleDriveFileId(trimmed);
  if (driveId) {
    const rk = getGoogleDriveResourceKey(trimmed);
    const embedParams = new URLSearchParams({ rm: 'minimal' });
    if (rk) embedParams.set('resourcekey', rk);
    return {
      provider: 'gdrive',
      label: 'Google Drive',
      normalizedUrl: trimmed,
      embedUrl: `https://drive.google.com/file/d/${driveId}/preview?${embedParams.toString()}`,
      directStreamUrl: null,
      autoPosterUrl: null,
      videoId: driveId,
    };
  }

  // TikTok (strip native controls, captions, music info, description & watermark UI; start muted for autoplay)
  const tiktokId = getTikTokVideoId(trimmed);
  if (tiktokId) {
    return {
      provider: 'tiktok',
      label: 'TikTok',
      normalizedUrl: trimmed,
      embedUrl: `https://www.tiktok.com/player/v1/${tiktokId}?autoplay=1&muted=1&controls=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0&play_button=0&fullscreen_button=0&volume_control=0&progress_bar=0&timestamp=0`,
      directStreamUrl: null,
      autoPosterUrl: null,
      videoId: tiktokId,
    };
  }

  // Instagram Reels / Post / IGTV (clean embed without caption chrome)
  const igMedia = getInstagramMedia(trimmed);
  if (igMedia) {
    return {
      provider: 'instagram',
      label: 'Instagram',
      normalizedUrl: trimmed,
      embedUrl: `https://www.instagram.com/${igMedia.kind}/${igMedia.id}/embed/`,
      directStreamUrl: null,
      autoPosterUrl: null,
      videoId: igMedia.id,
    };
  }

  // Facebook Video / Watch / Reel (keep controls enabled so users can always play & unmute audio)
  if (isFacebookVideoUrl(trimmed)) {
    return {
      provider: 'facebook',
      label: 'Facebook',
      normalizedUrl: trimmed,
      embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(trimmed)}&show_text=false&autoplay=true&muted=false&controls=true`,
      directStreamUrl: null,
      autoPosterUrl: null,
      videoId: null,
    };
  }

  // Streamable (keep controls enabled so audio & scrubbing always work)
  const streamableId = getStreamableId(trimmed);
  if (streamableId) {
    return {
      provider: 'streamable',
      label: 'Streamable',
      normalizedUrl: trimmed,
      embedUrl: `https://streamable.com/e/${streamableId}?autoplay=1&muted=0`,
      directStreamUrl: null,
      autoPosterUrl: null,
      videoId: streamableId,
    };
  }

  // Wistia (keep playbar & volume enabled so audio & seeking always work)
  const wistiaId = getWistiaId(trimmed);
  if (wistiaId) {
    return {
      provider: 'wistia',
      label: 'Wistia',
      normalizedUrl: trimmed,
      embedUrl: `https://fast.wistia.net/embed/iframe/${wistiaId}?autoPlay=true&muted=false&controlsVisibleOnLoad=true&playbar=true&settingsControl=true&smallPlayButton=true&fullscreenButton=true&volumeControl=true&videoFoam=false&playerColor=00ff66`,
      directStreamUrl: null,
      autoPosterUrl: null,
      videoId: wistiaId,
    };
  }

  // Twitch VOD (keep controls enabled so audio & seeking always work)
  const twitchId = getTwitchVideoId(trimmed);
  if (twitchId) {
    const parentHost =
      typeof window !== 'undefined' && window.location.hostname
        ? window.location.hostname
        : 'localhost';
    return {
      provider: 'twitch',
      label: 'Twitch',
      normalizedUrl: trimmed,
      embedUrl: `https://player.twitch.tv/?video=${twitchId}&parent=${encodeURIComponent(parentHost)}&autoplay=true&muted=false&controls=true`,
      directStreamUrl: null,
      autoPosterUrl: null,
      videoId: twitchId,
    };
  }

  // Dropbox
  if (host.includes('dropbox.com') || host === 'dl.dropboxusercontent.com') {
    const direct = normalizeDropboxDirectUrl(trimmed);
    return {
      provider: 'dropbox',
      label: 'Dropbox',
      normalizedUrl: direct,
      embedUrl: null,
      directStreamUrl: direct,
      autoPosterUrl: null,
      videoId: null,
    };
  }

  // Pixeldrain direct file stream
  if (host === 'pixeldrain.com' || host.endsWith('.pixeldrain.com')) {
    const pdMatch = parsed.pathname.match(/^\/(?:u|api\/file)\/([a-zA-Z0-9_-]+)/);
    if (pdMatch?.[1]) {
      const direct = `https://pixeldrain.com/api/file/${pdMatch[1]}`;
      return {
        provider: 'direct',
        label: 'Pixeldrain',
        normalizedUrl: direct,
        embedUrl: null,
        directStreamUrl: direct,
        autoPosterUrl: `https://pixeldrain.com/api/file/${pdMatch[1]}/thumbnail`,
        videoId: pdMatch[1],
      };
    }
  }

  // GitHub blob video -> raw CDN stream
  const ghRaw = normalizeGitHubRawVideoUrl(trimmed);
  if (ghRaw) {
    return {
      provider: 'direct',
      label: 'GitHub Video',
      normalizedUrl: ghRaw,
      embedUrl: null,
      directStreamUrl: ghRaw,
      autoPosterUrl: null,
      videoId: null,
    };
  }

  // GitLab blob video -> raw CDN stream
  const glRaw = normalizeGitLabRawVideoUrl(trimmed);
  if (glRaw) {
    return {
      provider: 'direct',
      label: 'GitLab Video',
      normalizedUrl: glRaw,
      embedUrl: null,
      directStreamUrl: glRaw,
      autoPosterUrl: null,
      videoId: null,
    };
  }

  // OneDrive / SharePoint shared video -> direct download stream
  const oneDriveDirect = normalizeOneDriveDirectUrl(trimmed);
  if (oneDriveDirect) {
    return {
      provider: 'direct',
      label: 'OneDrive Video',
      normalizedUrl: oneDriveDirect,
      embedUrl: null,
      directStreamUrl: oneDriveDirect,
      autoPosterUrl: null,
      videoId: null,
    };
  }

  // MEGA public file link -> embed player
  if (host === 'mega.nz' || host.endsWith('.mega.nz')) {
    const megaMatch = parsed.pathname.match(/^\/(?:file|embed)\/([a-zA-Z0-9_-]+)/);
    if (megaMatch?.[1]) {
      const embedUrl = `https://mega.nz/embed/${megaMatch[1]}${parsed.hash || ''}`;
      return {
        provider: 'player',
        label: 'MEGA Player',
        normalizedUrl: trimmed,
        embedUrl,
        directStreamUrl: null,
        autoPosterUrl: null,
        videoId: megaMatch[1],
      };
    }
  }

  // Streamtape share link -> embed player
  if (host.includes('streamtape.')) {
    const stMatch = parsed.pathname.match(/^\/(?:v|e)\/([a-zA-Z0-9_-]+)/);
    if (stMatch?.[1]) {
      const embedUrl = `https://streamtape.com/e/${stMatch[1]}/`;
      return {
        provider: 'player',
        label: 'Streamtape',
        normalizedUrl: trimmed,
        embedUrl,
        directStreamUrl: null,
        autoPosterUrl: null,
        videoId: stMatch[1],
      };
    }
  }

  // Cloudinary
  if (host.includes('res.cloudinary.com')) {
    return {
      provider: 'cloudinary',
      label: 'Cloudinary',
      normalizedUrl: trimmed,
      embedUrl: null,
      directStreamUrl: trimmed,
      autoPosterUrl: buildCloudinaryVideoPoster(trimmed),
      videoId: null,
    };
  }

  // Direct video/audio files from any host (Archive.org, CDN, S3, Firebase Storage, BunnyCDN, HLS .m3u8, query-param filenames, etc.)
  if (isDirectVideoFilenameUrl(trimmed)) {
    return {
      provider: 'direct',
      label: host.replace(/^www\./, '').slice(0, 38) || 'Direct Video',
      normalizedUrl: trimmed,
      embedUrl: null,
      directStreamUrl: trimmed,
      autoPosterUrl: null,
      videoId: null,
    };
  }

  // Generic embedded player links (URLs containing "player", "/embed/", "/e/", or known video hosts)
  if (isLikelyEmbedPlayerUrl(trimmed)) {
    return {
      provider: 'player',
      label: host.replace(/^www\./, '').slice(0, 38) || 'Web Player',
      normalizedUrl: trimmed,
      embedUrl: trimmed,
      directStreamUrl: null,
      autoPosterUrl: null,
      videoId: null,
    };
  }

  // Any other valid HTTPS/HTTP media link (kept verbatim — NEVER swapped to YouTube!)
  return {
    provider: 'external',
    label: host.replace(/^www\./, '').slice(0, 38) || 'External Link',
    normalizedUrl: trimmed,
    embedUrl: null,
    directStreamUrl: null,
    autoPosterUrl: null,
    videoId: null,
  };
}

export function getDirectDownloadUrl(rawUrl: string): string | null {
  const info = detectVideoLink(rawUrl);
  if (!info) return null;
  if (isEmbedOnlyVideoProvider(info.provider)) {
    return null;
  }
  if (info.provider === 'gdrive' && info.videoId) {
    const rk = getGoogleDriveResourceKey(rawUrl);
    const params = new URLSearchParams({ export: 'download', id: info.videoId });
    if (rk) params.set('resourcekey', rk);
    return `https://drive.google.com/uc?${params.toString()}`;
  }
  if (info.provider === 'dropbox') {
    try {
      const parsed = new URL(info.normalizedUrl);
      parsed.searchParams.delete('raw');
      parsed.searchParams.set('dl', '1');
      return parsed.toString();
    } catch {
      return info.normalizedUrl;
    }
  }
  return info.directStreamUrl || info.normalizedUrl;
}

export function inferMediaExtension(rawUrl: string, fallback = '.mp4'): string {
  const cleaned = rawUrl.split('?')[0].split('#')[0].toLowerCase();
  const match = cleaned.match(/\.(mp4|webm|mov|m4v|mkv|avi|flv|wmv|3gp|ts|mpd|ogv|ogg|mp3|wav|aac|m4a|flac)$/);
  return match ? `.${match[1]}` : fallback;
}

export function buildImageProxyUrl(rawUrl: string, referer?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/api/') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  const params = new URLSearchParams({ url: trimmed });
  if (referer && /^https?:\/\//i.test(referer)) {
    params.set('referer', referer);
  }
  return `/api/media/image-proxy?${params.toString()}`;
}

function loadImg(src: string, crossOrigin?: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new window.Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Generates an authentic cinematic video-style wallpaper (16:9 or 9:16) with:
 * - auto-resolved backdrop/frame (or sleek dark green film-grade canvas)
 * - film letterbox vignette & subtle play emblem
 * - quality badge + duration chip + source provider label
 * - baked-in official PK All transparent logo watermark
 */
export async function generateVideoWallpaperDataUrl(params: {
  title: string;
  badge?: string;
  duration?: string;
  providerLabel?: string;
  baseImageUrl?: string | null;
  vertical?: boolean;
}): Promise<string> {
  const width = params.vertical ? 720 : 1280;
  const height = params.vertical ? 1280 : 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return params.baseImageUrl || '';

  // Base cinematic dark gradient background
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#072214');
  bg.addColorStop(0.55, '#06110C');
  bg.addColorStop(1, '#040705');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle emerald studio glow
  const glow = ctx.createRadialGradient(
    width * 0.72,
    height * 0.25,
    20,
    width * 0.72,
    height * 0.25,
    Math.max(width, height) * 0.58
  );
  glow.addColorStop(0, 'rgba(0, 255, 102, 0.22)');
  glow.addColorStop(1, 'rgba(0, 255, 102, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Draw optional base frame / video poster preserving aspect ratio
  if (params.baseImageUrl) {
    const isDataOrLocal =
      params.baseImageUrl.startsWith('data:') ||
      params.baseImageUrl.startsWith('blob:') ||
      params.baseImageUrl.startsWith('/');
    let baseImg = await loadImg(
      params.baseImageUrl,
      isDataOrLocal ? undefined : 'anonymous'
    );
    // Retry via SSRF-safe server image proxy when third-party poster blocks CORS or hotlinking
    if (!baseImg && /^https?:\/\//i.test(params.baseImageUrl)) {
      const proxied = buildImageProxyUrl(params.baseImageUrl);
      baseImg = await loadImg(proxied, 'anonymous');
    }
    if (baseImg && baseImg.naturalWidth > 0) {
      const imgRatio = baseImg.naturalWidth / baseImg.naturalHeight;
      const frameRatio = width / height;
      let drawW = width;
      let drawH = height;
      let offX = 0;
      let offY = 0;
      if (imgRatio > frameRatio) {
        drawW = height * imgRatio;
        offX = (width - drawW) / 2;
      } else {
        drawH = width / imgRatio;
        offY = (height - drawH) / 2;
      }
      ctx.drawImage(baseImg, offX, offY, drawW, drawH);
    }
  } else {
    // Subtle cinema scanlines / film frame bars so it unmistakably looks like a video wallpaper
    ctx.strokeStyle = 'rgba(0, 255, 102, 0.08)';
    ctx.lineWidth = 1;
    const step = params.vertical ? 34 : 28;
    for (let y = 0; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }

  // Cinematic dark bottom vignette
  const vig = ctx.createLinearGradient(0, height * 0.42, 0, height);
  vig.addColorStop(0, 'rgba(5, 8, 6, 0.08)');
  vig.addColorStop(0.65, 'rgba(5, 8, 6, 0.55)');
  vig.addColorStop(1, 'rgba(5, 8, 6, 0.92)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // Subtle top vignette
  const topVig = ctx.createLinearGradient(0, 0, 0, height * 0.24);
  topVig.addColorStop(0, 'rgba(5, 8, 6, 0.72)');
  topVig.addColorStop(1, 'rgba(5, 8, 6, 0)');
  ctx.fillStyle = topVig;
  ctx.fillRect(0, 0, width, height * 0.24);

  // Center frosted video Play button silhouette
  const cx = width / 2;
  const cy = height * 0.46;
  const r = params.vertical ? 58 : 52;
  ctx.save();
  ctx.fillStyle = 'rgba(5, 8, 6, 0.62)';
  ctx.strokeStyle = 'rgba(0, 255, 102, 0.75)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#00FF66';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.26, cy - r * 0.36);
  ctx.lineTo(cx + r * 0.42, cy);
  ctx.lineTo(cx - r * 0.26, cy + r * 0.36);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const pad = Math.round(Math.min(width, height) * 0.042);

  // Top-left video quality badge
  const badgeText = (params.badge || 'HD').toUpperCase().slice(0, 18);
  ctx.save();
  ctx.font = `800 ${params.vertical ? 20 : 18}px Outfit, system-ui, sans-serif`;
  const bw = ctx.measureText(badgeText).width + 26;
  ctx.fillStyle = 'rgba(0, 255, 102, 0.92)';
  ctx.beginPath();
  ctx.roundRect(pad, pad, bw, 36, 10);
  ctx.fill();
  ctx.fillStyle = '#050806';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, pad + 13, pad + 19);
  ctx.restore();

  // Bottom-right duration chip
  const durText = (params.duration || '02:30').slice(0, 12);
  ctx.save();
  ctx.font = `700 ${params.vertical ? 20 : 18}px "JetBrains Mono", monospace`;
  const dw = ctx.measureText(durText).width + 24;
  ctx.fillStyle = 'rgba(5, 8, 6, 0.85)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(width - pad - dw, height - pad - 38, dw, 38, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.fillText(durText, width - pad - dw + 12, height - pad - 18);
  ctx.restore();

  // Bottom-left title + clean PK All Official branding (never stamp third-party source names)
  const maxTitleWidth = width - pad * 2 - dw - 24;
  const cleanTitle = (params.title || 'PK All Video').trim();
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  const titleFontSize = params.vertical ? 34 : 38;
  ctx.font = `800 ${titleFontSize}px Outfit, system-ui, sans-serif`;
  let displayTitle = cleanTitle;
  while (displayTitle.length > 10 && ctx.measureText(displayTitle).width > maxTitleWidth) {
    displayTitle = `${displayTitle.slice(0, -2)}…`;
  }
  ctx.fillText(displayTitle, pad, height - pad - 38);

  const subText = params.vertical ? 'PK All Official Reel' : 'PK All Official Video';
  ctx.fillStyle = '#00FF66';
  ctx.font = `700 ${params.vertical ? 18 : 17}px Outfit, system-ui, sans-serif`;
  ctx.fillText(subText, pad, height - pad - 10);
  ctx.restore();

  // Top-right transparent official PK All watermark logo
  const wmImg = await loadImg(PK_TRANSPARENT_WATERMARK_SVG);
  if (wmImg && wmImg.naturalWidth > 0) {
    const logoSize = params.vertical ? 64 : 68;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 10;
    ctx.globalAlpha = 0.95;
    ctx.drawImage(wmImg, width - logoSize - pad, pad, logoSize, logoSize);
    ctx.restore();
  }

  // Thin progress bar along bottom edge for authentic video wallpaper feel
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(0, height - 6, width, 6);
  ctx.fillStyle = '#00FF66';
  ctx.fillRect(0, height - 6, width * 0.34, 6);

  return canvas.toDataURL('image/jpeg', 0.9);
}

/**
 * Captures a real HD video frame directly from a playable MP4/WebM/HLS (.m3u8) URL.
 * Tries the direct URL first, then automatically falls back to /api/media/stream-proxy
 * so CORS or hotlink-protected video CDNs still yield a real frame for wallpapers/posters.
 */
export async function captureVideoFrameDataUrl(
  videoUrl: string,
  options?: { isHls?: boolean; referer?: string; timeoutMs?: number }
): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const clean = (videoUrl || '').trim();
  if (!/^https?:\/\//i.test(clean) && !clean.startsWith('/api/')) return null;

  const isHls =
    Boolean(options?.isHls) || /\.m3u8(\?.*)?$/i.test(clean);
  const timeoutMs = options?.timeoutMs ?? 12_000;

  const buildProxy = (url: string) => {
    const params = new URLSearchParams({ url });
    if (options?.referer && /^https?:\/\//i.test(options.referer)) {
      params.set('referer', options.referer);
    }
    return `/api/media/stream-proxy?${params.toString()}`;
  };

  const candidates = clean.startsWith('/api/')
    ? [clean]
    : [clean, buildProxy(clean)];

  const attemptCapture = async (src: string): Promise<string | null> => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.style.position = 'fixed';
    video.style.left = '-9999px';
    video.style.top = '-9999px';
    video.style.width = '320px';
    video.style.height = '180px';
    video.style.opacity = '0';
    video.style.pointerEvents = 'none';
    document.body.appendChild(video);

    let hlsInstance: { destroy: () => void } | null = null;
    let settled = false;

    const cleanup = () => {
      try {
        if (hlsInstance) {
          hlsInstance.destroy();
          hlsInstance = null;
        }
      } catch {
        // Ignore cleanup errors
      }
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore cleanup errors
      }
      if (video.parentNode) {
        video.parentNode.removeChild(video);
      }
    };

    return new Promise<string | null>((resolve) => {
      const done = (value: string | null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        cleanup();
        resolve(value);
      };

      const timer = window.setTimeout(() => done(null), timeoutMs);

      const drawFrame = (): string | null => {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) return null;
        const targetW = 1280;
        const targetH = Math.max(2, Math.round((targetW * vh) / vw));
        const maxH = 1280;
        const canvas = document.createElement('canvas');
        if (targetH > maxH) {
          canvas.height = maxH;
          canvas.width = Math.max(2, Math.round((maxH * vw) / vh));
        } else {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          // Sample pixels to avoid saving a completely black frame
          const sample = ctx.getImageData(
            Math.floor(canvas.width * 0.25),
            Math.floor(canvas.height * 0.25),
            Math.min(24, canvas.width),
            Math.min(24, canvas.height)
          ).data;
          let brightness = 0;
          const pixels = sample.length / 4;
          for (let i = 0; i < sample.length; i += 4) {
            brightness += sample[i] + sample[i + 1] + sample[i + 2];
          }
          const avg = pixels > 0 ? brightness / (pixels * 3) : 0;
          if (avg < 3 && video.currentTime < 1.2) {
            return null;
          }
          return canvas.toDataURL('image/jpeg', 0.86);
        } catch {
          // Tainted canvas (CORS blocked)
          return null;
        }
      };

      const handleSeeked = () => {
        const frame = drawFrame();
        if (frame) {
          done(frame);
          return;
        }
        // Retry slightly further into the video if initial frame was black
        if (Number.isFinite(video.duration) && video.duration > 6 && video.currentTime < 4) {
          video.addEventListener(
            'seeked',
            () => {
              done(drawFrame());
            },
            { once: true }
          );
          try {
            video.currentTime = Math.min(4.5, video.duration * 0.2);
          } catch {
            done(null);
          }
        } else {
          done(null);
        }
      };

      video.addEventListener(
        'loadeddata',
        () => {
          const d = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
          if (d > 1.2) {
            video.addEventListener('seeked', handleSeeked, { once: true });
            try {
              video.currentTime = Math.min(2.5, Math.max(0.6, d * 0.1));
            } catch {
              done(drawFrame());
            }
          } else {
            done(drawFrame());
          }
        },
        { once: true }
      );

      video.addEventListener('error', () => done(null), { once: true });

      if (isHls) {
        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = src;
        } else {
          void import('hls.js')
            .then(({ default: Hls }) => {
              if (settled) return;
              if (!Hls.isSupported()) {
                done(null);
                return;
              }
              const hls = new Hls({ enableWorker: true, maxBufferLength: 6 });
              hlsInstance = hls;
              hls.on(Hls.Events.ERROR, (_evt, data) => {
                if (data.fatal) done(null);
              });
              hls.loadSource(src);
              hls.attachMedia(video);
            })
            .catch(() => done(null));
        }
      } else {
        video.src = src;
      }
    });
  };

  for (const candidate of candidates) {
    const frame = await attemptCapture(candidate);
    if (frame) return frame;
  }
  return null;
}

