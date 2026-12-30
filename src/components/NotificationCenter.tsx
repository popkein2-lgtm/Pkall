import { useState } from 'react';
import {
  Bell,
  BellRinging,
  ChatCircleDots,
  CheckCircle,
  FilmStrip,
  GameController,
  GearSix,
  MusicNotes,
  Newspaper,
  ShoppingBag,
  SoccerBall,
  Trash,
  VideoCamera,
  X,
} from '@phosphor-icons/react';
import {
  type AppNotificationItem,
  type BrowserNotifPermission,
  getNotificationSettingsGuide,
  requestAppNotificationPermission,
} from '../utils/appNotifications.ts';

interface NotificationCenterModalProps {
  open: boolean;
  permission: BrowserNotifPermission;
  items: AppNotificationItem[];
  onPermissionChange: (next: BrowserNotifPermission) => void;
  onSelectItem: (item: AppNotificationItem) => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
  onOpenPermissions?: () => void;
  onClose: () => void;
}

function CategoryIcon({ category }: { category: AppNotificationItem['category'] }) {
  switch (category) {
    case 'music':
      return <MusicNotes size={17} weight="fill" className="text-[#00FF66]" />;
    case 'market':
      return <ShoppingBag size={17} weight="fill" className="text-[#FF7A00]" />;
    case 'chat':
      return <ChatCircleDots size={17} weight="fill" className="text-[#00FF66]" />;
    case 'news':
      return <Newspaper size={17} weight="fill" className="text-sky-400" />;
    case 'sports':
      return <SoccerBall size={17} weight="fill" className="text-amber-300" />;
    case 'gaming':
      return <GameController size={17} weight="fill" className="text-violet-400" />;
    case 'reel':
      return <VideoCamera size={17} weight="fill" className="text-rose-400" />;
    default:
      return <FilmStrip size={17} weight="fill" className="text-[#00FF66]" />;
  }
}

export function NotificationCenterModal({
  open,
  permission,
  items,
  onPermissionChange,
  onSelectItem,
  onMarkAllRead,
  onClearAll,
  onOpenPermissions,
  onClose,
}: NotificationCenterModalProps) {
  const [showGuide, setShowGuide] = useState(false);

  if (!open) return null;

  const guide = getNotificationSettingsGuide();

  const handleEnable = async () => {
    const next = await requestAppNotificationPermission();
    onPermissionChange(next);
    if (next === 'denied') setShowGuide(true);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border-2 border-[#00FF66]/45 bg-[#0B110D] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 bg-[#050806] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#00FF66]/15 text-[#00FF66]">
              <BellRinging size={20} weight="fill" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold text-white">
                Notifications
              </h2>
              <p className="text-[11px] text-neutral-400">
                Everything new across movies, music, products &amp; chats
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="rounded-lg p-1.5 text-neutral-300 hover:bg-white/10 hover:text-white"
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        <div className="border-b border-white/10 bg-[#07150D] px-5 py-3">
          {permission === 'granted' ? (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-[#00FF66]">
                <CheckCircle size={16} weight="fill" />
                Device alerts are ON
              </span>
              <span className="text-[11px] text-neutral-300">Updated live online</span>
            </div>
          ) : permission === 'unsupported' ? (
            <p className="text-xs text-neutral-300">
              Your new updates appear right here whenever you open PK All online.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-white">
                    {permission === 'denied'
                      ? 'Device popup alerts are blocked — in-app alerts are active'
                      : 'Allow alerts so you never miss anything new'}
                  </p>
                  {permission === 'denied' ? (
                    <p className="mt-0.5 text-[10px] text-[#00FF66]">
                      All new movies, music, news &amp; chats still arrive right here live.
                    </p>
                  ) : null}
                </div>
                {permission === 'default' ? (
                  <button
                    type="button"
                    onClick={() => void handleEnable()}
                    className="rounded-xl bg-[#00FF66] px-3.5 py-1.5 text-xs font-extrabold text-[#050806] hover:bg-[#00E676]"
                  >
                    Allow Now
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleEnable()}
                      className="rounded-xl border border-white/20 bg-[#050806] px-2.5 py-1.5 text-[11px] font-bold text-white hover:border-[#00FF66]"
                    >
                      Check Again
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowGuide((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#00FF66]/50 bg-[#00FF66]/15 px-3 py-1.5 text-[11px] font-bold text-[#00FF66]"
                    >
                      <GearSix size={13} weight="bold" />
                      How to Allow
                    </button>
                  </div>
                )}
              </div>
              {showGuide ? (
                <div className="rounded-xl border border-white/10 bg-[#050806] p-2.5 text-[11px] text-neutral-300">
                  <p className="font-bold text-[#00FF66]">{guide.title}</p>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                    {guide.steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </div>
          )}
          {onOpenPermissions ? (
            <div className="mt-2.5 flex justify-end border-t border-white/10 pt-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPermissions();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-[#050806] px-3 py-1.5 text-[11px] font-bold text-neutral-200 hover:border-[#00FF66] hover:text-[#00FF66]"
              >
                <GearSix size={13} weight="bold" />
                Manage Device Permissions
              </button>
            </div>
          ) : null}
        </div>


        {/* Actions Row */}
        {items.length > 0 ? (
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-2 text-[11px]">
            <button
              type="button"
              onClick={onMarkAllRead}
              className="font-bold text-[#00FF66] hover:underline"
            >
              Mark all as read
            </button>
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex items-center gap-1 font-semibold text-neutral-400 hover:text-rose-300"
            >
              <Trash size={12} weight="bold" />
              Clear all
            </button>
          </div>
        ) : null}

        {/* Notification List */}
        <div className="flex-1 space-y-2 overflow-y-auto p-4">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <Bell size={34} weight="duotone" className="text-neutral-500" />
              <p className="text-sm font-bold text-white">You are all caught up</p>
              <p className="max-w-xs text-xs text-neutral-400">
                New movies, music, Agasobanuye, products, news, and messages will appear here as soon as you connect.
              </p>
            </div>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item)}
                className={`flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition-colors ${
                  item.read
                    ? 'border-white/10 bg-[#050806]/70 hover:border-white/25'
                    : 'border-[#00FF66]/45 bg-[#071A10] hover:border-[#00FF66]'
                }`}
              >
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/60">
                  <CategoryIcon category={item.category} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="line-clamp-1 text-xs font-bold text-white">{item.title}</p>
                    {!item.read ? (
                      <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#00FF66]" />
                    ) : null}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-neutral-300">{item.body}</p>
                  <p className="mt-1 text-[10px] text-neutral-500">
                    {new Date(item.createdAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
