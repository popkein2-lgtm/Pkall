import { useEffect, useRef, useState } from 'react';
import {
  CornersIn,
  CornersOut,
  DownloadSimple,
  FastForward,
  Gear,
  LinkSimple,
  ListPlus,
  Pause,
  PictureInPicture,
  Play,
  Rewind,
  ShareNetwork,
  SpeakerHigh,
  SpeakerSlash,
  X,
} from '@phosphor-icons/react';
import { PK_TRANSPARENT_WATERMARK_SVG } from './PkAiLogo.tsx';
import { PK_OUTRO_WATERMARK_VIDEO } from '../utils/brandAssets.ts';
import {
  isGenericPlaceholderThumbnail,
  resolveOriginalVideoMedia,
} from '../utils/originalVideoCatalog.ts';
import { buildCloudinaryQualityUrl } from '../utils/watchBot.ts';
import { downloadWatermarkedMedia } from '../utils/watermark.ts';
import Hls from 'hls.js';
import {
  applyEmbedAudioParams,
  buildImageProxyUrl,
  buildYouTubeEmbedUrl,
  detectVideoLink,
  extractUrlFromEmbedSnippet,
  getEmbedCropScaleClass,
  isDirectVideoFilenameUrl,
  needsLiveTranscodeByExtension,
  senseMediaSource,
  supportsEmbedPostMessage,
  type VideoLinkProvider,
} from '../utils/videoLinks.ts';

const STREAM_STORAGE_KEY = 'pkall-movie-streams-v1';

