import { useEffect, useState } from 'react';
import {
  CheckCircle,
  Copy,
  GearSix,
  Microphone,
  Prohibit,
  VideoCamera,
  X,
} from '@phosphor-icons/react';
import type { CallKind } from '../types/pkall.ts';
import {
  type MediaPermStatus,
  getDeviceSettingsGuide,
  queryCallMediaStatuses,
} from '../utils/callPermissions.ts';

interface CallPermissionNoticeProps {
  callKind: CallKind;
  onRetryAllow: () => void;
  onDismiss?: () => void;
  compact?: boolean;
}

function PermBadge({ status }: { status: MediaPermStatus }) {
  if (status === 'granted') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#00FF66]">
        <CheckCircle size={13} weight="fill" />
        Allowed
      </span>
    );
  }
  if (status === 'denied') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-300">
        <Prohibit size={13} weight="bold" />
        Blocked
      </span>
    );
  }
  return <span className="text-[11px] font-semibold text-amber-300">Needed</span>;
}

export function CallPermissionNotice({
  callKind,
  onRetryAllow,
  onDismiss,
  compact = false,
}: CallPermissionNoticeProps) {
  const [statuses, setStatuses] = useState<{
    microphone: MediaPermStatus;
    camera: MediaPermStatus;
  }>({ microphone: 'prompt', camera: 'prompt' });
  const [showGuide, setShowGuide] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const guide = getDeviceSettingsGuide(callKind);

  useEffect(() => {
    void queryCallMediaStatuses().then(setStatuses);
  }, [callKind]);

  const handleOpenSettings = () => {
    setShowGuide(true);
    if (!guide.settingsLink) return;
    if (guide.settingsLink.startsWith('app-settings:')) {
      try {
        window.location.href = guide.settingsLink;
      } catch {
        // Fallback guide remains visible
      }
      return;
    }
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(guide.settingsLink).then(() => {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2600);
      }).catch(() => {});
    }
  };

  return (
    <div
      className={`w-full rounded-2xl border border-amber-400/45 bg-[#0B110D] text-left shadow-xl ${
        compact ? 'p-3.5 space-y-3' : 'max-w-sm p-4 space-y-3.5'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-extrabold text-white">
            {callKind === 'video'
              ? 'Allow Camera & Microphone for Video Call'
              : 'Allow Microphone for Audio Call'}
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-400">
            Once allowed, your device remembers it for future calls.
          </p>
        </div>
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss"
            className="rounded-lg p-1 text-neutral-400 hover:text-white"
          >
            <X size={14} weight="bold" />
          </button>
        ) : null}
      </div>

      {/* Explicitly show WHAT permissions are requested */}
      <div className="space-y-2">
        <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#050806] px-3 py-2">
          <div className="flex items-center gap-2.5">
            <Microphone size={16} weight="duotone" className="text-[#00FF66]" />
            <div>
              <p className="text-xs font-bold text-white">Microphone</p>
              <p className="text-[10px] text-neutral-400">Needed so others can hear your voice</p>
            </div>
          </div>
          <PermBadge status={statuses.microphone} />
        </div>

        {callKind === 'video' ? (
          <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#050806] px-3 py-2">
            <div className="flex items-center gap-2.5">
              <VideoCamera size={16} weight="duotone" className="text-[#00FF66]" />
              <div>
                <p className="text-xs font-bold text-white">Camera</p>
                <p className="text-[10px] text-neutral-400">Needed to share your video on the call</p>
              </div>
            </div>
            <PermBadge status={statuses.camera} />
          </div>
        ) : null}
      </div>

      {/* Action Buttons: Allow Now + Open Device Settings */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onRetryAllow}
          className="flex-1 rounded-xl bg-[#00FF66] px-3.5 py-2 text-xs font-extrabold text-[#050806] hover:bg-[#00E676]"
        >
          {callKind === 'video' ? 'Allow Camera & Mic' : 'Allow Microphone'}
        </button>
        <button
          type="button"
          onClick={handleOpenSettings}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/10 px-3.5 py-2 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
        >
          <GearSix size={14} weight="bold" />
          <span>Device Settings</span>
        </button>
      </div>

      {showGuide ? (
        <div className="space-y-1.5 rounded-xl border border-white/10 bg-[#050806] p-3 text-[11px] text-neutral-200">
          <p className="font-bold text-[#00FF66]">{guide.platformLabel}</p>
          <ol className="list-decimal space-y-1 pl-4 text-neutral-300">
            {guide.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          {guide.settingsLink && !guide.settingsLink.startsWith('app-settings:') ? (
            <button
              type="button"
              onClick={handleOpenSettings}
              className="mt-1 inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[10px] font-bold text-white hover:border-[#00FF66]"
            >
              <Copy size={11} weight="bold" />
              {copiedLink ? 'Copied! Paste in address bar' : guide.settingsLinkLabel || 'Copy Link'}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
