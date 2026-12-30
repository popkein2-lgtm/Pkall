import type { MarketProduct, MediaItem, PageId } from '../types/pkall.ts';

export type BrowserNotifPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export interface AppNotificationItem {
  id: string;
  title: string;
  body: string;
  category: 'movie' | 'music' | 'agasobanuye' | 'reel' | 'market' | 'chat' | 'news' | 'sports' | 'gaming';
  targetPage: PageId;
  targetMediaId?: string;
  createdAt: number;
  read: boolean;
}

const SEEN_IDS_KEY = 'pkall-notif-seen-ids-v1';
const INBOX_KEY = 'pkall-notif-inbox-v1';
const INITIALIZED_KEY = 'pkall-notif-initialized-v1';
const MAX_INBOX = 40;
const MAX_SEEN = 500;

export function isEmbeddedContext(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function getNotificationPermissionState(): BrowserNotifPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestAppNotificationPermission(): Promise<BrowserNotifPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function loadAppNotifications(): AppNotificationItem[] {
  try {
    const raw = localStorage.getItem(INBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AppNotificationItem[];
    return Array.isArray(parsed) ? parsed.slice(0, MAX_INBOX) : [];
  } catch {
    return [];
  }
}

function saveAppNotifications(items: AppNotificationItem[]): void {
  try {
    localStorage.setItem(INBOX_KEY, JSON.stringify(items.slice(0, MAX_INBOX)));
  } catch {
    // Ignore storage errors
  }
}

function loadSeenIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_IDS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveSeenIds(ids: Set<string>): void {
  try {
    const arr = Array.from(ids).slice(-MAX_SEEN);
    localStorage.setItem(SEEN_IDS_KEY, JSON.stringify(arr));
  } catch {
    // Ignore storage errors
  }
}

export function sendBrowserNotification(title: string, body: string, tag?: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      tag: tag || title,
    });
  } catch {
    // Some mobile browsers require ServiceWorkerRegistration; in-app inbox still shows it
  }
}

export function pushAppNotification(
  entry: Omit<AppNotificationItem, 'read'>
): AppNotificationItem[] {
  const existing = loadAppNotifications();
  if (existing.some((n) => n.id === entry.id)) {
    return existing;
  }
  const next: AppNotificationItem[] = [{ ...entry, read: false }, ...existing].slice(0, MAX_INBOX);
  saveAppNotifications(next);
  sendBrowserNotification(entry.title, entry.body, entry.id);
  return next;
}

export function markAllAppNotificationsRead(): AppNotificationItem[] {
  const next = loadAppNotifications().map((item) => ({ ...item, read: true }));
  saveAppNotifications(next);
  return next;
}

export function markAppNotificationRead(id: string): AppNotificationItem[] {
  const next = loadAppNotifications().map((item) =>
    item.id === id ? { ...item, read: true } : item
  );
  saveAppNotifications(next);
  return next;
}

export function clearAppNotifications(): AppNotificationItem[] {
  saveAppNotifications([]);
  return [];
}

function mapMediaToNotifCategory(kind: MediaItem['kind']): {
  category: AppNotificationItem['category'];
  label: string;
  page: PageId;
} {
  switch (kind) {
    case 'agasobanuye':
      return { category: 'agasobanuye', label: 'New Agasobanuye', page: 'agasobanuye' };
    case 'music_audio':
      return { category: 'music', label: 'New Song', page: 'music' };
    case 'music_video':
      return { category: 'music', label: 'New Music Video', page: 'music' };
    case 'reel':
      return { category: 'reel', label: 'New Reel', page: 'video' };
    case 'gaming':
      return { category: 'gaming', label: 'New Gaming Video', page: 'gaming' };
    case 'sports_player':
      return { category: 'sports', label: 'New Sports Highlight', page: 'sports' };
    case 'news':
      return { category: 'news', label: 'New Entertainment News', page: 'home' };
    default:
      return { category: 'movie', label: 'New Movie / Trailer', page: 'video' };
  }
}

/**
 * Checks incoming media and market products for genuinely new items and records
 * in-app updates whenever online.
 */