function validateHttpsStreamUrl(rawUrl: string): string | null {
  try {
    const extracted = extractUrlFromEmbedSnippet(rawUrl);
    if (!extracted) return null;
    const parsed = new URL(extracted.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function readStoredStreams(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STREAM_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

const PLAYER_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const QUALITY_OPTIONS = ['Auto', '4K', '1080p', '720p', '480p', '360p'] as const;
const VIDEO_SETTINGS_KEY = 'pkall-video-settings-v1';

type VideoQualityPref = (typeof QUALITY_OPTIONS)[number];
type VideoFitMode = 'cover' | 'contain';

interface StoredVideoSettings {
  quality: VideoQualityPref;
  fitMode: VideoFitMode;
  loop: boolean;
  autoplayNext: boolean;
  captions: boolean;
  dataSaver: boolean;
}

const DEFAULT_VIDEO_SETTINGS: StoredVideoSettings = {
  quality: 'Auto',
  fitMode: 'cover',
  loop: false,
  autoplayNext: true,
  captions: false,
  dataSaver: false,
};

function readVideoSettings(): StoredVideoSettings {
  try {
    const raw = window.localStorage.getItem(VIDEO_SETTINGS_KEY);
    if (!raw) return DEFAULT_VIDEO_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<StoredVideoSettings>;
    return {
      quality: QUALITY_OPTIONS.includes(parsed.quality as VideoQualityPref)
        ? (parsed.quality as VideoQualityPref)
        : 'Auto',
      fitMode: parsed.fitMode === 'contain' ? 'contain' : 'cover',
      loop: Boolean(parsed.loop),
      autoplayNext: true, // Always locked ON
      captions: Boolean(parsed.captions),
      dataSaver: Boolean(parsed.dataSaver),
    };
  } catch {
    return DEFAULT_VIDEO_SETTINGS;
  }
}

interface WatermarkPlayerProps {
  mediaId?: string;
  title: string;
  subtitle?: string;
  subtitleAvatar?: string;
  thumbnailUrl: string;
  mediaUrl?: string;
  embedUrlOverride?: string;
  streamTypeOverride?: 'direct' | 'embed' | 'hls';
  downloadUrl?: string;
  qualityBadge?: string;
  durationSec?: number;
  isPremium: boolean;
  alwaysWatermark?: boolean;
  autoPlay?: boolean;
  compact?: boolean;
  seekRequest?: { timeSec: number; id: number } | null;
  onTimeSync?: (elapsedSec: number, totalSec: number, playing: boolean) => void;
  onDurationDetected?: (realDurationSec: number) => void;
  onRequestPremium: () => void;
  onShare?: () => void;
  onSaveToPlaylist?: () => void;
  onPlayTracked?: () => void;
  onDownloadTracked?: () => void;
}

export function WatermarkPlayer({
  mediaId,
  title,
  subtitle,
  subtitleAvatar,
  thumbnailUrl,
  mediaUrl,
  embedUrlOverride,
  streamTypeOverride,
  downloadUrl,
  qualityBadge = '1080P',
  durationSec = 0,
  isPremium,
  alwaysWatermark = false,
  autoPlay = false,
  compact = false,
  seekRequest,
  onTimeSync,
  onDurationDetected,
  onRequestPremium,
  onShare,
  onSaveToPlaylist,
  onPlayTracked,
  onDownloadTracked,
}: WatermarkPlayerProps) {
  const mustWatermark = !isPremium || alwaysWatermark;
  const resolvedFallbackPoster = resolveOriginalVideoMedia({
    kind: 'trailer',
    title,
    id: mediaId,
  }).thumbnailUrl;
  const effectivePoster = isGenericPlaceholderThumbnail(thumbnailUrl)
    ? resolvedFallbackPoster
    : thumbnailUrl;
  const [posterLoadFailed, setPosterLoadFailed] = useState(false);
  useEffect(() => {
    setPosterLoadFailed(false);
  }, [effectivePoster]);
  const displayPoster = posterLoadFailed
    ? buildImageProxyUrl(effectivePoster) || resolvedFallbackPoster
    : effectivePoster;
  const streamKey = mediaId || title;
  const playerRootRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [playing, setPlaying] = useState(autoPlay);
  const [centerFlash, setCenterFlash] = useState<'play' | 'pause' | 'rew' | 'fwd' | null>(null);
  const centerFlashTimerRef = useRef<number | null>(null);
  const lastStageTapRef = useRef<{ time: number; side: 'left' | 'center' | 'right' }>({
    time: 0,
    side: 'center',
  });
  const [muted, setMuted] = useState(autoPlay);
  const [minimized, setMinimized] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [videoDurationSec, setVideoDurationSec] = useState(durationSec > 0 ? durationSec : 0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [videoFailed, setVideoFailed] = useState(false);
  const [embedStarted, setEmbedStarted] = useState(autoPlay);
  const [embedReady, setEmbedReady] = useState(false);
  const [embedPlaybackConfirmed, setEmbedPlaybackConfirmed] = useState(false);
  const [embedCheckTimedOut, setEmbedCheckTimedOut] = useState(false);
  const [useNoCookieFallback, setUseNoCookieFallback] = useState(false);
  const [interactUnlocked, setInteractUnlocked] = useState(false);
  const [outroActive, setOutroActive] = useState(false);
  const [downloadFeedback, setDownloadFeedback] = useState('');
  const [streamEditorOpen, setStreamEditorOpen] = useState(false);
  const [customStreamUrl, setCustomStreamUrl] = useState<string>(() => {
    const stored = readStoredStreams();
    return stored[streamKey] || '';
  });
  const [streamInput, setStreamInput] = useState('');
  const [streamError, setStreamError] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [videoSettings, setVideoSettings] = useState<StoredVideoSettings>(() =>
    typeof window !== 'undefined' ? readVideoSettings() : DEFAULT_VIDEO_SETTINGS
  );
  const [settingsNotice, setSettingsNotice] = useState('');
  const [autoResolvedUrl, setAutoResolvedUrl] = useState<{
    source: string;
    embedUrl: string | null;
    directStreamUrl: string | null;
    streamType: 'direct' | 'embed' | 'hls';
    frameBlocked?: boolean;
    refererHint?: string | null;
  } | null>(null);
  const [resolvingStream, setResolvingStream] = useState(false);
  const [webPageOnlyMsg, setWebPageOnlyMsg] = useState('');
  const [useProxyFrame, setUseProxyFrame] = useState(false);
  const [useProxyHls, setUseProxyHls] = useState(false);
  const [useTranscodeStream, setUseTranscodeStream] = useState(false);
  const [useBrowserEmbedFallback, setUseBrowserEmbedFallback] = useState(false);
  const [videoBuffering, setVideoBuffering] = useState(false);
  const [videoNoFrameWarning, setVideoNoFrameWarning] = useState(false);
  const resolvedAttemptedRef = useRef<Set<string>>(new Set());

  const resumeTimeRef = useRef<number | null>(null);
  const wasPlayingRef = useRef<boolean>(false);

  const updateVideoSettings = (patch: Partial<StoredVideoSettings>) => {
    setVideoSettings((prev) => {
      const next = { ...prev, ...patch, autoplayNext: true };
      try {
        window.localStorage.setItem(VIDEO_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    const onFsChange = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as unknown as { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
      if (!fsEl && maximized) {
        // Keep user control smooth when exiting native fullscreen with Esc
        setMaximized(false);
      } else if (fsEl && fsEl === playerRootRef.current) {
        setMaximized(true);
        setMinimized(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, [maximized]);

  const handleToggleFullScreen = async () => {
    const rootEl = playerRootRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    const vidEl = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    const fsEl =
      document.fullscreenElement ||
      (document as unknown as { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
    const docAny = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };

    if (maximized || fsEl) {
      setMaximized(false);
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else if (docAny.webkitExitFullscreen) {
          await docAny.webkitExitFullscreen();
        }
      } catch {
        // CSS exit already handled above
      }
      return;
    }

    setMinimized(false);
    setMaximized(true);
    try {
      if (rootEl?.requestFullscreen) {
        await rootEl.requestFullscreen();
      } else if (rootEl?.webkitRequestFullscreen) {
        await rootEl.webkitRequestFullscreen();
      } else if (vidEl?.webkitEnterFullscreen) {
        vidEl.webkitEnterFullscreen();
      }
    } catch {
      // Fallback CSS fixed full-viewport mode stays active inside iframes
    }
  };

  const handleTogglePiP = async () => {
    const videoEl = videoRef.current;
    if (!videoEl || !('pictureInPictureEnabled' in document)) {
      setSettingsNotice('PiP is available on direct MP4 playback.');
      window.setTimeout(() => setSettingsNotice(''), 2500);
      return;
    }
    try {
      if (document.pictureInPictureElement === videoEl) {
        await document.exitPictureInPicture();
      } else {
        await videoEl.requestPictureInPicture();
      }
    } catch {
      setSettingsNotice('Start video playback first to open PiP.');
      window.setTimeout(() => setSettingsNotice(''), 2500);
    }
  };

  const displayedQualityBadge =
    videoSettings.quality !== 'Auto' ? videoSettings.quality.toUpperCase() : qualityBadge;

  const effectiveMediaUrl = customStreamUrl || mediaUrl;
  const effectiveDetectedDirect = effectiveMediaUrl ? detectVideoLink(effectiveMediaUrl) : null;
  const isEffectiveDirectFile = Boolean(
    (effectiveMediaUrl && isDirectVideoFilenameUrl(effectiveMediaUrl)) ||
      (effectiveDetectedDirect &&
        (effectiveDetectedDirect.provider === 'direct' ||
          effectiveDetectedDirect.provider === 'cloudinary' ||
          effectiveDetectedDirect.provider === 'dropbox'))
  );
  // If the pasted URL itself is a direct video/audio file (.mp4, .webm, .m3u8, etc.), never let a stale embed override hijack it into a black iframe
  const explicitOverrideEmbed =
    !customStreamUrl && !isEffectiveDirectFile && embedUrlOverride
      ? extractUrlFromEmbedSnippet(embedUrlOverride)
      : '';
  const resolveMatchKey = explicitOverrideEmbed || effectiveMediaUrl || '';
  const activeAutoResolved =
    autoResolvedUrl &&
    ((effectiveMediaUrl && autoResolvedUrl.source === effectiveMediaUrl) ||
      (explicitOverrideEmbed && autoResolvedUrl.source === explicitOverrideEmbed))
      ? autoResolvedUrl
      : null;
  const candidateForDetection =
    activeAutoResolved?.embedUrl ||
    activeAutoResolved?.directStreamUrl ||
    explicitOverrideEmbed ||
    effectiveMediaUrl ||
    '';
  const detectedLink = candidateForDetection ? detectVideoLink(candidateForDetection) : null;
  const fallbackDirectEmbedUrl =
    useBrowserEmbedFallback &&
    !isEffectiveDirectFile &&
    effectiveMediaUrl &&
    /^https?:\/\//i.test(effectiveMediaUrl) &&
    !isDirectVideoFilenameUrl(effectiveMediaUrl)
      ? extractUrlFromEmbedSnippet(effectiveMediaUrl)
      : '';
  const embedProvider: VideoLinkProvider | null =
    fallbackDirectEmbedUrl
      ? 'player'
      : isEffectiveDirectFile && !activeAutoResolved?.embedUrl
        ? null
        : activeAutoResolved?.streamType === 'embed' && activeAutoResolved.embedUrl
          ? detectedLink?.embedUrl
            ? detectedLink.provider
            : 'player'
          : explicitOverrideEmbed
            ? detectedLink?.embedUrl
              ? detectedLink.provider
              : 'player'
            : detectedLink?.embedUrl
              ? detectedLink.provider
              : null;
  const canControlEmbed = supportsEmbedPostMessage(embedProvider);
  const isGenericPlayerEmbed = embedProvider === 'player' || embedProvider === 'gdrive';
  const showNativeEmbedControls = !canControlEmbed || interactUnlocked || embedCheckTimedOut;
  const rawEmbedUrl =
    fallbackDirectEmbedUrl
      ? fallbackDirectEmbedUrl
      : embedProvider === 'youtube' && detectedLink?.videoId
        ? buildYouTubeEmbedUrl(detectedLink.videoId, useNoCookieFallback, {
            muted: autoPlay ? muted : false,
            autoplay: true,
            showControls: showNativeEmbedControls,
          })
        : activeAutoResolved?.embedUrl ||
          explicitOverrideEmbed ||
          detectedLink?.embedUrl ||
          null;
  const embedUrl =
    !fallbackDirectEmbedUrl && rawEmbedUrl && embedProvider && embedProvider !== 'youtube'
      ? applyEmbedAudioParams(rawEmbedUrl, embedProvider, {
          muted: canControlEmbed ? (autoPlay ? muted : false) : false,
          autoplay: true,
          showControls: showNativeEmbedControls,
        })
      : rawEmbedUrl;
  const shouldUseFrameProxy =
    !fallbackDirectEmbedUrl &&
    embedProvider === 'player' &&
    Boolean(embedUrl && !embedUrl.startsWith('/api/')) &&
    (useProxyFrame || Boolean(activeAutoResolved?.frameBlocked));
  const iframeSrc = embedUrl
    ? shouldUseFrameProxy
      ? `/api/media/frame-proxy?url=${encodeURIComponent(embedUrl)}&autoplay=${embedStarted ? '1' : '0'}&unmute=${muted ? '0' : '1'}`
      : embedUrl
    : null;
  const shieldActive = canControlEmbed && !interactUnlocked && !embedCheckTimedOut;
  const baseDirectVideoSrc =
    activeAutoResolved?.directStreamUrl ||
    detectedLink?.directStreamUrl ||
    (!embedUrl ? effectiveMediaUrl : '');
  const isHlsStream =
    activeAutoResolved?.streamType === 'hls' ||
    streamTypeOverride === 'hls' ||
    Boolean(baseDirectVideoSrc && /\.m3u8(\?.*)?$/i.test(baseDirectVideoSrc));
  const isMixedContentHttp =
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    Boolean(baseDirectVideoSrc && /^http:\/\//i.test(baseDirectVideoSrc));
  const sensedSource = baseDirectVideoSrc
    ? senseMediaSource(baseDirectVideoSrc)
    : effectiveMediaUrl
      ? senseMediaSource(effectiveMediaUrl)
      : null;
  const effectiveRefererHint =
    activeAutoResolved?.refererHint || sensedSource?.refererHint || null;
  const proxyRefererParam =
    effectiveRefererHint && /^https?:\/\//i.test(effectiveRefererHint)
      ? `&referer=${encodeURIComponent(effectiveRefererHint)}`
      : '';
  const needsTranscodeFirst = Boolean(
    baseDirectVideoSrc && needsLiveTranscodeByExtension(baseDirectVideoSrc)
  );
  const preferProxyFirst = Boolean(
    baseDirectVideoSrc &&
      /^https?:\/\//i.test(baseDirectVideoSrc) &&
      sensedSource?.preferProxy
  );
  const rawDirectOrProxied =
    baseDirectVideoSrc && (useTranscodeStream || needsTranscodeFirst) && /^https?:\/\//i.test(baseDirectVideoSrc)
      ? `/api/media/transcode-stream?url=${encodeURIComponent(baseDirectVideoSrc)}${proxyRefererParam}`
      : baseDirectVideoSrc && (useProxyHls || isMixedContentHttp || preferProxyFirst) && /^https?:\/\//i.test(baseDirectVideoSrc)
        ? `/api/media/stream-proxy?url=${encodeURIComponent(baseDirectVideoSrc)}${proxyRefererParam}`
        : baseDirectVideoSrc
          ? isHlsStream
            ? baseDirectVideoSrc
            : buildCloudinaryQualityUrl(baseDirectVideoSrc, videoSettings.quality) || baseDirectVideoSrc
          : baseDirectVideoSrc;
  const directVideoSrc = rawDirectOrProxied || undefined;
  const pendingExternalResolve =
    resolvingStream && !activeAutoResolved && detectedLink?.provider === 'external';
  const hasEmbedVideo = Boolean(iframeSrc && !videoFailed);
  const hasDirectVideo = Boolean(directVideoSrc && !iframeSrc && !videoFailed && !pendingExternalResolve);
  const effectiveDuration =
    videoDurationSec > 0 ? videoDurationSec : durationSec > 0 ? durationSec : 0;

  const applyQualityChange = (q: VideoQualityPref) => {
    if (videoRef.current && Number.isFinite(videoRef.current.currentTime)) {
      resumeTimeRef.current = videoRef.current.currentTime;
      wasPlayingRef.current = !videoRef.current.paused;
    }
    updateVideoSettings({
      quality: q,
      dataSaver: q === '360p' || q === '480p',
    });
    if (hasEmbedVideo && embedProvider === 'youtube') {
      const ytMap: Record<VideoQualityPref, string> = {
        Auto: 'default',
        '4K': 'hd2160',
        '1080p': 'hd1080',
        '720p': 'hd720',
        '480p': 'large',
        '360p': 'medium',
      };
      try {
        iframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({ event: 'command', func: 'setPlaybackQuality', args: [ytMap[q]] }),
          '*'
        );
      } catch {
        // Ignore postMessage issues
      }
    }
    setSettingsNotice(`Quality switched to ${q}`);
    window.setTimeout(() => setSettingsNotice(''), 2200);
  };

  const postEmbedCommand = (
    action: 'play' | 'pause' | 'mute' | 'unmute' | 'seek' | 'rate',
    value?: number
  ) => {
    const win = iframeRef.current?.contentWindow;
    if (!embedProvider || !win) return;
    try {
      if (embedProvider === 'youtube') {
        const funcMap = {
          play: 'playVideo',
          pause: 'pauseVideo',
          mute: 'mute',
          unmute: 'unMute',
          seek: 'seekTo',
          rate: 'setPlaybackRate',
        } as const;
        const args =
          action === 'seek' && typeof value === 'number'
            ? [value, true]
            : action === 'rate' && typeof value === 'number'
              ? [value]
              : [];
        if (action === 'unmute') {
          win.postMessage(
            JSON.stringify({ event: 'command', func: 'unMute', args: [] }),
            '*'
          );
          win.postMessage(
            JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }),
            '*'
          );
          return;
        }
        win.postMessage(
          JSON.stringify({ event: 'command', func: funcMap[action], args }),
          '*'
        );
      } else if (embedProvider === 'vimeo') {
        if (action === 'play' || action === 'pause') {
          win.postMessage(JSON.stringify({ method: action }), 'https://player.vimeo.com');
        } else if (action === 'mute' || action === 'unmute') {
          win.postMessage(
            JSON.stringify({ method: 'setMuted', value: action === 'mute' }),
            'https://player.vimeo.com'
          );
          if (action === 'unmute') {
            win.postMessage(
              JSON.stringify({ method: 'setVolume', value: 1 }),
              'https://player.vimeo.com'
            );
          }
        } else if (action === 'seek' && typeof value === 'number') {
          win.postMessage(
            JSON.stringify({ method: 'setCurrentTime', value }),
            'https://player.vimeo.com'
          );
        } else if (action === 'rate' && typeof value === 'number') {
          win.postMessage(
            JSON.stringify({ method: 'setPlaybackRate', value }),
            'https://player.vimeo.com'
          );
        }
      } else if (embedProvider === 'dailymotion') {
        if (action === 'play' || action === 'pause') {
          win.postMessage(action, 'https://www.dailymotion.com');
        } else if (action === 'mute' || action === 'unmute') {
          win.postMessage(
            `muted=${action === 'mute' ? '1' : '0'}`,
            'https://www.dailymotion.com'
          );
        } else if (action === 'seek' && typeof value === 'number') {
          win.postMessage(`seek=${Math.max(0, Math.round(value))}`, 'https://www.dailymotion.com');
        }
      } else if (embedProvider === 'tiktok') {
        if (action === 'play' || action === 'pause' || action === 'mute' || action === 'unmute') {
          win.postMessage(
            { type: action === 'unmute' ? 'unMute' : action, 'x-tiktok-player': true },
            'https://www.tiktok.com'
          );
        }
      }
    } catch {
      // Ignore cross-origin frame message errors
    }
  };

  const initEmbedHandshake = () => {
    const win = iframeRef.current?.contentWindow;
    if (!embedProvider || !win) return;
    try {
      if (embedProvider === 'youtube') {
        win.postMessage(
          JSON.stringify({ event: 'listening', id: streamKey, channel: 'widget' }),
          '*'
        );
      } else if (embedProvider === 'vimeo') {
        ['playProgress', 'play', 'pause', 'loaded'].forEach((evt) => {
          win.postMessage(
            JSON.stringify({ method: 'addEventListener', value: evt }),
            'https://player.vimeo.com'
          );
        });
        win.postMessage(JSON.stringify({ method: 'getDuration' }), 'https://player.vimeo.com');
      }
    } catch {
      // Ignore cross-origin handshake errors
    }
  };

  // Listen to live progress, duration & ready events from embedded YouTube/Vimeo players
  useEffect(() => {
    if (!hasEmbedVideo || !embedStarted) return;
    const handleMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      let data: Record<string, unknown> | null = null;
      if (typeof event.data === 'string') {
        try {
          data = JSON.parse(event.data) as Record<string, unknown>;
        } catch {
          return;
        }
      } else if (event.data && typeof event.data === 'object') {
        data = event.data as Record<string, unknown>;
      }
      if (!data) return;

      // YouTube events
      if (embedProvider === 'youtube') {
        if (data.event === 'onReady') {
          setEmbedReady(true);
          postEmbedCommand(muted ? 'mute' : 'unmute');
          postEmbedCommand('rate', playbackSpeed);
          if (playing) postEmbedCommand('play');
          return;
        }
        if (data.event === 'infoDelivery' && data.info && typeof data.info === 'object') {
          const info = data.info as Record<string, unknown>;
          if (typeof info.duration === 'number' && info.duration > 0) {
            setVideoDurationSec(info.duration);
            onDurationDetected?.(info.duration);
          }
          if (typeof info.currentTime === 'number' && Number.isFinite(info.currentTime)) {
            setEmbedReady(true);
            setElapsedSec(info.currentTime);
            const total =
              typeof info.duration === 'number' && info.duration > 0
                ? info.duration
                : videoDurationSec > 0
                  ? videoDurationSec
                  : durationSec > 0
                    ? durationSec
                    : 0;
            if (total > 0) {
              setProgress(Math.min(100, (info.currentTime / total) * 100));
            }
          }
          if (info.playerState === 1) {
            setPlaying(true);
            setEmbedPlaybackConfirmed(true);
            setEmbedCheckTimedOut(false);
          }
          if (info.playerState === 2) setPlaying(false);
        }
      }

      // PK frame-proxy direct video events
      if (typeof data.pkState === 'string') {
        setEmbedReady(true);
        setEmbedPlaybackConfirmed(true);
        if (typeof data.duration === 'number' && Number.isFinite(data.duration) && data.duration > 0) {
          setVideoDurationSec(data.duration);
          onDurationDetected?.(data.duration);
        }
        if (typeof data.currentTime === 'number' && Number.isFinite(data.currentTime)) {
          setElapsedSec(data.currentTime);
          const d =
            typeof data.duration === 'number' && data.duration > 0
              ? data.duration
              : videoDurationSec || durationSec || 0;
          if (d > 0) {
            setProgress(Math.min(100, (data.currentTime / d) * 100));
          }
        }
        if (typeof data.muted === 'boolean') {
          setMuted(data.muted);
        }
        setPlaying(data.pkState === 'playing');
        return;
      }

      // Vimeo events
      if (embedProvider === 'vimeo') {
        if (data.event === 'ready') {
          setEmbedReady(true);
          initEmbedHandshake();
          postEmbedCommand(muted ? 'mute' : 'unmute');
          postEmbedCommand('rate', playbackSpeed);
          if (playing) postEmbedCommand('play');
          return;
        }
        if (data.method === 'getDuration' && typeof data.value === 'number' && data.value > 0) {
          setVideoDurationSec(data.value);
          onDurationDetected?.(data.value);
        }
        if (data.event === 'playProgress' && data.data && typeof data.data === 'object') {
          const payload = data.data as Record<string, unknown>;
          setEmbedReady(true);
          if (typeof payload.duration === 'number' && payload.duration > 0) {
            setVideoDurationSec(payload.duration);
            onDurationDetected?.(payload.duration);
          }
          if (typeof payload.seconds === 'number') {
            setElapsedSec(payload.seconds);
            if (typeof payload.percent === 'number') {
              setProgress(Math.min(100, payload.percent * 100));
            }
          }
        }
        if (data.event === 'play') {
          setPlaying(true);
          setEmbedPlaybackConfirmed(true);
          setEmbedCheckTimedOut(false);
        }
        if (data.event === 'pause') setPlaying(false);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [hasEmbedVideo, embedStarted, embedProvider, muted, playbackSpeed, playing, videoDurationSec, durationSec, onDurationDetected]);

  // Sync playback rate onto real <video> element or compatible embed iframe
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackSpeed;
    } else if (embedProvider && embedStarted && canControlEmbed) {
      postEmbedCommand('rate', playbackSpeed);
    }
  }, [playbackSpeed, hasDirectVideo, streamKey, embedProvider, embedStarted, canControlEmbed]);

  // Sync mute state & full volume onto direct <video> element and compatible embed iframe
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = muted;
      if (!muted) {
        videoRef.current.volume = 1;
      }
    }
    if (embedProvider && embedStarted && canControlEmbed) {
      postEmbedCommand(muted ? 'mute' : 'unmute');
    }
  }, [muted, embedProvider, embedStarted, canControlEmbed, hasDirectVideo, streamKey]);

  // Reload & resume playback automatically ONLY when direct MP4 switches to proxy fallback
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const autoPlayRef = useRef(autoPlay);
  autoPlayRef.current = autoPlay;
  const activeIsHls = isHlsStream && !useTranscodeStream;
  useEffect(() => {
    if (!hasDirectVideo || activeIsHls || !directVideoSrc || (!useProxyHls && !useTranscodeStream)) return;
    const videoEl = videoRef.current;
    if (!videoEl) return;
    setVideoBuffering(true);
    videoEl.load();
    if (playingRef.current || autoPlayRef.current) {
      videoEl.play().catch(() => {
        videoEl.muted = true;
        setMuted(true);
        videoEl.play().catch(() => {
          setPlaying(false);
          setVideoBuffering(false);
        });
      });
    }
  }, [hasDirectVideo, activeIsHls, directVideoSrc, useProxyHls, useTranscodeStream]);

  // Attach HLS.js automatically when playing an .m3u8 stream on browsers without native HLS
  useEffect(() => {
    if (!hasDirectVideo || !activeIsHls || !directVideoSrc) return;
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = directVideoSrc;
      return;
    }
    if (!Hls.isSupported()) return;
    const hls = new Hls({ enableWorker: true });
    hls.loadSource(directVideoSrc);
    hls.attachMedia(videoEl);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      if (autoPlay) {
        void videoEl.play().catch(() => {});
      }
    });
    hls.on(Hls.Events.LEVEL_LOADED, (_evt, data) => {
      const total = data?.details?.totalduration;
      if (typeof total === 'number' && Number.isFinite(total) && total > 0) {
        setVideoDurationSec(total);
        onDurationDetected?.(total);
      }
    });
    hls.on(Hls.Events.ERROR, (_evt, data) => {
      if (data.fatal) {
        if (!useProxyHls && baseDirectVideoSrc && /^https?:\/\//i.test(baseDirectVideoSrc)) {
          setUseProxyHls(true);
        } else if (!useTranscodeStream && baseDirectVideoSrc && /^https?:\/\//i.test(baseDirectVideoSrc)) {
          setUseTranscodeStream(true);
        } else {
          setVideoFailed(true);
        }
      }
    });
    return () => {
      hls.destroy();
    };
  }, [hasDirectVideo, activeIsHls, directVideoSrc, useProxyHls, useTranscodeStream, baseDirectVideoSrc, autoPlay, onDurationDetected]);

  // Automatically inspect unknown external links & player embeds on the server
  const resolveUnknownExternalLink = (rawTarget: string) => {
    if (!rawTarget || !/^https?:\/\//i.test(rawTarget)) return;
    if (resolvedAttemptedRef.current.has(rawTarget)) return;
    resolvedAttemptedRef.current.add(rawTarget);
    setResolvingStream(true);
    fetch('/api/media/resolve-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: rawTarget, deep: true }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            embedUrl?: string | null;
            directStreamUrl?: string | null;
            streamType?: 'direct' | 'embed' | 'hls';
            frameBlocked?: boolean;
            isWebPageFallback?: boolean;
            refererHint?: string | null;
            duration?: string | null;
            message?: string;
          } | null
        ) => {
          const isDirectTarget = isDirectVideoFilenameUrl(rawTarget);
          if (data?.duration) {
            const parts = data.duration.split(':').map((p) => Number.parseInt(p, 10));
            const secs =
              parts.length === 3
                ? parts[0] * 3600 + parts[1] * 60 + parts[2]
                : parts.length === 2
                  ? parts[0] * 60 + parts[1]
                  : 0;
            if (Number.isFinite(secs) && secs > 0) {
              setVideoDurationSec(secs);
              onDurationDetected?.(secs);
            }
          }
          if (!data) {
            if (!useProxyHls && !isMixedContentHttp && baseDirectVideoSrc && /^https?:\/\//i.test(baseDirectVideoSrc)) {
              setUseProxyHls(true);
              setVideoFailed(false);
            } else if (!useTranscodeStream && baseDirectVideoSrc && /^https?:\/\//i.test(baseDirectVideoSrc)) {
              setUseTranscodeStream(true);
              setVideoFailed(false);
            }
            return;
          }
          if (data.directStreamUrl) {
            setWebPageOnlyMsg('');
            setAutoResolvedUrl({
              source: rawTarget,
              embedUrl: null,
              directStreamUrl: data.directStreamUrl,
              streamType: data.streamType === 'hls' ? 'hls' : 'direct',
              frameBlocked: false,
              refererHint: data.refererHint || null,
            });
            // Keep proxy active if we already hit a direct playback error on the exact same URL
            if (data.directStreamUrl === rawTarget) {
              if (!useProxyHls && !isMixedContentHttp) {
                setUseProxyHls(true);
              } else if (!useTranscodeStream) {
                setUseTranscodeStream(true);
              }
            } else {
              setUseProxyHls(false);
              setUseTranscodeStream(false);
            }
            setVideoFailed(false);
            setEmbedStarted(true);
            setPlaying(true);
            return;
          }
          if (data.isWebPageFallback) {
            setAutoResolvedUrl(null);
            if (!isDirectTarget && /^https?:\/\//i.test(rawTarget)) {
              setWebPageOnlyMsg('');
              setUseProxyFrame(false);
              setUseBrowserEmbedFallback(true);
              setVideoFailed(false);
              setEmbedStarted(true);
              setPlaying(true);
              return;
            }
            if (isDirectTarget && !useProxyHls && !isMixedContentHttp) {
              setUseProxyHls(true);
              setVideoFailed(false);
              return;
            }
            if (isDirectTarget && !useTranscodeStream) {
              setUseTranscodeStream(true);
              setVideoFailed(false);
              return;
            }
            const targetSensed = senseMediaSource(rawTarget);
            setWebPageOnlyMsg(
              data.message || targetSensed.playbackErrorHint
            );
            setVideoFailed(true);
            return;
          }
          if (data.embedUrl) {
            setWebPageOnlyMsg('');
            setAutoResolvedUrl({
              source: rawTarget,
              embedUrl: data.embedUrl,
              directStreamUrl: null,
              streamType: 'embed',
              frameBlocked: Boolean(data.frameBlocked),
              refererHint: data.refererHint || null,
            });
            if (data.frameBlocked) {
              setUseProxyFrame(true);
            }
            setVideoFailed(false);
            setEmbedStarted(true);
            setPlaying(true);
            return;
          }
          if (!useTranscodeStream && baseDirectVideoSrc && /^https?:\/\//i.test(baseDirectVideoSrc)) {
            setUseTranscodeStream(true);
            setVideoFailed(false);
          }
        }
      )
      .catch(() => {
        if (!useProxyHls && !isMixedContentHttp && baseDirectVideoSrc && /^https?:\/\//i.test(baseDirectVideoSrc)) {
          setUseProxyHls(true);
          setVideoFailed(false);
        } else if (!useTranscodeStream && baseDirectVideoSrc && /^https?:\/\//i.test(baseDirectVideoSrc)) {
          setUseTranscodeStream(true);
          setVideoFailed(false);
        }
      })
      .finally(() => {
        setResolvingStream(false);
      });
  };

  // Proactively inspect pasted external pages and generic "player" URLs BEFORE waiting for a white frame or <video> error
  useEffect(() => {
    const target = resolveMatchKey;
    if (!target || !/^https?:\/\//i.test(target)) return;
    if (activeAutoResolved) return;
    const rawDet = detectVideoLink(target);
    if (!rawDet) return;
    if (rawDet.provider === 'external' || rawDet.provider === 'player') {
      resolveUnknownExternalLink(target);
    }
  }, [resolveMatchKey, activeAutoResolved]);

  // Sync simulated timeline ONLY when playing without any real video or embed stream
  useEffect(() => {
    if (!playing || hasDirectVideo || hasEmbedVideo) return;
    const total = effectiveDuration;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = total > 0 ? (prev + 0.25 * playbackSpeed) % total : prev + 0.25 * playbackSpeed;
        if (total > 0) setProgress((next / total) * 100);
        return next;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [playing, hasDirectVideo, hasEmbedVideo, effectiveDuration, playbackSpeed]);

  // Notify parent listeners (e.g., synced lyrics viewer) of playback progress
  useEffect(() => {
    onTimeSync?.(elapsedSec, effectiveDuration, playing);
  }, [elapsedSec, effectiveDuration, playing, onTimeSync]);

  // External seek request (e.g., clicking a synced lyric line)
  useEffect(() => {
    if (!seekRequest) return;
    const target = Math.max(0, Math.min(effectiveDuration, seekRequest.timeSec));
    if (hasDirectVideo && videoRef.current) {
      videoRef.current.currentTime = target;
    } else if (embedProvider && embedStarted && canControlEmbed) {
      postEmbedCommand('seek', target);
    }
    setElapsedSec(target);
    setProgress((target / Math.max(1, effectiveDuration)) * 100);
  }, [seekRequest, effectiveDuration, hasDirectVideo, embedProvider, embedStarted, canControlEmbed]);

  // Detect when YouTube stalls on a network or session check and offer instant options
  useEffect(() => {
    if (embedProvider !== 'youtube' || !embedStarted || embedPlaybackConfirmed) {
      setEmbedCheckTimedOut(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setEmbedCheckTimedOut(true);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [embedProvider, embedStarted, embedPlaybackConfirmed, useNoCookieFallback, streamKey]);

  useEffect(() => {
    const stored = readStoredStreams();
    const nextOverride = stored[streamKey] || '';
    setCustomStreamUrl(nextOverride);
    setStreamInput(nextOverride);
    setStreamError('');
    setStreamEditorOpen(false);
    setPlaying(autoPlay);
    setEmbedStarted(autoPlay);
    setEmbedReady(false);
    setEmbedPlaybackConfirmed(false);
    setEmbedCheckTimedOut(false);
    setUseNoCookieFallback(false);
    setUseProxyFrame(false);
    setUseProxyHls(false);
    setInteractUnlocked(false);
    setElapsedSec(0);
    setProgress(0);
    setVideoDurationSec(durationSec > 0 ? durationSec : 0);
    setMuted(autoPlay);
    setVideoFailed(false);
    setAutoResolvedUrl(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamKey, autoPlay]);

  useEffect(() => {
    if (durationSec > 0) {
      setVideoDurationSec((prev) => (prev > 0 ? prev : durationSec));
    }
  }, [durationSec]);

  // Fallback duration probe for transcoded/fragmented or proxy streams whose container lacks a duration header
  useEffect(() => {
    if (!hasDirectVideo || effectiveDuration > 0) return;
    if (!baseDirectVideoSrc || !/^https?:\/\//i.test(baseDirectVideoSrc)) return;
    let cancelled = false;
    const refParam =
      effectiveRefererHint && /^https?:\/\//i.test(effectiveRefererHint)
        ? `&referer=${encodeURIComponent(effectiveRefererHint)}`
        : '';
    fetch(
      `/api/media/probe-duration?url=${encodeURIComponent(baseDirectVideoSrc)}${refParam}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { durationSec?: number | null } | null) => {
        if (cancelled) return;
        const sec = Number(data?.durationSec);
        if (Number.isFinite(sec) && sec > 0) {
          setVideoDurationSec((prev) => (prev > 0 ? prev : sec));
          onDurationDetected?.(sec);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hasDirectVideo, effectiveDuration, baseDirectVideoSrc, effectiveRefererHint, onDurationDetected]);

  // Reset transient error/proxy state whenever the parent updates mediaUrl or embedUrlOverride cleanly
  useEffect(() => {
    setVideoFailed(false);
    setEmbedReady(false);
    setUseProxyFrame(false);
    setUseProxyHls(false);
    setUseTranscodeStream(false);
    setUseBrowserEmbedFallback(false);
    setVideoBuffering(false);
    setVideoNoFrameWarning(false);
    setWebPageOnlyMsg('');
  }, [mediaUrl, explicitOverrideEmbed]);

  const cyclePlaybackSpeed = () => {
    setPlaybackSpeed((prev) => {
      const idx = PLAYER_SPEEDS.indexOf(prev as (typeof PLAYER_SPEEDS)[number]);
      return PLAYER_SPEEDS[(idx + 1) % PLAYER_SPEEDS.length];
    });
  };

  const handleSaveStream = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = streamInput.trim();
    const valid = validateHttpsStreamUrl(raw);
    if (!valid) {
      setStreamError('Enter a valid HTTPS video link.');
      return;
    }
    setStreamError('');
    setWebPageOnlyMsg('');
    setResolvingStream(true);
    resolvedAttemptedRef.current.delete(valid);
    let finalUrl = valid;
    let foundBlocked = false;
    try {
      const res = await fetch('/api/media/resolve-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: raw, deep: true }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          embedUrl?: string | null;
          directStreamUrl?: string | null;
          streamType?: 'direct' | 'embed' | 'hls';
          frameBlocked?: boolean;
          isWebPageFallback?: boolean;
          refererHint?: string | null;
          duration?: string | null;
          message?: string;
        };
        if (data.duration) {
          const parts = data.duration.split(':').map((p) => Number.parseInt(p, 10));
          const secs =
            parts.length === 3
              ? parts[0] * 3600 + parts[1] * 60 + parts[2]
              : parts.length === 2
                ? parts[0] * 60 + parts[1]
                : 0;
          if (Number.isFinite(secs) && secs > 0) {
            setVideoDurationSec(secs);
            onDurationDetected?.(secs);
          } else {
            setVideoDurationSec(0);
          }
        } else {
          setVideoDurationSec(0);
        }
        if (data.directStreamUrl) {
          finalUrl = data.directStreamUrl;
          setAutoResolvedUrl({
            source: valid,
            embedUrl: null,
            directStreamUrl: data.directStreamUrl,
            streamType: data.streamType === 'hls' ? 'hls' : 'direct',
            frameBlocked: false,
            refererHint: data.refererHint || null,
          });
          setUseProxyFrame(false);
        } else if (data.isWebPageFallback) {
          if (isDirectVideoFilenameUrl(valid)) {
            setAutoResolvedUrl({
              source: valid,
              embedUrl: null,
              directStreamUrl: valid,
              streamType: /\.m3u8(?:[?#].*)?$/i.test(valid) ? 'hls' : 'direct',
              frameBlocked: false,
              refererHint: data.refererHint || null,
            });
            setUseProxyFrame(false);
          } else {
            const validSensed = senseMediaSource(valid);
            setWebPageOnlyMsg(validSensed.playbackErrorHint);
            setAutoResolvedUrl(null);
            setUseProxyFrame(false);
          }
        } else if (data.embedUrl) {
          finalUrl = data.embedUrl;
          foundBlocked = Boolean(data.frameBlocked);
          setAutoResolvedUrl({
            source: valid,
            embedUrl: data.embedUrl,
            directStreamUrl: null,
            streamType: 'embed',
            frameBlocked: foundBlocked,
            refererHint: data.refererHint || null,
          });
          setUseProxyFrame(foundBlocked);
        }
      } else {
        setVideoDurationSec(0);
      }
    } catch {
      setVideoDurationSec(0);
    } finally {
      setResolvingStream(false);
    }

    const stored = readStoredStreams();
    stored[streamKey] = valid;
    try {
      localStorage.setItem(STREAM_STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // Ignore storage quota errors
    }
    setCustomStreamUrl(valid);
    setMuted(false);
    setElapsedSec(0);
    setProgress(0);
    setVideoFailed(false);
    setUseProxyHls(false);
    setEmbedStarted(true);
    setEmbedReady(false);
    setStreamError('');
    setStreamEditorOpen(false);
    setPlaying(true);
    void finalUrl;
  };

  const handleClearStream = () => {
    const stored = readStoredStreams();
    delete stored[streamKey];
    try {
      localStorage.setItem(STREAM_STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // Ignore storage errors
    }
    setCustomStreamUrl('');
    setAutoResolvedUrl(null);
    setStreamInput('');
    setVideoFailed(false);
    setEmbedStarted(false);
    setEmbedReady(false);
    setStreamError('');
    setStreamEditorOpen(false);
  };

  const triggerCenterFlash = (icon: 'play' | 'pause' | 'rew' | 'fwd') => {
    setCenterFlash(icon);
    if (centerFlashTimerRef.current) {
      window.clearTimeout(centerFlashTimerRef.current);
    }
    centerFlashTimerRef.current = window.setTimeout(() => {
      setCenterFlash(null);
    }, 620);
  };

  const togglePlay = () => {
    if (hasDirectVideo && videoRef.current) {
      const videoEl = videoRef.current;
      if (videoEl.paused) {
        videoEl.muted = false;
        videoEl.volume = 1;
        setMuted(false);
        setVideoBuffering(true);
        setPlaying(true);
        triggerCenterFlash('play');
        onPlayTracked?.();
        void videoEl.play().catch((err: unknown) => {
          const name = err instanceof Error ? err.name : '';
          if (name === 'NotAllowedError') {
            videoEl.muted = true;
            setMuted(true);
            void videoEl.play().catch(() => {
              setPlaying(false);
              setVideoBuffering(false);
            });
          } else {
            setPlaying(false);
            setVideoBuffering(false);
          }
        });
      } else {
        videoEl.pause();
        setPlaying(false);
        setVideoBuffering(false);
        triggerCenterFlash('pause');
      }
    } else if (hasEmbedVideo) {
      if (!embedStarted) {
        setMuted(false);
        setEmbedStarted(true);
        setPlaying(true);
        triggerCenterFlash('play');
        onPlayTracked?.();
        return;
      }
      if (shouldUseFrameProxy) {
        try {
          iframeRef.current?.contentWindow?.postMessage({ pkAction: 'toggle' }, '*');
        } catch {
          // Ignore postMessage failure
        }
        setPlaying((prev) => {
          const next = !prev;
          triggerCenterFlash(next ? 'play' : 'pause');
          if (next) {
            setMuted(false);
            onPlayTracked?.();
          }
          return next;
        });
        return;
      }
      if (!canControlEmbed) {
        setMuted(false);
        setPlaying((prev) => {
          const next = !prev;
          triggerCenterFlash(next ? 'play' : 'pause');
          return next;
        });
        return;
      }
      setPlaying((prev) => {
        const next = !prev;
        triggerCenterFlash(next ? 'play' : 'pause');
        if (next) {
          setMuted(false);
          postEmbedCommand('unmute');
          postEmbedCommand('play');
          onPlayTracked?.();
        } else {
          postEmbedCommand('pause');
        }
        return next;
      });
    } else {
      setPlaying((prev) => {
        const next = !prev;
        triggerCenterFlash(next ? 'play' : 'pause');
        if (next) {
          setMuted(false);
          onPlayTracked?.();
        }
        return next;
      });
    }
  };

  const handleCenterStageTap = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const side: 'left' | 'center' | 'right' =
      relX < 0.28 ? 'left' : relX > 0.72 ? 'right' : 'center';
    const now = Date.now();
    if (
      side !== 'center' &&
      lastStageTapRef.current.side === side &&
      now - lastStageTapRef.current.time < 300
    ) {
      lastStageTapRef.current = { time: 0, side: 'center' };
      seekBy(side === 'left' ? -10 : 10);
      triggerCenterFlash(side === 'left' ? 'rew' : 'fwd');
      return;
    }
    lastStageTapRef.current = { time: now, side };
    togglePlay();
  };

  const seekBy = (deltaSec: number) => {
    if (hasDirectVideo && videoRef.current) {
      videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime + deltaSec);
    } else {
      setElapsedSec((prev) => {
        const next = Math.max(0, Math.min(effectiveDuration, prev + deltaSec));
        setProgress((next / Math.max(1, effectiveDuration)) * 100);
        if (hasEmbedVideo) postEmbedCommand('seek', next);
        return next;
      });
    }
  };

  const handleDownload = async () => {
    setDownloadFeedback(
      mustWatermark ? 'Embedding PK logo into video...' : 'Downloading full video...'
    );
    onDownloadTracked?.();
    try {
      const mode = await downloadWatermarkedMedia({
        title,
        subtitle,
        thumbnailUrl,
        mediaUrl: effectiveMediaUrl,
        downloadUrl: customStreamUrl ? customStreamUrl : downloadUrl,
        mustWatermark,
        mediaType: 'video',
      });
      if (mode === 'embed_only') {
        setDownloadFeedback('Direct media download unavailable for this video');
      } else if (mode === 'video' || mode === 'cloudinary') {
        setDownloadFeedback(
          mustWatermark ? 'Saved video with PK logo' : 'Saved full video'
        );
      } else {
        setDownloadFeedback(
          mode === 'clean' ? 'Downloaded clean' : 'Downloaded with PK watermark'
        );
      }
    } catch {
      setDownloadFeedback('Download failed — try again');
    }
    window.setTimeout(() => setDownloadFeedback(''), 3400);
  };

  const formatClock = (secs: number, referenceTotal = effectiveDuration) => {
    const safeSecs = Math.max(0, Math.floor(secs));
    const showHours = referenceTotal >= 3600 || safeSecs >= 3600;
    const h = Math.floor(safeSecs / 3600);
    const m = Math.floor((safeSecs % 3600) / 60);
    const s = safeSecs % 60;
    if (showHours) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const formatHoursMinutesLabel = (secs: number) => {
    if (!secs || secs <= 0) return 'Original length';
    const safe = Math.max(0, Math.floor(secs));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m`;
    return `${safe}s`;
  };

  const containerClasses = maximized
    ? 'fixed inset-0 z-[90] flex h-[100dvh] w-screen flex-col bg-[#050806] shadow-2xl'
    : minimized
      ? 'fixed bottom-20 right-4 z-40 w-72 rounded-2xl border border-[#00FF66]/40 bg-[#0B110D] p-2.5 shadow-2xl'
      : 'relative mx-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-white/10 bg-[#0B110D]';

  return (
    <div ref={playerRootRef} className={containerClasses}>
      {/* Song / Video Title Above Video */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#0B110D] px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="truncate font-display text-sm font-semibold text-white">{title}</p>
          {subtitle && !minimized ? (
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-neutral-300">
              {subtitleAvatar ? (
                <img
                  src={subtitleAvatar}
                  alt={subtitle}
                  referrerPolicy="no-referrer"
                  className="h-4.5 w-4.5 shrink-0 rounded-full border border-[#00FF66]/60 object-cover"
                />
              ) : null}
              <p className="truncate">{subtitle}</p>
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!minimized && !alwaysWatermark ? (
            <button
              type="button"
              onClick={() => {
                setStreamEditorOpen((prev) => !prev);
                setStreamError('');
              }}
              title="Update video stream"
              className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors ${
                customStreamUrl
                  ? 'border-[#00FF66]/50 bg-[#00FF66]/15 text-[#00FF66]'
                  : 'border-white/15 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45 hover:text-white'
              }`}
            >
              <LinkSimple size={12} weight="bold" />
              <span className="hidden sm:inline">
                {customStreamUrl ? 'Updated' : 'Stream'}
              </span>
            </button>
          ) : null}
          <span className="font-mono-tabular rounded bg-red-600/90 px-1.5 py-0.5 text-[10px] font-bold text-white">
            {displayedQualityBadge}
          </span>
          <button
            type="button"
            onClick={() => {
              setMinimized((prev) => !prev);
              setMaximized(false);
            }}
            aria-label={minimized ? 'Restore player' : 'Minimize player'}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-300 hover:bg-white/10 hover:text-white"
          >
            <CornersIn size={16} weight="bold" />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleFullScreen()}
            aria-label={maximized ? 'Exit full screen' : 'Expand full screen'}
            title={maximized ? 'Exit Full Screen' : 'Expand Full Screen'}
            className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-bold transition-colors ${
              maximized
                ? 'border border-[#00FF66]/55 bg-[#00FF66]/15 text-[#00FF66]'
                : 'text-neutral-200 hover:bg-white/10 hover:text-[#00FF66]'
            }`}
          >
            {maximized ? <CornersIn size={16} weight="bold" /> : <CornersOut size={16} weight="bold" />}
            <span className="hidden sm:inline">{maximized ? 'Exit' : 'Full'}</span>
          </button>
        </div>
      </div>

      {streamEditorOpen && !minimized ? (
        <form
          onSubmit={handleSaveStream}
          className="space-y-2 border-b border-white/10 bg-[#050806] px-3.5 py-2.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={streamInput}
              onChange={(e) => setStreamInput(e.target.value)}
              placeholder="Paste video link..."
              className="min-w-[180px] flex-1 rounded-lg border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
            />
            <button
              type="submit"
              disabled={resolvingStream}
              className="rounded-lg bg-[#00FF66] px-3 py-1.5 text-xs font-bold text-[#050806] hover:bg-[#00E676] disabled:opacity-60"
            >
              {resolvingStream ? 'Finding...' : 'Play Link'}
            </button>
            {customStreamUrl ? (
              <button
                type="button"
                onClick={handleClearStream}
                className="rounded-lg border border-red-500/35 px-2.5 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/10"
              >
                Clear
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setStreamEditorOpen(false)}
              aria-label="Close stream attachment bar"
              className="rounded-lg p-1 text-neutral-400 hover:text-white"
            >
              <X size={14} weight="bold" />
            </button>
          </div>
          {streamError ? <p className="text-[11px] text-red-400">{streamError}</p> : null}
        </form>
      ) : null}

      {/* Video Stage */}
      <div
        onContextMenu={(e) => {
          if (alwaysWatermark) e.preventDefault();
        }}
        className={`relative w-full select-none overflow-hidden bg-black ${
          maximized ? 'flex-1' : compact ? 'aspect-video max-h-[260px]' : 'aspect-video max-h-[300px] sm:max-h-[340px]'
        }`}
      >
        {hasEmbedVideo && iframeSrc && embedStarted ? (
          <div
            className="relative h-full w-full overflow-hidden bg-[#050806]"
            style={{ backgroundColor: '#050806', colorScheme: 'dark' }}
          >
            <iframe
              key={iframeSrc}
              ref={iframeRef}
              src={iframeSrc}
              title={title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              referrerPolicy={isGenericPlayerEmbed ? 'no-referrer' : 'strict-origin-when-cross-origin'}
              sandbox={
                shouldUseFrameProxy
                  ? 'allow-scripts allow-same-origin allow-forms allow-presentation allow-popups'
                  : undefined
              }
              allowFullScreen
              onLoad={() => {
                initEmbedHandshake();
                window.setTimeout(() => {
                  if (canControlEmbed) {
                    postEmbedCommand(muted ? 'mute' : 'unmute');
                    postEmbedCommand('rate', playbackSpeed);
                    postEmbedCommand('play');
                  }
                }, 450);
                window.setTimeout(() => {
                  if (canControlEmbed) {
                    postEmbedCommand(muted ? 'mute' : 'unmute');
                  }
                }, 1200);
              }}
              style={{ backgroundColor: '#050806', colorScheme: 'dark' }}
              className={`h-full w-full border-0 bg-[#050806] ${
                shieldActive ? 'pointer-events-none' : 'pointer-events-auto'
              } ${showNativeEmbedControls || isGenericPlayerEmbed ? '' : getEmbedCropScaleClass(embedProvider)}`}
            />
            {/* Masks top/bottom edges and corners on third-party social embeds only when native controls are hidden */}
            {!showNativeEmbedControls && !isGenericPlayerEmbed ? (
              <>
                <div className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-black/95 via-black/60 to-transparent" />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/95 via-black/55 to-transparent" />
                <div className="pointer-events-none absolute bottom-0 right-0 h-12 w-24 bg-gradient-to-tl from-black/90 via-black/60 to-transparent" />
                <div className="pointer-events-none absolute left-0 top-0 h-10 w-24 bg-gradient-to-br from-black/85 via-black/50 to-transparent" />
              </>
            ) : null}
            {shieldActive ? (
              <button
                type="button"
                onClick={handleCenterStageTap}
                aria-label={playing ? 'Pause video' : 'Play video'}
                className="absolute inset-0 z-[5] cursor-pointer bg-transparent focus:outline-none"
              />
            ) : null}
          </div>
        ) : hasDirectVideo ? (
          <video
            ref={videoRef}
            src={activeIsHls ? undefined : directVideoSrc}
            poster={displayPoster}
            preload={playing || autoPlay ? 'auto' : 'metadata'}
            autoPlay={autoPlay}
            muted={muted}
            loop={videoSettings.loop}
            playsInline
            {...({ referrerPolicy: 'no-referrer' } as Record<string, string>)}
            controlsList="nodownload noplaybackrate"
            disableRemotePlayback
            draggable={false}
            onContextMenu={(e) => e.preventDefault()}
            onWaiting={() => setVideoBuffering(true)}
            onCanPlay={() => setVideoBuffering(false)}
            onLoadedData={() => {
              setVideoBuffering(false);
              setVideoNoFrameWarning(false);
            }}
            onPlay={() => setPlaying(true)}
            onPlaying={() => {
              setPlaying(true);
              setVideoBuffering(false);
            }}
            onPause={() => {
              setPlaying(false);
              setVideoBuffering(false);
            }}
            onError={() => {
              setVideoBuffering(false);
              if (
                !useProxyHls &&
                !isMixedContentHttp &&
                !preferProxyFirst &&
                !useTranscodeStream &&
                !needsTranscodeFirst &&
                baseDirectVideoSrc &&
                /^https?:\/\//i.test(baseDirectVideoSrc)
              ) {
                setUseProxyHls(true);
                return;
              }
              if (
                !useTranscodeStream &&
                !needsTranscodeFirst &&
                !isEffectiveDirectFile &&
                effectiveMediaUrl &&
                /^https?:\/\//i.test(effectiveMediaUrl) &&
                !resolvedAttemptedRef.current.has(effectiveMediaUrl)
              ) {
                resolveUnknownExternalLink(effectiveMediaUrl);
                return;
              }
              if (
                !useTranscodeStream &&
                !needsTranscodeFirst &&
                baseDirectVideoSrc &&
                /^https?:\/\//i.test(baseDirectVideoSrc)
              ) {
                setUseTranscodeStream(true);
                return;
              }
              if (
                !useBrowserEmbedFallback &&
                !isEffectiveDirectFile &&
                effectiveMediaUrl &&
                /^https?:\/\//i.test(effectiveMediaUrl) &&
                !isDirectVideoFilenameUrl(effectiveMediaUrl)
              ) {
                setUseProxyFrame(false);
                setUseBrowserEmbedFallback(true);
                setWebPageOnlyMsg('');
                setVideoFailed(false);
                setEmbedStarted(true);
                setPlaying(true);
                return;
              }
              const errSensed = senseMediaSource(baseDirectVideoSrc || effectiveMediaUrl || '');
              setWebPageOnlyMsg(errSensed.playbackErrorHint);
              setVideoFailed(true);
            }}
            onEnded={() => {
              if (!videoSettings.loop) {
                setOutroActive(true);
              }
            }}
            onDurationChange={() => {
              if (!videoRef.current) return;
              const d = videoRef.current.duration;
              if (Number.isFinite(d) && d > 0) {
                setVideoDurationSec(d);
                onDurationDetected?.(d);
              }
            }}
            onLoadedMetadata={() => {
              setOutroActive(false);
              setVideoBuffering(false);
              if (!videoRef.current) return;
              if (Number.isFinite(videoRef.current.duration) && videoRef.current.duration > 0) {
                setVideoDurationSec(videoRef.current.duration);
                onDurationDetected?.(videoRef.current.duration);
              }
              if (resumeTimeRef.current !== null && Number.isFinite(resumeTimeRef.current)) {
                videoRef.current.currentTime = Math.min(
                  resumeTimeRef.current,
                  videoRef.current.duration || resumeTimeRef.current
                );
                resumeTimeRef.current = null;
                if (wasPlayingRef.current) {
                  void videoRef.current.play().catch(() => {});
                }
              }
              videoRef.current.playbackRate = playbackSpeed;
              videoRef.current.loop = videoSettings.loop;
              Array.from(videoRef.current.textTracks || []).forEach((track) => {
                track.mode = videoSettings.captions ? 'showing' : 'hidden';
              });
            }}
            onTimeUpdate={() => {
              if (!videoRef.current) return;
              const v = videoRef.current;
              if (
                v.currentTime > 0.8 &&
                v.videoWidth === 0 &&
                !/\.(mp3|wav|aac|m4a|flac)(\?|$)/i.test(baseDirectVideoSrc || '')
              ) {
                if (
                  !useTranscodeStream &&
                  baseDirectVideoSrc &&
                  /^https?:\/\//i.test(baseDirectVideoSrc)
                ) {
                  resumeTimeRef.current = v.currentTime;
                  wasPlayingRef.current = !v.paused;
                  setUseTranscodeStream(true);
                  return;
                }
                setVideoNoFrameWarning(true);
              } else if (v.videoWidth > 0 && videoNoFrameWarning) {
                setVideoNoFrameWarning(false);
              }
              const d = v.duration;
              if (Number.isFinite(d) && d > 0 && d !== videoDurationSec) {
                setVideoDurationSec(d);
                onDurationDetected?.(d);
              }
              const total = Number.isFinite(d) && d > 0 ? d : effectiveDuration;
              setElapsedSec(v.currentTime);
              if (total > 0) {
                setProgress((v.currentTime / total) * 100);
              }
            }}
            style={{
              filter:
                videoSettings.quality === '360p'
                  ? 'blur(0.7px) contrast(0.95)'
                  : videoSettings.quality === '480p'
                    ? 'blur(0.35px)'
                    : videoSettings.quality === '4K'
                      ? 'contrast(1.06) saturate(1.06)'
                      : undefined,
            }}
            className={`h-full w-full ${
              videoSettings.fitMode === 'contain' ? 'object-contain bg-black' : 'object-cover'
            }`}
          />
        ) : (
          <div className="relative h-full w-full overflow-hidden">
            <img
              src={displayPoster}
              alt={title}
              referrerPolicy="no-referrer"
              draggable={false}
              onContextMenu={(e) => e.preventDefault()}
              onError={(e) => {
                const img = e.currentTarget;
                const proxied = buildImageProxyUrl(effectivePoster);
                if (!posterLoadFailed && /^https?:\/\//i.test(effectivePoster) && proxied && img.src !== proxied) {
                  setPosterLoadFailed(true);
                  img.src = proxied;
                } else if (img.src !== resolvedFallbackPoster) {
                  img.src = resolvedFallbackPoster;
                }
              }}
              className={`h-full w-full object-cover transition-all duration-1000 ${
                playing ? 'scale-105 brightness-95' : 'scale-100 brightness-75'
              }`}
              style={
                playing
                  ? {
                      transform: `scale(${1.04 + ((elapsedSec % 8) * 0.008)}) translateX(${((elapsedSec % 6) - 3) * 1.5}px)`,
                    }
                  : undefined
              }
            />
            {playing ? (
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-[#00FF66]/10 via-transparent to-black/35" />
            ) : null}
          </div>
        )}

        {/* Top-Right Transparent PK All Watermark Logo (preserved on watermarked media; hidden on GTA VI) */}
        {mustWatermark && !/gta\s*(vi|6)/i.test(title) ? (
          alwaysWatermark ? (
            <div
              title="PK All Official Watermark"
              className="pointer-events-none absolute right-3 top-3 z-20 flex items-center gap-1 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
            >
              <img
                src={PK_TRANSPARENT_WATERMARK_SVG}
                alt="PK All Watermark"
                referrerPolicy="no-referrer"
                className="h-7 w-7 object-contain"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={onRequestPremium}
              title="PK All Watermark — Tap to remove with Premium"
              className="group absolute right-3 top-3 z-20 flex items-center gap-1 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] transition-transform hover:scale-105"
            >
              <img
                src={PK_TRANSPARENT_WATERMARK_SVG}
                alt="PK All Watermark"
                referrerPolicy="no-referrer"
                className="h-7 w-7 object-contain"
              />
            </button>
          )
        ) : null}

        {/* Centered Loading / Codec Status */}
        {resolvingStream || (playing && videoBuffering && hasDirectVideo) ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center">
            <span className="rounded-full border border-[#00FF66]/45 bg-[#050806]/90 px-3 py-1 text-[11px] font-semibold text-[#00FF66] backdrop-blur-md">
              Loading video...
            </span>
          </div>
        ) : videoNoFrameWarning && hasDirectVideo ? (
          <div className="pointer-events-none absolute inset-x-3 bottom-12 z-20 flex justify-center">
            <span className="rounded-xl border border-amber-400/50 bg-[#050806]/95 px-3 py-1.5 text-center text-[11px] font-semibold text-amber-200 backdrop-blur-md">
              Optimizing video picture — if still blank, make sure the link is public.
            </span>
          </div>
        ) : null}

        {/* Prominent Unmute Pill when playing muted */}
        {playing &&
        muted &&
        !outroActive &&
        (hasDirectVideo || (hasEmbedVideo && embedStarted && (canControlEmbed || shouldUseFrameProxy))) ? (
          <button
            type="button"
            onClick={() => {
              setMuted(false);
              if (videoRef.current) {
                videoRef.current.muted = false;
                videoRef.current.volume = 1;
              }
              if (shouldUseFrameProxy) {
                try {
                  iframeRef.current?.contentWindow?.postMessage({ pkAction: 'unmute' }, '*');
                  iframeRef.current?.contentWindow?.postMessage({ pkAction: 'play' }, '*');
                } catch {
                  // Ignore cross-origin frame message errors
                }
              } else if (hasEmbedVideo && canControlEmbed) {
                postEmbedCommand('unmute');
              }
            }}
            className="absolute bottom-3 left-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-[#00FF66]/65 bg-[#050806]/90 px-3 py-1.5 text-[11px] font-bold text-[#00FF66] shadow-lg backdrop-blur-md transition-transform hover:scale-105"
          >
            <SpeakerSlash size={13} weight="fill" />
            <span>Tap for Sound</span>
          </button>
        ) : null}

        {/* Always-on center tap zone for direct video playback (tap center to play/pause without leaving app) */}
        {!outroActive && hasDirectVideo ? (
          <button
            type="button"
            onClick={handleCenterStageTap}
            aria-label={playing ? 'Tap center to pause video' : 'Tap center to play video'}
            className="absolute inset-0 z-[8] cursor-pointer bg-transparent focus:outline-none"
          />
        ) : null}

        {/* Brief animated Play / Pause / Seek feedback badge in exact center of video */}
        {centerFlash && !outroActive ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#00FF66]/70 bg-[#050806]/78 text-[#00FF66] shadow-2xl backdrop-blur-md">
              {centerFlash === 'play' ? (
                <Play size={24} weight="fill" className="translate-x-0.5" />
              ) : centerFlash === 'pause' ? (
                <Pause size={24} weight="fill" />
              ) : centerFlash === 'rew' ? (
                <span className="font-mono-tabular text-xs font-extrabold">-10s</span>
              ) : (
                <span className="font-mono-tabular text-xs font-extrabold">+10s</span>
              )}
            </div>
          </div>
        ) : null}

        {/* Centered Play Icon when Paused (clicking starts video immediately with full sound) */}
        {!outroActive && !playing && !(hasEmbedVideo && embedStarted && (!canControlEmbed && !shouldUseFrameProxy || interactUnlocked)) ? (
          <button
            type="button"
            onClick={togglePlay}
            aria-label="Play video with sound"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-black/40 transition-opacity hover:bg-black/30"
          >
            <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#00FF66]/80 bg-[#050806]/85 shadow-2xl backdrop-blur-md transition-transform hover:scale-105">
              <Play size={28} weight="fill" className="translate-x-0.5 text-[#00FF66]" />
            </div>
            {muted ? (
              <span className="rounded-full bg-[#050806]/80 px-2.5 py-0.5 text-[10px] font-bold text-[#00FF66] backdrop-blur-sm">
                Tap to Play with Sound
              </span>
            ) : null}
          </button>
        ) : null}

        {/* Attached Futuristic PK Logo Animation Outro Watermark Video */}
        {outroActive ? (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black">
            <video
              src={PK_OUTRO_WATERMARK_VIDEO}
              autoPlay
              playsInline
              muted={muted}
              onEnded={() => {
                setOutroActive(false);
                setPlaying(false);
              }}
              onError={() => {
                setOutroActive(false);
                setPlaying(false);
              }}
              className="h-full w-full object-contain bg-black"
            />
            <button
              type="button"
              onClick={() => {
                setOutroActive(false);
                setPlaying(false);
              }}
              className="absolute bottom-3 right-3 rounded-lg border border-[#00FF66]/40 bg-[#050806]/80 px-2.5 py-1 text-[10px] font-bold text-[#00FF66] backdrop-blur-sm hover:bg-[#00FF66]/15"
            >
              Done
            </button>
          </div>
        ) : null}

        {/* Floating Full Screen Expand button directly on video stage */}
        {!minimized && !outroActive ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleToggleFullScreen();
            }}
            aria-label={maximized ? 'Exit full screen' : 'Expand video to full screen'}
            title={maximized ? 'Exit Full Screen' : 'Expand Full Screen'}
            className="absolute bottom-3 right-3 z-20 flex h-9 items-center gap-1.5 rounded-xl border border-white/25 bg-black/70 px-2.5 text-[11px] font-bold text-white backdrop-blur-md transition-colors hover:border-[#00FF66]/70 hover:text-[#00FF66]"
          >
            {maximized ? (
              <CornersIn size={15} weight="bold" />
            ) : (
              <CornersOut size={15} weight="bold" />
            )}
            <span>{maximized ? 'Exit Full' : 'Full Screen'}</span>
          </button>
        ) : null}
      </div>

      {/* Subtle retry bar if playback fails (never reveals source/provider details) */}
      {videoFailed && effectiveMediaUrl && /^https?:\/\//i.test(effectiveMediaUrl) ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#07110B] px-3.5 py-2 text-[11px] text-neutral-300">
          <span className="min-w-0 flex-1">
            {webPageOnlyMsg || 'Video could not start. Tap retry to reload.'}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={resolvingStream}
              onClick={() => {
                resolvedAttemptedRef.current.delete(effectiveMediaUrl);
                setUseProxyHls(Boolean(sensedSource?.preferProxy));
                setUseTranscodeStream(false);
                setUseBrowserEmbedFallback(false);
                setVideoNoFrameWarning(false);
                setWebPageOnlyMsg('');
                setVideoFailed(false);
                if (!sensedSource?.isDirectStream) {
                  resolveUnknownExternalLink(effectiveMediaUrl);
                }
              }}
              className="rounded-lg border border-[#00FF66]/40 bg-[#00FF66]/10 px-2.5 py-1 font-semibold text-[#00FF66] hover:bg-[#00FF66]/20 disabled:opacity-50"
            >
              {resolvingStream ? 'Loading...' : 'Retry'}
            </button>
          </div>
        </div>
      ) : null}

      {/* Minimal recovery bar if stream stalls on network (no source names shown) */}
      {embedProvider === 'youtube' && embedStarted && embedCheckTimedOut && !embedPlaybackConfirmed ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#07110B] px-3.5 py-2 text-[11px] text-neutral-300">
          <span className="min-w-0 flex-1">
            Playback paused on this connection.
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setUseNoCookieFallback((prev) => !prev);
                setEmbedReady(false);
                setEmbedCheckTimedOut(false);
              }}
              className="rounded-lg border border-[#00FF66]/40 bg-[#00FF66]/10 px-2 py-1 font-semibold text-[#00FF66] hover:bg-[#00FF66]/20"
            >
              Reload
            </button>
            <button
              type="button"
              onClick={() => setInteractUnlocked((prev) => !prev)}
              className="rounded-lg border border-white/15 bg-[#050806] px-2 py-1 font-semibold text-white hover:border-[#00FF66]/45"
            >
              {interactUnlocked ? 'Lock Controls' : 'Tap Inside'}
            </button>
          </div>
        </div>
      ) : null}

      {/* Necessary Video Settings Panel (hidden until video is opened) */}
      {settingsOpen && (playing || embedStarted) && !minimized ? (
        <div className="space-y-3 border-t border-white/10 bg-[#07100A] px-3.5 py-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-display text-xs font-bold text-white">
              <Gear size={14} weight="bold" className="text-[#00FF66]" />
              <span>Video Settings</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  updateVideoSettings(DEFAULT_VIDEO_SETTINGS);
                  setPlaybackSpeed(1);
                  if (videoRef.current) {
                    videoRef.current.playbackRate = 1;
                    videoRef.current.loop = false;
                  }
                  if (hasEmbedVideo) postEmbedCommand('rate', 1);
                  setSettingsNotice('Reset');
                  window.setTimeout(() => setSettingsNotice(''), 1800);
                }}
                className="text-[10px] font-semibold text-neutral-400 hover:text-white"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close video settings"
                className="rounded-md p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
              >
                <X size={13} weight="bold" />
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {/* Quality */}
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold text-neutral-400">Quality</p>
              <div className="flex flex-wrap gap-1">
                {QUALITY_OPTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => applyQualityChange(q)}
                    className={`rounded-lg px-2 py-1 font-mono-tabular text-[10px] font-bold transition-colors ${
                      videoSettings.quality === q
                        ? 'bg-[#00FF66] text-[#050806]'
                        : 'border border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            {/* Playback Speed */}
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold text-neutral-400">Speed</p>
              <div className="flex flex-wrap gap-1">
                {PLAYER_SPEEDS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => {
                      setPlaybackSpeed(spd);
                      if (videoRef.current) videoRef.current.playbackRate = spd;
                      if (hasEmbedVideo) postEmbedCommand('rate', spd);
                    }}
                    className={`rounded-lg px-2 py-1 font-mono-tabular text-[10px] font-bold transition-colors ${
                      playbackSpeed === spd
                        ? 'bg-[#00FF66] text-[#050806]'
                        : 'border border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            {/* Screen Fit & Essentials */}
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold text-neutral-400">Display &amp; Audio</p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => updateVideoSettings({ fitMode: 'cover' })}
                  className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition-colors ${
                    videoSettings.fitMode === 'cover'
                      ? 'bg-[#00FF66] text-[#050806]'
                      : 'border border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45'
                  }`}
                >
                  Fill
                </button>
                <button
                  type="button"
                  onClick={() => updateVideoSettings({ fitMode: 'contain' })}
                  className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition-colors ${
                    videoSettings.fitMode === 'contain'
                      ? 'bg-[#00FF66] text-[#050806]'
                      : 'border border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45'
                  }`}
                >
                  Fit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextLoop = !videoSettings.loop;
                    updateVideoSettings({ loop: nextLoop });
                    if (videoRef.current) videoRef.current.loop = nextLoop;
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                    videoSettings.loop
                      ? 'border-[#00FF66]/60 bg-[#00FF66]/15 text-[#00FF66]'
                      : 'border-white/10 bg-[#0B110D] text-neutral-300 hover:text-white'
                  }`}
                >
                  Loop: {videoSettings.loop ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className={`rounded-lg border px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                    !muted
                      ? 'border-[#00FF66]/60 bg-[#00FF66]/15 text-[#00FF66]'
                      : 'border-white/10 bg-[#0B110D] text-neutral-300 hover:text-white'
                  }`}
                >
                  Sound: {!muted ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleTogglePiP()}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#0B110D] px-2.5 py-1 text-[10px] font-semibold text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                >
                  <PictureInPicture size={12} weight="bold" />
                  PiP
                </button>
              </div>
            </div>
          </div>
          {settingsNotice ? (
            <p className="text-right text-[10px] font-semibold text-[#00FF66]">{settingsNotice}</p>
          ) : null}
        </div>
      ) : null}

      {/* Transport Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B110D] px-3.5 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? 'Pause' : 'Play'}
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#00FF66] text-[#050806] hover:bg-[#00E676]"
          >
            {playing ? <Pause size={15} weight="fill" /> : <Play size={15} weight="fill" />}
          </button>
          <button
            type="button"
            onClick={() => seekBy(-10)}
            aria-label="Rewind 10 seconds"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 text-neutral-300 hover:bg-white/10 hover:text-white"
          >
            <Rewind size={15} weight="duotone" />
          </button>
          <button
            type="button"
            onClick={() => seekBy(10)}
            aria-label="Forward 10 seconds"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 text-neutral-300 hover:bg-white/10 hover:text-white"
          >
            <FastForward size={15} weight="duotone" />
          </button>
          <button
            type="button"
            onClick={() => seekBy(30)}
            aria-label="Kwihutisha 30 seconds"
            title="Kwihutisha +30s"
            className="font-mono-tabular flex h-8 items-center justify-center gap-1 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-2 text-[10px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
          >
            <span className="hidden sm:inline font-sans">Kwihutisha</span>
            <span>+30s</span>
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 text-neutral-300 hover:bg-white/10 hover:text-white"
          >
            {muted ? <SpeakerSlash size={15} weight="duotone" /> : <SpeakerHigh size={15} weight="duotone" />}
          </button>
          <button
            type="button"
            onClick={cyclePlaybackSpeed}
            aria-label={`Kwihutisha speed ${playbackSpeed}x`}
            title="Kwihutisha video (speed)"
            className="font-mono-tabular flex h-8 items-center justify-center rounded-xl border border-white/10 px-2 text-[11px] font-bold text-[#00FF66] hover:border-[#00FF66]/45 hover:bg-[#00FF66]/10"
          >
            {playbackSpeed}x
          </button>
          {playing || embedStarted ? (
            <button
              type="button"
              onClick={() => setSettingsOpen((prev) => !prev)}
              aria-label="Video settings"
              aria-expanded={settingsOpen}
              title="Video settings"
              className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-colors ${
                settingsOpen
                  ? 'border-[#00FF66] bg-[#00FF66]/20 text-[#00FF66]'
                  : 'border-white/10 text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]'
              }`}
            >
              <Gear size={15} weight={settingsOpen ? 'fill' : 'bold'} />
            </button>
          ) : null}
          <span
            title={`Elapsed: ${formatHoursMinutesLabel(elapsedSec)}${effectiveDuration > 0 ? ` · Total: ${formatHoursMinutesLabel(effectiveDuration)}` : ''}`}
            className="font-mono-tabular ml-1 text-[11px] text-neutral-300"
          >
            {formatClock(elapsedSec, effectiveDuration)} /{' '}
            {effectiveDuration > 0 ? formatClock(effectiveDuration, effectiveDuration) : '--:--'}
          </span>
          {effectiveDuration > 0 ? (
            <span className="hidden font-mono-tabular text-[10px] text-neutral-500 sm:inline">
              ({formatHoursMinutesLabel(effectiveDuration)})
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {downloadFeedback ? (
            <span className="text-[11px] font-medium text-[#00FF66]">{downloadFeedback}</span>
          ) : null}
          {onSaveToPlaylist ? (
            <button
              type="button"
              onClick={onSaveToPlaylist}
              aria-label={`Save ${title} to playlist`}
              title="Save to playlist"
              className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#050806] px-2.5 py-1.5 text-xs font-semibold text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
            >
              <ListPlus size={14} weight="duotone" />
              <span className="hidden sm:inline">Playlist</span>
            </button>
          ) : null}
          {onShare ? (
            <button
              type="button"
              onClick={onShare}
              aria-label={`Share ${title}`}
              title={`Share ${title}`}
              className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#050806] px-2.5 py-1.5 text-xs font-semibold text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
            >
              <ShareNetwork size={14} weight="bold" />
              <span className="hidden sm:inline">Share</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleDownload}
            title={
              mustWatermark
                ? 'Download with official PK All watermark'
                : 'Download clean media'
            }
            className="flex items-center gap-1.5 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-semibold text-[#00FF66] hover:bg-[#00FF66]/20"
          >
            <DownloadSimple size={14} weight="bold" />
            <span>{mustWatermark ? 'Download (PK)' : 'Download'}</span>
          </button>
        </div>
      </div>

      {/* Smooth Pointer-Draggable Scrub / Fast-Forward Line */}
      <div
        role="slider"
        aria-label="Drag or tap line to seek video"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
        tabIndex={0}
        onPointerDown={(e) => {
          const track = e.currentTarget;
          track.setPointerCapture(e.pointerId);
          const scrubTo = (clientX: number) => {
            const rect = track.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
            if (hasDirectVideo && videoRef.current && videoRef.current.duration) {
              videoRef.current.currentTime = ratio * videoRef.current.duration;
              setElapsedSec(videoRef.current.currentTime);
              setProgress(ratio * 100);
            } else {
              const nextSec = Math.round(ratio * effectiveDuration);
              setElapsedSec(nextSec);
              setProgress(ratio * 100);
              if (hasEmbedVideo) postEmbedCommand('seek', nextSec);
            }
          };
          scrubTo(e.clientX);
          const onMove = (ev: PointerEvent) => scrubTo(ev.clientX);
          const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
        }}
        className="group relative flex h-4 w-full cursor-pointer touch-none items-center bg-[#070B08] px-0"
      >
        <div className="relative h-2 w-full bg-white/15 transition-all group-hover:h-2.5">
          <div
            className="h-full bg-[#00FF66] shadow-[0_0_8px_rgba(0,255,102,0.75)]"
            style={{ width: `${Math.min(100, progress)}%` }}
          />
          <span
            className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#050806] bg-[#00FF66] shadow-md transition-transform group-hover:scale-125"
            style={{ left: `${Math.min(100, progress)}%` }}
          />
        </div>
      </div>
    </div>
  );
}
