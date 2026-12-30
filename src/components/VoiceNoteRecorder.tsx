import { useEffect, useRef, useState } from 'react';
import {
  Microphone,
  PaperPlaneTilt,
  Pause,
  Play,
  Stop,
  Trash,
} from '@phosphor-icons/react';
import type { PublicRuntimeConfig } from '../types/pkall.ts';

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode audio recording.'));
    reader.readAsDataURL(blob);
  });
}

async function uploadVoiceBlob(
  blob: Blob,
  mimeType: string,
  runtimeConfig: PublicRuntimeConfig | null
): Promise<string> {
  const cloudName = runtimeConfig?.cloudinaryCloudName;
  const preset = runtimeConfig?.cloudinaryUploadPreset;
  if (cloudName && preset) {
    try {
      const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm';
      const form = new FormData();
      form.append('file', blob, `voice-note-${Date.now()}.${ext}`);
      form.append('upload_preset', preset);
      // Cloudinary accepts audio files under the /video/upload endpoint.
      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/video/upload`,
        { method: 'POST', body: form }
      );
      if (res.ok) {
        const data = (await res.json()) as { secure_url?: string };
        if (data.secure_url) return data.secure_url;
      }
    } catch {
      // Fallback cleanly to inline data URL below
    }
  }
  return blobToDataUrl(blob);
}

interface VoiceNoteRecorderProps {
  runtimeConfig: PublicRuntimeConfig | null;
  disabled?: boolean;
  onSendVoiceNote: (audioUrl: string, durationSec: number) => Promise<void>;
  onRecordingChange?: (isRecording: boolean) => void;
}

const MAX_RECORDING_SECONDS = 120;

export function VoiceNoteRecorder({
  runtimeConfig,
  disabled,
  onSendVoiceNote,
  onRecordingChange,
}: VoiceNoteRecorderProps) {
  const [state, setState] = useState<'idle' | 'recording' | 'preview' | 'sending'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [levels, setLevels] = useState<number[]>(() => Array(14).fill(0.18));
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewMime, setPreviewMime] = useState('audio/webm');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const cancelNextStopRef = useRef(false);
  const sendAfterStopRef = useRef(false);
  const durationRef = useRef(0);

  const stopAudioMeter = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  const stopStreamTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const cleanupPreview = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl('');
    }
    setPreviewBlob(null);
  };

  useEffect(() => {
    return () => {
      clearTimer();
      stopAudioMeter();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        cancelNextStopRef.current = true;
        mediaRecorderRef.current.stop();
      }
      stopStreamTracks();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notifyRecording = (active: boolean) => {
    onRecordingChange?.(active);
  };

  const startRecording = async () => {
    setErrorMsg('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Voice recording is not supported on this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      cancelNextStopRef.current = false;
      sendAfterStopRef.current = false;
      durationRef.current = 0;

      const mime = pickSupportedAudioMime();
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 })
        : new MediaRecorder(stream);
      const effectiveMime = recorder.mimeType || mime || 'audio/webm';
      setPreviewMime(effectiveMime);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        clearTimer();
        stopAudioMeter();
        stopStreamTracks();

        if (cancelNextStopRef.current) {
          cancelNextStopRef.current = false;
          sendAfterStopRef.current = false;
          chunksRef.current = [];
          setSeconds(0);
          setState('idle');
          notifyRecording(false);
          return;
        }

        const blob = new Blob(chunksRef.current, { type: effectiveMime });
        chunksRef.current = [];
        const recordedDuration = Math.max(1, durationRef.current);

        if (blob.size < 120) {
          setErrorMsg('Recording was too short. Try holding a little longer.');
          setState('idle');
          setSeconds(0);
          notifyRecording(false);
          return;
        }

        if (sendAfterStopRef.current) {
          sendAfterStopRef.current = false;
          setState('sending');
          try {
            const url = await uploadVoiceBlob(blob, effectiveMime, runtimeConfig);
            await onSendVoiceNote(url, recordedDuration);
            setState('idle');
            setSeconds(0);
            notifyRecording(false);
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Unable to send voice note.');
            setState('idle');
            setSeconds(0);
            notifyRecording(false);
          }
          return;
        }

        const url = URL.createObjectURL(blob);
        setPreviewBlob(blob);
        setPreviewUrl(url);
        setState('preview');
      };

      mediaRecorderRef.current = recorder;
      recorder.start(200);
      setSeconds(0);
      setState('recording');
      notifyRecording(true);

      // Live audio waveform visualization
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteFrequencyData(data);
            const bars = Array.from({ length: 14 }, (_, idx) => {
              const value = data[idx % data.length] || 0;
              return Math.max(0.16, Math.min(1, value / 210));
            });
            setLevels(bars);
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }
      } catch {
        // Level meter is decorative; recording still works without it
      }

      timerRef.current = window.setInterval(() => {
        durationRef.current += 1;
        setSeconds(durationRef.current);
        if (durationRef.current >= MAX_RECORDING_SECONDS) {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            mediaRecorderRef.current.stop();
          }
        }
      }, 1000);
    } catch {
      stopStreamTracks();
      setErrorMsg('Allow microphone access in your browser to send voice notes.');
      setState('idle');
      notifyRecording(false);
    }
  };

  const handleCancel = () => {
    setErrorMsg('');
    if (state === 'recording' && mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      cancelNextStopRef.current = true;
      mediaRecorderRef.current.stop();
      return;
    }
    cleanupPreview();
    setSeconds(0);
    setState('idle');
    notifyRecording(false);
  };

  const handleStopToPreview = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      sendAfterStopRef.current = false;
      mediaRecorderRef.current.stop();
    }
  };

  const handleStopAndSend = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      sendAfterStopRef.current = true;
      mediaRecorderRef.current.stop();
    }
  };

  const handleSendPreview = async () => {
    if (!previewBlob) return;
    setState('sending');
    setErrorMsg('');
    try {
      const url = await uploadVoiceBlob(previewBlob, previewMime, runtimeConfig);
      await onSendVoiceNote(url, Math.max(1, durationRef.current || seconds));
      cleanupPreview();
      setSeconds(0);
      setState('idle');
      notifyRecording(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send voice note.');
      setState('preview');
    }
  };

  if (state === 'recording') {
    return (
      <div className="flex w-full items-center gap-2 rounded-xl border border-red-500/45 bg-red-950/35 px-3 py-2">
        <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-red-500" />
        <span className="font-mono-tabular shrink-0 text-xs font-bold text-red-200">
          {formatSeconds(seconds)}
        </span>
        <div className="flex h-6 min-w-0 flex-1 items-center justify-center gap-0.5 overflow-hidden">
          {levels.map((lv, i) => (
            <span
              key={i}
              className="w-1 rounded-full bg-[#00FF66] transition-all duration-75"
              style={{ height: `${Math.round(lv * 22)}px` }}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={handleCancel}
          title="Cancel recording"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-black/40 text-neutral-300 hover:text-red-300"
        >
          <Trash size={15} weight="duotone" />
        </button>
        <button
          type="button"
          onClick={handleStopToPreview}
          title="Stop and preview"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-black/40 text-white hover:border-[#00FF66]"
        >
          <Stop size={15} weight="fill" />
        </button>
        <button
          type="button"
          onClick={handleStopAndSend}
          title="Send voice note"
          className="flex h-8 items-center gap-1 rounded-lg bg-[#00FF66] px-2.5 text-xs font-bold text-[#050806]"
        >
          <PaperPlaneTilt size={14} weight="fill" />
          Send
        </button>
      </div>
    );
  }

  if (state === 'preview' && previewUrl) {
    return (
      <div className="flex w-full items-center gap-2 rounded-xl border border-[#00FF66]/40 bg-[#0B110D] px-3 py-2">
        <div className="min-w-0 flex-1">
          <VoiceNotePlayer src={previewUrl} duration={seconds} isMine={false} compact />
        </div>
        <button
          type="button"
          onClick={handleCancel}
          title="Discard voice note"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 text-neutral-300 hover:text-red-300"
        >
          <Trash size={15} weight="duotone" />
        </button>
        <button
          type="button"
          onClick={() => void handleSendPreview()}
          className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#00FF66] px-3 text-xs font-bold text-[#050806]"
        >
          <PaperPlaneTilt size={14} weight="fill" />
          Send
        </button>
      </div>
    );
  }

  if (state === 'sending') {
    return (
      <div className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#00FF66]/35 bg-[#0B110D] px-3 py-2.5 text-xs font-semibold text-[#00FF66]">
        Sending voice note…
      </div>
    );
  }

  return (
    <div className="relative flex shrink-0 items-center">
      <button
        type="button"
        disabled={disabled}
        title="Record voice note"
        onClick={() => void startRecording()}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#0B110D] text-neutral-300 transition-colors hover:border-[#00FF66]/55 hover:text-[#00FF66] disabled:opacity-50"
      >
        <Microphone size={18} weight="duotone" />
      </button>
      {errorMsg ? (
        <div className="absolute bottom-12 right-0 z-20 w-56 rounded-xl border border-red-500/40 bg-[#1A0B0B] p-2 text-[11px] text-red-200 shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              className="text-red-300 hover:text-white"
            >
              ×
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface VoiceNotePlayerProps {
  src: string;
  duration?: number;
  isMine: boolean;
  compact?: boolean;
}

const WAVEFORM_HEIGHTS = [35, 58, 42, 85, 65, 96, 52, 74, 46, 88, 60, 78, 40, 68, 50, 82, 38, 64];

export function VoiceNotePlayer({ src, duration, isMine, compact }: VoiceNotePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalTime, setTotalTime] = useState(duration || 0);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => {
      setCurrentTime(audio.currentTime || 0);
      const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : totalTime;
      if (d > 0) setProgress(Math.min(1, audio.currentTime / d));
    };
    const onLoaded = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalTime(audio.duration);
      }
    };
    const onEnded = () => {
      setPlaying(false);
      setProgress(0);
      setCurrentTime(0);
    };
    const onPause = () => setPlaying(false);
    const onPlay = () => setPlaying(true);

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('play', onPlay);
    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('play', onPlay);
    };
  }, [totalTime]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
    } else {
      void audio.play().catch(() => setPlaying(false));
    }
  };

  const handleSeek = (ratio: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : totalTime;
    if (d > 0) {
      audio.currentTime = ratio * d;
      setProgress(ratio);
    }
  };

  return (
    <div
      className={`flex items-center gap-2.5 ${compact ? '' : 'min-w-[200px] sm:min-w-[230px]'}`}
    >
      <audio ref={audioRef} src={src} preload="metadata" className="hidden" />
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95 ${
          isMine
            ? 'bg-[#050806] text-[#00FF66]'
            : 'bg-[#00FF66] text-[#050806]'
        }`}
      >
        {playing ? <Pause size={15} weight="fill" /> : <Play size={15} weight="fill" />}
      </button>

      <div className="min-w-0 flex-1 space-y-1">
        <div
          className="flex h-6 cursor-pointer items-center gap-0.5"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            handleSeek(ratio);
          }}
        >
          {WAVEFORM_HEIGHTS.map((h, i) => {
            const barRatio = i / WAVEFORM_HEIGHTS.length;
            const active = barRatio <= progress;
            return (
              <span
                key={i}
                className={`flex-1 rounded-full transition-colors ${
                  isMine
                    ? active
                      ? 'bg-[#050806]'
                      : 'bg-[#050806]/30'
                    : active
                      ? 'bg-[#00FF66]'
                      : 'bg-white/25'
                }`}
                style={{ height: `${Math.round((h / 100) * 20)}px` }}
              />
            );
          })}
        </div>
        <div
          className={`flex items-center justify-between font-mono-tabular text-[10px] ${
            isMine ? 'text-[#050806]/75' : 'text-neutral-400'
          }`}
        >
          <span>{playing ? formatSeconds(currentTime) : 'Voice note'}</span>
          <span>{formatSeconds(totalTime || duration || 0)}</span>
        </div>
      </div>
    </div>
  );
}
