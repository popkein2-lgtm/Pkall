import { useState } from 'react';
import {
  ArrowsClockwise,
  BellRinging,
  Camera,
  CaretDown,
  CaretUp,
  CheckCircle,
  GearSix,
  MapPin,
  Microphone,
  Prohibit,
  ShieldCheck,
  X,
} from '@phosphor-icons/react';
import {
  type DevicePermKey,
  type DevicePermStatus,
  type DevicePermissionState,
  PERMISSION_ORDER,
  areAllDevicePermissionsResolved,
  countGrantedPermissions,
  getDevicePermissionsSettingsGuide,
  hasPromptablePermission,
  queryDevicePermissions,
  requestNextPendingPermission,
  requestPermissionByKey,
} from '../utils/devicePermissions.ts';

interface DevicePermissionBannerProps {
  userId?: string;
  permissions: DevicePermissionState;
  showPromptCard?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onPermissionsChange: (next: DevicePermissionState) => void;
  onDismiss: () => void;
}

function StatusLabel({ status }: { status: DevicePermStatus }) {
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
  if (status === 'unsupported') {
    return <span className="text-[11px] font-semibold text-neutral-500">Unavailable</span>;
  }
  return <span className="text-[11px] font-semibold text-amber-300">Optional</span>;
}

const META: Record<
  DevicePermKey,
  { label: string; desc: string; deniedDesc: string; icon: typeof MapPin }
> = {
  notifications: {
    label: 'Notifications',
    desc: 'Popup alerts for new movies, music, news & messages',
    deniedDesc: 'In-app live alerts stay ON; unblock in settings for popups',
    icon: BellRinging,
  },
  location: {
    label: 'Location',
    desc: 'Tailors region & nearby content recommendations',
    deniedDesc: 'Blocked in browser settings; you can still browse everything',
    icon: MapPin,
  },
  camera: {
    label: 'Camera',
    desc: 'Used only when you start video calls or record media',
    deniedDesc: 'Blocked in browser settings; unblock to make video calls',
    icon: Camera,
  },
  microphone: {
    label: 'Microphone',
    desc: 'Used only for voice calls and voice notes in chat',
    deniedDesc: 'Blocked in browser settings; unblock to send voice notes',
    icon: Microphone,
  },
};

