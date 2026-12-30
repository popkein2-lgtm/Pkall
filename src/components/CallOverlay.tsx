import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  Microphone,
  MicrophoneSlash,
  Phone,
  PhoneDisconnect,
  VideoCamera,
  VideoCameraSlash,
} from '@phosphor-icons/react';
import { apiFetch } from '../lib/api.ts';
import {
  sendFirestoreCallSignal,
  subscribeIncomingCallSignals,
} from '../lib/firestoreCalls.ts';
import type { CallKind, CallSignalPayload, UserProfile } from '../types/pkall.ts';
import { saveCallPermission } from '../utils/callPermissions.ts';
import { CallPermissionNotice } from './CallPermissionNotice.tsx';
import { UserAvatar } from './UserAvatar.tsx';

export interface ActiveCallSession {
  callId: string;
  callKind: CallKind;
  direction: 'outgoing' | 'incoming';
  peerId?: string;
  peerCallUid?: string;
  peerName: string;
  peerAvatar: string;
  groupId?: string;
  groupName?: string;
  initialOffer?: RTCSessionDescriptionInit;
  initialStream?: MediaStream;
}

interface CallOverlayProps {
  currentUser: UserProfile;
  session: ActiveCallSession;
  onClose: () => void;
}

const RTC_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
];

type CallPhase =
  | 'ringing_in'
  | 'calling'
  | 'connecting'
  | 'connected'
  | 'ended'
  | 'declined'
  | 'error';

function formatCallDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function CallOverlay({ currentUser, session, onClose }: CallOverlayProps) {
  const [phase, setPhase] = useState<CallPhase>(
    session.direction === 'incoming' ? 'ringing_in' : 'calling'
  );
  const [statusLabel, setStatusLabel] = useState(
    session.direction === 'incoming'
      ? `Incoming ${session.callKind === 'video' ? 'Video' : 'Audio'} Call`
      : 'Dialing…'
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(session.callKind === 'audio');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [durationSec, setDurationSec] = useState(0);
  const [joinedTogether, setJoinedTogether] = useState(false);
  const [connectedAtLabel, setConnectedAtLabel] = useState('');
  const [hasRemoteStream, setHasRemoteStream] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remotePeerIdRef = useRef<string | undefined>(session.peerId);
  const remoteCallUidRef = useRef<string | undefined>(session.peerCallUid);
  const seenSignalIdsRef = useRef<Set<string>>(new Set());
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const ringIntervalRef = useRef<number | null>(null);
  const durationIntervalRef = useRef<number | null>(null);
  const pollIntervalRef = useRef<number | null>(null);
  const endedRef = useRef(false);

  const stopRingtone = useCallback(() => {
    if (ringIntervalRef.current !== null) {
      window.clearInterval(ringIntervalRef.current);
      ringIntervalRef.current = null;
    }
  }, []);

  const startRingtone = useCallback(
    (incoming: boolean) => {
      stopRingtone();
      const beep = () => {
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (!AudioCtx) return;
          const ctx = new AudioCtx();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = incoming ? 660 : 440;
          gain.gain.setValueAtTime(0.0001, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.04, ctx.currentTime + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.48);
          window.setTimeout(() => void ctx.close().catch(() => {}), 600);
        } catch {
          // Ignore autoplay restrictions gracefully
        }
      };
      beep();
      ringIntervalRef.current = window.setInterval(beep, incoming ? 1600 : 2400);
    },
    [stopRingtone]
  );

  const sendSignal = useCallback(
    async (
      type: CallSignalPayload['type'],
      extra?: {
        toUserId?: string;
        toCallUid?: string;
        sdp?: RTCSessionDescriptionInit;
        candidate?: RTCIceCandidateInit;
      }
    ) => {
      const targetCallUid = extra?.toCallUid || remoteCallUidRef.current;
      const fsSent = targetCallUid
        ? await sendFirestoreCallSignal({
            callId: session.callId,
            callKind: session.callKind,
            type,
            toCallUid: targetCallUid,
            fromName: currentUser.isAdmin
              ? 'Admin pop_Kein'
              : currentUser.displayName || currentUser.username,
            fromAvatar: currentUser.avatarUrl,
            fromAppId: currentUser.id,
            groupId: session.groupId,
            groupName: session.groupName,
            sdp: extra?.sdp,
            candidate: extra?.candidate,
          })
        : false;
      try {
        await apiFetch('/api/calls/signal', {
          method: 'POST',
          body: JSON.stringify({
            callId: session.callId,
            callKind: session.callKind,
            type,
            toUserId: extra?.toUserId || remotePeerIdRef.current || undefined,
            groupId: session.groupId || undefined,
            sdp: extra?.sdp,
            candidate: extra?.candidate,
          }),
        });
      } catch {
        // Firestore signaling stays connected even if server instance is cold
        void fsSent;
      }
    },
    [
      currentUser.avatarUrl,
      currentUser.displayName,
      currentUser.id,
      currentUser.isAdmin,
      currentUser.username,
      session.callId,
      session.callKind,
      session.groupId,
      session.groupName,
    ]
  );

  const teardownMedia = useCallback(() => {
    stopRingtone();
    if (durationIntervalRef.current !== null) {
      window.clearInterval(durationIntervalRef.current);
      durationIntervalRef.current = null;
    }
    if (pollIntervalRef.current !== null) {
      window.clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // Ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
  }, [stopRingtone]);

  const startDurationTimer = useCallback(() => {
    if (durationIntervalRef.current !== null) return;
    durationIntervalRef.current = window.setInterval(() => {
      setDurationSec((s) => s + 1);
    }, 1000);
  }, []);

  const markCallTogether = useCallback(() => {
    stopRingtone();
    setJoinedTogether(true);
    setPhase('connected');
    setStatusLabel('In call together');
    setConnectedAtLabel((prev) =>
      prev ||
      new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    );
    startDurationTimer();
  }, [startDurationTimer, stopRingtone]);

  const acquireLocalMedia = useCallback(
    async (withVideo: boolean, facing: 'user' | 'environment') => {
      const provided = session.initialStream;
      if (provided && provided.getTracks().some((t) => t.readyState === 'live')) {
        saveCallPermission(
          currentUser.id,
          withVideo && provided.getVideoTracks().length > 0 ? 'video' : 'audio',
          true
        );
        if (withVideo && provided.getVideoTracks().length === 0) {
          setCameraOff(true);
        }
        return provided;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Your browser does not support audio/video calling.');
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: withVideo
            ? { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }
            : false,
        });
        saveCallPermission(currentUser.id, withVideo ? 'video' : 'audio', true);
        return stream;
      } catch (err) {
        if (withVideo) {
          try {
            // Gracefully fall back to audio-only if camera permission denied or missing
            const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true });
            saveCallPermission(currentUser.id, 'audio', true);
            setCameraOff(true);
            setStatusLabel('Camera unavailable — audio connected');
            return audioOnly;
          } catch {
            saveCallPermission(currentUser.id, 'video', false);
            throw new Error(
              'Allow Camera and Microphone in your device settings to place a video call.'
            );
          }
        }
        const errName = err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          saveCallPermission(currentUser.id, 'audio', false);
          throw new Error('Allow Microphone in your device settings to place an audio call.');
        }
        throw err;
      }
    },
    [currentUser.id, session.initialStream]
  );

  const createPeerConnection = useCallback(
    (stream: MediaStream) => {
      const pc = new RTCPeerConnection({ iceServers: RTC_ICE_SERVERS });
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void sendSignal('ice', { candidate: event.candidate.toJSON() });
        }
      };

      pc.ontrack = (event) => {
        const [remoteStream] = event.streams;
        if (!remoteStream) return;
        setHasRemoteStream(true);
        if (remoteVideoRef.current && session.callKind === 'video') {
          remoteVideoRef.current.srcObject = remoteStream;
        }
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = remoteStream;
          void remoteAudioRef.current.play().catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          markCallTogether();
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          if (!endedRef.current) {
            setStatusLabel('Reconnecting…');
          }
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [markCallTogether, sendSignal, session.callKind]
  );

  const flushPendingIce = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !pc.remoteDescription) return;
    while (pendingIceRef.current.length > 0) {
      const candidate = pendingIceRef.current.shift();
      if (candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // Ignore stale ICE candidate
        }
      }
    }
  }, []);

  const finishCall = useCallback(
    (finalPhase: CallPhase, label: string, notifyRemote = true) => {
      if (endedRef.current) return;
      endedRef.current = true;
      if (notifyRemote) {
        void sendSignal(finalPhase === 'declined' ? 'decline' : 'hangup');
      }
      teardownMedia();
      setPhase(finalPhase);
      setStatusLabel(label);
      window.setTimeout(() => {
        onClose();
      }, 900);
    },
    [onClose, sendSignal, teardownMedia]
  );

  const startOutgoingCall = useCallback(async () => {
    try {
      startRingtone(false);
      const stream = await acquireLocalMedia(session.callKind === 'video', facingMode);
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      const pc = createPeerConnection(stream);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendSignal('offer', { sdp: offer });
      setStatusLabel('Ringing…');
    } catch (err) {
      stopRingtone();
      setPhase('error');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not access microphone/camera. Please grant permission in your browser.'
      );
      setStatusLabel('Permission Required');
    }
  }, [acquireLocalMedia, createPeerConnection, facingMode, sendSignal, session.callKind, startRingtone, stopRingtone]);

  const handleAcceptIncoming = async () => {
    stopRingtone();
    setPhase('connecting');
    setStatusLabel('Connecting…');
    try {
      const stream = await acquireLocalMedia(session.callKind === 'video', facingMode);
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      const pc = createPeerConnection(stream);
      if (session.initialOffer) {
        await pc.setRemoteDescription(new RTCSessionDescription(session.initialOffer));
        await flushPendingIce();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await sendSignal('answer', {
          toUserId: session.peerId,
          sdp: answer,
        });
        markCallTogether();
      }
    } catch (err) {
      setPhase('error');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Allow microphone/camera access to answer this call.'
      );
      setStatusLabel('Permission Required');
    }
  };

  const processIncomingSignals = useCallback(
    async (
      signals: Array<
        CallSignalPayload & { fromCallUid?: string }
      >
    ) => {
      for (const sig of signals) {
        if (endedRef.current) return;
        if (sig.fromUserId === currentUser.id) continue;
        if (sig.id && seenSignalIdsRef.current.has(sig.id)) continue;
        if (sig.id) seenSignalIdsRef.current.add(sig.id);

        if (!remotePeerIdRef.current && sig.fromUserId) {
          remotePeerIdRef.current = sig.fromUserId;
        }
        if (!remoteCallUidRef.current && sig.fromCallUid) {
          remoteCallUidRef.current = sig.fromCallUid;
        }

        if (sig.type === 'ringing' && session.direction === 'outgoing') {
          setStatusLabel('Ringing…');
        } else if (sig.type === 'answer' && sig.sdp && pcRef.current) {
          if (pcRef.current.signalingState === 'have-local-offer') {
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(sig.sdp));
            await flushPendingIce();
            markCallTogether();
          }
        } else if (sig.type === 'ice' && sig.candidate) {
          if (pcRef.current && pcRef.current.remoteDescription) {
            try {
              await pcRef.current.addIceCandidate(new RTCIceCandidate(sig.candidate));
            } catch {
              // Ignore stale ICE
            }
          } else {
            pendingIceRef.current.push(sig.candidate);
          }
        } else if (sig.type === 'decline') {
          finishCall('declined', 'Call declined', false);
        } else if (sig.type === 'hangup') {
          finishCall('ended', 'Call ended', false);
        }
      }
    },
    [currentUser.id, finishCall, flushPendingIce, markCallTogether, session.direction]
  );

  useEffect(() => {
    endedRef.current = false;
    seenSignalIdsRef.current.clear();
    if (session.direction === 'outgoing') {
      void startOutgoingCall();
    } else {
      startRingtone(true);
      void sendSignal('ringing', {
        toUserId: session.peerId,
        toCallUid: session.peerCallUid,
      });
    }

    const unsubscribeFirestore = subscribeIncomingCallSignals(
      (fsSignals) => {
        void processIncomingSignals(fsSignals);
      },
      session.callId
    );

    pollIntervalRef.current = window.setInterval(async () => {
      if (endedRef.current) return;
      try {
        const res = await apiFetch<{ signals: CallSignalPayload[] }>(
          `/api/calls/poll?callId=${encodeURIComponent(session.callId)}`
        );
        await processIncomingSignals(res.signals);
      } catch {
        // Ignore transient poll glitches
      }
    }, 1000);

    return () => {
      endedRef.current = true;
      unsubscribeFirestore();
      teardownMedia();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.callId]);

  const toggleMic = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !micMuted;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
  };

  const toggleCamera = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const videoTracks = stream.getVideoTracks();
    if (videoTracks.length === 0) return;
    const nextOff = !cameraOff;
    videoTracks.forEach((track) => {
      track.enabled = !nextOff;
    });
    setCameraOff(nextOff);
  };

  const flipCamera = async () => {
    if (session.callKind !== 'video' || !pcRef.current || !localStreamRef.current) return;
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextMode },
      });
      const nextTrack = nextStream.getVideoTracks()[0];
      if (!nextTrack) return;
      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(nextTrack);
      }
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.stop();
        localStreamRef.current?.removeTrack(t);
      });
      localStreamRef.current.addTrack(nextTrack);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      setFacingMode(nextMode);
      setCameraOff(false);
    } catch {
      // Single camera device; ignore cleanly
    }
  };

  const displayTitle = session.groupName || session.peerName;

  return (
    <div className="fixed inset-0 z-[100] flex flex-col justify-between bg-[#050806]/95 text-white backdrop-blur-xl">
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Remote Video Surface (shown for video calls) */}
      {session.callKind === 'video' ? (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`absolute inset-0 h-full w-full object-cover transition-opacity ${
            hasRemoteStream ? 'opacity-100' : 'opacity-0'
          }`}
        />
      ) : null}

      {/* Top Gradient & Call Header */}
      <div className="relative z-10 flex items-center justify-between bg-gradient-to-b from-black/75 via-black/40 to-transparent px-5 py-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-[#00FF66]">
            PK All · {session.groupId ? 'Group ' : ''}
            {session.callKind === 'video' ? 'Video Call' : 'Audio Call'}
          </p>
          <p className="font-display text-lg font-bold text-white">{displayTitle}</p>
        </div>
        {joinedTogether ? (
          <div className="flex flex-col items-end gap-0.5">
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/15 px-3 py-1 font-mono-tabular text-xs font-bold text-[#00FF66]">
              <span className="h-2 w-2 animate-pulse rounded-full bg-[#00FF66]" />
              {formatCallDuration(durationSec)}
            </span>
            {connectedAtLabel ? (
              <span className="text-[10px] font-medium text-neutral-300">
                Since {connectedAtLabel}
              </span>
            ) : null}
          </div>
        ) : (
          <span className="rounded-xl border border-white/15 bg-black/45 px-3 py-1 text-xs font-medium text-neutral-200">
            {statusLabel}
          </span>
        )}
      </div>

      {/* Center Avatar / Waiting State */}
      {(!hasRemoteStream || session.callKind === 'audio') && (
        <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="relative flex items-center justify-center">
            {(phase === 'calling' || phase === 'ringing_in' || phase === 'connecting') && (
              <>
                <span className="absolute h-36 w-36 animate-ping rounded-full bg-[#00FF66]/20" />
                <span className="absolute h-44 w-44 rounded-full border border-[#00FF66]/25" />
              </>
            )}
            <UserAvatar
              src={session.peerAvatar}
              name={displayTitle}
              sizeClass="h-28 w-28"
              textClass="text-4xl"
              className="relative border-2 border-[#00FF66] shadow-2xl shadow-[#00FF66]/20"
            />
          </div>
          <h2 className="mt-5 font-display text-2xl font-bold text-white">{displayTitle}</h2>
          <p className="mt-1 text-sm font-medium text-[#00FF66]">
            {joinedTogether
              ? `In call together · ${formatCallDuration(durationSec)}`
              : statusLabel}
          </p>
          {joinedTogether && connectedAtLabel ? (
            <p className="mt-0.5 text-xs text-neutral-400">Started at {connectedAtLabel}</p>
          ) : null}
          {phase === 'error' ? (
            <div className="mt-4 flex w-full justify-center">
              <CallPermissionNotice
                callKind={session.callKind}
                onRetryAllow={() => {
                  setErrorMsg('');
                  setPhase(session.direction === 'incoming' ? 'ringing_in' : 'calling');
                  if (session.direction === 'outgoing') {
                    void startOutgoingCall();
                  } else {
                    void handleAcceptIncoming();
                  }
                }}
              />
            </div>
          ) : errorMsg ? (
            <p className="mt-3 max-w-sm rounded-xl border border-red-500/40 bg-red-950/60 px-4 py-2.5 text-xs text-red-200">
              {errorMsg}
            </p>
          ) : null}
        </div>
      )}

      {/* Local Video PiP Mirror */}
      {session.callKind === 'video' && (
        <div className="absolute right-4 top-20 z-20 h-36 w-24 overflow-hidden rounded-2xl border-2 border-[#00FF66]/60 bg-black shadow-2xl sm:h-44 sm:w-32">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className={`h-full w-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''} ${
              cameraOff ? 'opacity-20' : 'opacity-100'
            }`}
          />
          {cameraOff ? (
            <div className="absolute inset-0 flex items-center justify-center bg-black/65 text-[10px] font-semibold text-neutral-300">
              Camera Off
            </div>
          ) : null}
        </div>
      )}

      {/* Bottom Controls Bar */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-3 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-6 pb-8 pt-6">
        {phase === 'ringing_in' ? (
          <>
            <button
              type="button"
              onClick={() => finishCall('declined', 'Call declined', true)}
              className="flex h-14 items-center gap-2 rounded-full bg-red-600 px-6 text-sm font-bold text-white shadow-lg shadow-red-600/35 hover:bg-red-500"
            >
              <PhoneDisconnect size={22} weight="fill" />
              Decline
            </button>
            <button
              type="button"
              onClick={() => void handleAcceptIncoming()}
              className="flex h-14 items-center gap-2 rounded-full bg-[#00FF66] px-6 text-sm font-bold text-[#050806] shadow-lg shadow-[#00FF66]/35 hover:bg-[#00E676]"
            >
              <Phone size={22} weight="fill" />
              Accept
            </button>
          </>
        ) : phase === 'error' ? (
          <button
            type="button"
            onClick={() => {
              teardownMedia();
              onClose();
            }}
            className="rounded-full border border-white/20 bg-white/10 px-8 py-3 text-sm font-bold text-white hover:bg-white/20"
          >
            Close
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={toggleMic}
              aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`flex h-13 w-13 items-center justify-center rounded-full border transition-colors ${
                micMuted
                  ? 'border-red-500/60 bg-red-600/30 text-red-200'
                  : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {micMuted ? <MicrophoneSlash size={22} weight="fill" /> : <Microphone size={22} weight="fill" />}
            </button>

            {session.callKind === 'video' ? (
              <>
                <button
                  type="button"
                  onClick={toggleCamera}
                  aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`flex h-13 w-13 items-center justify-center rounded-full border transition-colors ${
                    cameraOff
                      ? 'border-red-500/60 bg-red-600/30 text-red-200'
                      : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {cameraOff ? (
                    <VideoCameraSlash size={22} weight="fill" />
                  ) : (
                    <VideoCamera size={22} weight="fill" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void flipCamera()}
                  aria-label="Flip camera"
                  className="flex h-13 w-13 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white hover:bg-white/20"
                >
                  <ArrowsClockwise size={22} weight="bold" />
                </button>
              </>
            ) : null}

            <button
              type="button"
              onClick={() => finishCall('ended', 'Call ended', true)}
              aria-label="End call"
              className="flex h-14 w-16 items-center justify-center rounded-full bg-red-600 text-white shadow-lg shadow-red-600/35 hover:bg-red-500"
            >
              <PhoneDisconnect size={24} weight="fill" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