export function detectNewContentNotifications(
  media: MediaItem[],
  products: MarketProduct[]
): { inbox: AppNotificationItem[]; addedCount: number } {
  const seen = loadSeenIds();
  let initialized = false;
  try {
    initialized = localStorage.getItem(INITIALIZED_KEY) === '1';
  } catch {
    initialized = false;
  }

  let inbox = loadAppNotifications();
  let addedCount = 0;

  if (!initialized) {
    // Seed existing catalog silently on first open, while highlighting the 3 newest items in inbox
    for (const item of media) seen.add(`media:${item.id}`);
    for (const prod of products) seen.add(`market:${prod.id}`);
    saveSeenIds(seen);
    try {
      localStorage.setItem(INITIALIZED_KEY, '1');
    } catch {
      // Ignore
    }
    const latestMedia = [...media].sort((a, b) => b.createdAt - a.createdAt).slice(0, 2);
    const latestProd = [...products].sort((a, b) => b.createdAt - a.createdAt).slice(0, 1);
    for (const item of latestMedia) {
      const meta = mapMediaToNotifCategory(item.kind);
      inbox = [
        {
          id: `media:${item.id}`,
          title: `${meta.label}: ${item.title}`,
          body: item.subtitle || item.category || 'Tap to watch now on PK All',
          category: meta.category,
          targetPage: meta.page,
          targetMediaId: item.id,
          createdAt: item.createdAt || Date.now(),
          read: false,
        },
        ...inbox.filter((n) => n.id !== `media:${item.id}`),
      ].slice(0, MAX_INBOX);
    }
    for (const p of latestProd) {
      const marketNotif: AppNotificationItem = {
        id: `market:${p.id}`,
        title: `New Product: ${p.title}`,
        body: `${p.currency} ${Number(p.price || 0).toLocaleString()} · ${p.location}`,
        category: 'market',
        targetPage: 'market',
        createdAt: p.createdAt || Date.now(),
        read: false,
      };
      inbox = [marketNotif, ...inbox.filter((n) => n.id !== marketNotif.id)].slice(0, MAX_INBOX);
    }
    saveAppNotifications(inbox);
    return { inbox, addedCount: inbox.length };
  }

  // Subsequent refreshes: notify for every single new item!
  const newMedia = media.filter((m) => m.id && !seen.has(`media:${m.id}`));
  const newProducts = products.filter((p) => p.id && !seen.has(`market:${p.id}`));

  for (const m of newMedia.slice(0, 5)) {
    seen.add(`media:${m.id}`);
    const meta = mapMediaToNotifCategory(m.kind);
    inbox = pushAppNotification({
      id: `media:${m.id}`,
      title: `${meta.label}: ${m.title}`,
      body: m.subtitle || m.category || 'Available now on PK All',
      category: meta.category,
      targetPage: meta.page,
      targetMediaId: m.id,
      createdAt: m.createdAt || Date.now(),
    });
    addedCount += 1;
  }
  for (const m of newMedia.slice(5)) {
    seen.add(`media:${m.id}`);
  }

  for (const p of newProducts.slice(0, 5)) {
    seen.add(`market:${p.id}`);
    inbox = pushAppNotification({
      id: `market:${p.id}`,
      title: `New Product: ${p.title}`,
      body: `${p.currency} ${Number(p.price || 0).toLocaleString()} · ${p.location}`,
      category: 'market',
      targetPage: 'market',
      createdAt: p.createdAt || Date.now(),
    });
    addedCount += 1;
  }
  for (const p of newProducts.slice(5)) {
    seen.add(`market:${p.id}`);
  }

  if (newMedia.length > 0 || newProducts.length > 0) {
    saveSeenIds(seen);
  }
  return { inbox, addedCount };
}

export function getNotificationSettingsGuide(): { title: string; steps: string[] } {
  const embedded = isEmbeddedContext();
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (embedded) {
    return {
      title: 'Open PK All in Full Tab for Device Alerts',
      steps: [
        'Embedded preview windows block browser notification popups by default.',
        'In-app live alerts are already ON here so you still see every new update.',
        'To enable device banner notifications, open PK All directly in its own browser tab and click Allow.',
      ],
    };
  }
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return {
      title: 'Enable Notifications on iPhone / iPad',
      steps: [
        'Open Settings → Safari (or your browser) → Notifications.',
        'Switch Allow Notifications ON.',
        'Return to PK All and tap Check Again.',
      ],
    };
  }
  if (/Android/i.test(ua)) {
    return {
      title: 'Enable Notifications on Android',
      steps: [
        'Tap the lock/tune icon next to the website address.',
        'Tap Permissions → Notifications → Allow.',
        'Or open Phone Settings → Apps → Browser → Notifications → Allow.',
      ],
    };
  }
  return {
    title: 'Enable Notifications in Browser Settings',
    steps: [
      'Click the lock / site settings icon at the left of the address bar.',
      'Change Notifications from Block to Allow.',
      'Refresh this page or tap Check Again.',
    ],
  };
}