export function DevicePermissionBanner({
  userId,
  permissions,
  showPromptCard = true,
  open,
  onOpenChange,
  onPermissionsChange,
  onDismiss,
}: DevicePermissionBannerProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [requesting, setRequesting] = useState<'next' | DevicePermKey | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const isSheetOpen = open ?? internalOpen;
  const setSheetOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    else setInternalOpen(next);
  };

  const allResolved = areAllDevicePermissionsResolved(permissions);
  const hasDenied = PERMISSION_ORDER.some((k) => permissions[k] === 'denied');
  const hasPromptable = hasPromptablePermission(permissions);
  const grantedCount = countGrantedPermissions(permissions);
  const guide = getDevicePermissionsSettingsGuide();

  const nextPendingKey = PERMISSION_ORDER.find((k) => permissions[k] === 'prompt') || null;

  const handleAllowOne = async (kind: DevicePermKey) => {
    setRequesting(kind);
    const status = await requestPermissionByKey(kind, userId);
    const next: DevicePermissionState = { ...permissions, [kind]: status };
    onPermissionsChange(next);
    setRequesting(null);
    if (status === 'denied') {
      setShowGuide(true);
    }
  };

  const handleAllowNext = async () => {
    if (!nextPendingKey) return;
    setRequesting('next');
    const result = await requestNextPendingPermission(permissions, userId);
    onPermissionsChange(result.next);
    setRequesting(null);
    if (result.status === 'denied') {
      setShowGuide(true);
    }
  };

  const handleRecheck = async () => {
    setRefreshing(true);
    const refreshed = await queryDevicePermissions();
    onPermissionsChange(refreshed);
    setRefreshing(false);
  };

  // On-demand permission manager modal/sheet
  if (isSheetOpen) {
    return (
      <div
        className="fixed inset-0 z-[75] flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Device permissions"
        onClick={(e) => {
          if (e.target === e.currentTarget) setSheetOpen(false);
        }}
      >
        <div className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-[#00FF66]/40 bg-[#0B110D] shadow-[0_20px_60px_rgba(0,0,0,0.85)]">
          <div className="flex items-center justify-between border-b border-white/10 bg-[#050806] px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#00FF66]/15 text-[#00FF66]">
                <ShieldCheck size={20} weight="fill" />
              </div>
              <div>
                <h2 className="font-display text-base font-extrabold text-white">
                  Device Permissions
                </h2>
                <p className="text-[11px] text-neutral-400">
                  {grantedCount} of 4 enabled — choose only what you need
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              aria-label="Close device permissions"
              className="rounded-lg p-1.5 text-neutral-300 hover:bg-white/10 hover:text-white"
            >
              <X size={18} weight="bold" />
            </button>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
            <p className="text-xs leading-relaxed text-neutral-300">
              Each permission is requested one at a time when you tap Allow. You can skip any item and change your choice later.
            </p>

            <div className="space-y-2">
              {PERMISSION_ORDER.map((key) => {
                const info = META[key];
                const Icon = info.icon;
                const status = permissions[key];
                const isNext = nextPendingKey === key;
                return (
                  <div
                    key={key}
                    className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 transition-colors ${
                      isNext && requesting === null
                        ? 'border-[#00FF66]/45 bg-[#071A10]/60'
                        : 'border-white/10 bg-[#050806]'
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#00FF66]/10 text-[#00FF66]">
                        <Icon size={17} weight="duotone" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs font-bold text-white">{info.label}</p>
                          <StatusLabel status={status} />
                        </div>
                        <p className="mt-0.5 text-[11px] leading-snug text-neutral-400">
                          {status === 'denied' ? info.deniedDesc : info.desc}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {status === 'prompt' ? (
                        <button
                          type="button"
                          disabled={requesting !== null}
                          onClick={() => void handleAllowOne(key)}
                          className="rounded-xl bg-[#00FF66] px-3 py-1.5 text-[11px] font-extrabold text-[#050806] hover:bg-[#00E676] disabled:opacity-50"
                        >
                          {requesting === key ? 'Asking…' : 'Allow'}
                        </button>
                      ) : status === 'denied' ? (
                        <button
                          type="button"
                          disabled={requesting !== null}
                          onClick={() => void handleAllowOne(key)}
                          className="rounded-xl border border-white/20 bg-[#0B110D] px-2.5 py-1.5 text-[11px] font-bold text-neutral-200 hover:border-[#00FF66] disabled:opacity-50"
                        >
                          {requesting === key ? '…' : 'Retry'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {hasDenied ? (
              <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3">
                <button
                  type="button"
                  onClick={() => setShowGuide((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 text-left text-xs font-bold text-amber-200"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <GearSix size={14} weight="bold" />
                    How to unblock in browser or phone settings
                  </span>
                  {showGuide ? <CaretUp size={14} /> : <CaretDown size={14} />}
                </button>
                {showGuide ? (
                  <div className="mt-2 border-t border-white/10 pt-2 text-[11px] text-neutral-200">
                    <p className="font-bold text-[#00FF66]">{guide.title}</p>
                    <ol className="mt-1 list-decimal space-y-1 pl-4 text-neutral-300">
                      {guide.steps.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#050806] px-4 py-3">
            <button
              type="button"
              onClick={() => void handleRecheck()}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs font-bold text-neutral-200 hover:border-[#00FF66] disabled:opacity-60"
            >
              <ArrowsClockwise size={14} className={refreshing ? 'animate-spin' : ''} />
              Refresh Status
            </button>

            <div className="flex items-center gap-2">
              {hasPromptable && nextPendingKey ? (
                <button
                  type="button"
                  disabled={requesting !== null}
                  onClick={() => void handleAllowNext()}
                  className="rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-extrabold text-[#050806] hover:bg-[#00E676] disabled:opacity-60"
                >
                  {requesting === 'next'
                    ? 'Asking…'
                    : `Allow ${META[nextPendingKey].label}`}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  className="rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-extrabold text-[#050806] hover:bg-[#00E676]"
                >
                  Done
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Calm, non-blocking bottom floating prompt when unresolved & not dismissed
  if (!showPromptCard || allResolved) return null;

  return (
    <div className="fixed bottom-20 left-3 right-3 z-40 sm:left-auto sm:right-4 sm:w-[360px]">
      <div className="flex items-start gap-3 rounded-2xl border border-[#00FF66]/45 bg-[#0B110D]/95 p-3.5 shadow-[0_14px_40px_rgba(0,0,0,0.75)] backdrop-blur-md">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#00FF66]/15 text-[#00FF66]">
          <ShieldCheck size={20} weight="fill" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="font-display text-xs font-extrabold text-white">
              Enable device features
            </p>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Not now"
              className="-mr-1 -mt-0.5 rounded-lg p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
            >
              <X size={14} weight="bold" />
            </button>
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-neutral-300">
            Turn on alerts, location, camera, or mic individually whenever you want them.
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="rounded-lg bg-[#00FF66] px-3 py-1.5 text-[11px] font-extrabold text-[#050806] hover:bg-[#00E676]"
            >
              Manage
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-[11px] font-bold text-neutral-300 hover:border-white/30 hover:text-white"
            >
              Not now
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
