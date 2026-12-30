import { saveCallPermission } from './callPermissions.ts';
import {
  getNotificationPermissionState,
  requestAppNotificationPermission,
} from './appNotifications.ts';

export type DevicePermStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';
export type DevicePermKey = 'notifications' | 'location' | 'camera' | 'microphone';

export interface DevicePermissionState {
  location: DevicePermStatus;
  camera: DevicePermStatus;
  microphone: DevicePermStatus;
  notifications: DevicePermStatus;
}

export const PERMISSION_ORDER: DevicePermKey[] = [
  'notifications',
  'location',
  'camera',
  'microphone',
];

const DISMISSED_BANNER_KEY = 'pkall-device-perm-prompt-dismissed-v3';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function isDevicePermBannerDismissed(): boolean {
  try {
    const raw = localStorage.getItem(DISMISSED_BANNER_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || Date.now() - ts > DISMISS_TTL_MS) {
      localStorage.removeItem(DISMISSED_BANNER_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function dismissDevicePermBanner(): void {
  try {
    localStorage.setItem(DISMISSED_BANNER_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
}

export function isDevicePermBannerDismissedForSession(): boolean {
  return isDevicePermBannerDismissed();
}

export function dismissDevicePermBannerForSession(): void {
  dismissDevicePermBanner();
}

export function areAllDevicePermissionsResolved(state: DevicePermissionState): boolean {
  const isDone = (s: DevicePermStatus) => s === 'granted' || s === 'unsupported';
  return (
    isDone(state.location) &&
    isDone(state.camera) &&
    isDone(state.microphone) &&
    isDone(state.notifications)
  );
}

export function hasPromptablePermission(state: DevicePermissionState): boolean {
  return PERMISSION_ORDER.some((key) => state[key] === 'prompt');
}

export function countGrantedPermissions(state: DevicePermissionState): number {
  return PERMISSION_ORDER.filter((key) => state[key] === 'granted').length;
}

function mapNotifPerm(raw: 'granted' | 'denied' | 'default' | 'unsupported'): DevicePermStatus {
  if (raw === 'granted' || raw === 'denied' || raw === 'unsupported') return raw;
  return 'prompt';
}

export async function queryDevicePermissions(): Promise<DevicePermissionState> {
  const hasGeo =
    typeof navigator !== 'undefined' && typeof navigator.geolocation?.getCurrentPosition === 'function';
  const hasMedia =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function';

  const result: DevicePermissionState = {
    location: hasGeo ? 'prompt' : 'unsupported',
    camera: hasMedia ? 'prompt' : 'unsupported',
    microphone: hasMedia ? 'prompt' : 'unsupported',
    notifications: mapNotifPerm(getNotificationPermissionState()),
  };

  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return result;
  }

  await Promise.all([
    hasGeo
      ? navigator.permissions
          .query({ name: 'geolocation' as PermissionName })
          .then((s) => {
            if (s.state === 'granted' || s.state === 'denied' || s.state === 'prompt') {
              result.location = s.state;
            }
          })
          .catch(() => {})
      : Promise.resolve(),
    hasMedia
      ? navigator.permissions
          .query({ name: 'camera' as PermissionName })
          .then((s) => {
            if (s.state === 'granted' || s.state === 'denied' || s.state === 'prompt') {
              result.camera = s.state;
            }
          })
          .catch(() => {})
      : Promise.resolve(),
    hasMedia
      ? navigator.permissions
          .query({ name: 'microphone' as PermissionName })
          .then((s) => {
            if (s.state === 'granted' || s.state === 'denied' || s.state === 'prompt') {
              result.microphone = s.state;
            }
          })
          .catch(() => {})
      : Promise.resolve(),
  ]);

  return result;
}

export function requestLocationPermission(): Promise<DevicePermStatus> {
  if (typeof navigator === 'undefined' || !navigator.geolocation?.getCurrentPosition) {
    return Promise.resolve('unsupported');
  }
  return new Promise((resolve) => {
    try {
      navigator.geolocation.getCurrentPosition(
        () => resolve('granted'),
        (err) => {
          if (err?.code === err.PERMISSION_DENIED) {
            resolve('denied');
          } else {
            resolve('granted');
          }
        },
        { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 }
      );
    } catch {
      resolve('denied');
    }
  });
}

export async function requestCameraPermission(userId?: string): Promise<DevicePermStatus> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    stream.getTracks().forEach((track) => track.stop());
    return 'granted';
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      if (userId) saveCallPermission(userId, 'video', false);
      return 'denied';
    }
    if (name === 'NotFoundError') {
      return 'unsupported';
    }
    return 'prompt';
  }
}

export async function requestMicrophonePermission(userId?: string): Promise<DevicePermStatus> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    if (userId) saveCallPermission(userId, 'audio', true);
    return 'granted';
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      if (userId) saveCallPermission(userId, 'audio', false);
      return 'denied';
    }
    if (name === 'NotFoundError') {
      return 'unsupported';
    }
    return 'prompt';
  }
}

export async function requestNotificationPermissionStatus(): Promise<DevicePermStatus> {
  const result = await requestAppNotificationPermission();
  return mapNotifPerm(result);
}

export async function requestPermissionByKey(
  key: DevicePermKey,
  userId?: string
): Promise<DevicePermStatus> {
  if (key === 'location') return requestLocationPermission();
  if (key === 'camera') return requestCameraPermission(userId);
  if (key === 'microphone') return requestMicrophonePermission(userId);
  return requestNotificationPermissionStatus();
}

export async function requestNextPendingPermission(
  current: DevicePermissionState,
  userId?: string
): Promise<{
  key: DevicePermKey | null;
  status: DevicePermStatus | null;
  next: DevicePermissionState;
}> {
  const nextKey = PERMISSION_ORDER.find((k) => current[k] === 'prompt') || null;
  if (!nextKey) {
    return { key: null, status: null, next: current };
  }
  const status = await requestPermissionByKey(nextKey, userId);
  return {
    key: nextKey,
    status,
    next: { ...current, [nextKey]: status },
  };
}

export function subscribeToPermissionChanges(
  onChange: (next: DevicePermissionState) => void
): () => void {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return () => {};
  }
  let active = true;
  const cleanups: Array<() => void> = [];
  const names: PermissionName[] = [
    'geolocation' as PermissionName,
    'camera' as PermissionName,
    'microphone' as PermissionName,
    'notifications' as PermissionName,
  ];

  const notify = () => {
    if (!active) return;
    void queryDevicePermissions().then((next) => {
      if (active) onChange(next);
    });
  };

  for (const name of names) {
    void navigator.permissions
      .query({ name })
      .then((permStatus) => {
        if (!active) return;
        const handleChange = () => notify();
        permStatus.addEventListener?.('change', handleChange);
        if (!permStatus.addEventListener) {
          permStatus.onchange = handleChange;
        }
        cleanups.push(() => {
          permStatus.removeEventListener?.('change', handleChange);
          if (!permStatus.addEventListener && permStatus.onchange === handleChange) {
            permStatus.onchange = null;
          }
        });
      })
      .catch(() => {
        // Ignore unsupported permission descriptor names
      });
  }

  return () => {
    active = false;
    for (const fn of cleanups) {
      try {
        fn();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

export async function requestAllDevicePermissions(userId?: string): Promise<DevicePermissionState> {
  const current = await queryDevicePermissions();
  const next: DevicePermissionState = { ...current };

  if (next.notifications === 'prompt') {
    next.notifications = await requestNotificationPermissionStatus();
  }

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    (current.camera === 'prompt' || current.microphone === 'prompt')
  ) {
    try {
      const wantVideo = current.camera !== 'granted' && current.camera !== 'unsupported';
      const wantAudio = current.microphone !== 'granted' && current.microphone !== 'unsupported';
      if (wantVideo || wantAudio) {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: wantVideo,
          audio: wantAudio,
        });
        stream.getTracks().forEach((track) => track.stop());
        if (wantVideo) next.camera = 'granted';
        if (wantAudio) next.microphone = 'granted';
        if (userId) {
          if (next.camera === 'granted' && next.microphone === 'granted') {
            saveCallPermission(userId, 'video', true);
          } else if (next.microphone === 'granted') {
            saveCallPermission(userId, 'audio', true);
          }
        }
      }
    } catch {
      if (current.microphone === 'prompt') {
        next.microphone = await requestMicrophonePermission(userId);
      }
      if (current.camera === 'prompt') {
        next.camera = await requestCameraPermission(userId);
      }
    }
  }

  if (next.location === 'prompt') {
    next.location = await requestLocationPermission();
  }

  return next;
}

export function getDevicePermissionsSettingsGuide(): { title: string; steps: string[] } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return {
      title: 'Allow Permissions on iPhone / iPad',
      steps: [
        'Open Settings → Safari (or your browser).',
        'Set Notifications, Location, Camera, and Microphone to Allow.',
        'Return to PK All and tap Check Again.',
      ],
    };
  }
  if (/Android/i.test(ua)) {
    return {
      title: 'Allow Permissions on Android',
      steps: [
        'Tap the lock/tune icon next to the website address.',
        'Tap Permissions → allow Notifications, Location, Camera, and Microphone.',
        'Or open Phone Settings → Apps → Browser → Permissions.',
      ],
    };
  }
  if (/Firefox/i.test(ua)) {
    return {
      title: 'Allow Permissions in Firefox',
      steps: [
        'Click the lock/permissions icon in the address bar.',
        'Clear any block for Notifications, Location, Camera, and Microphone.',
        'Refresh or tap Allow again to grant access.',
      ],
    };
  }
  return {
    title: 'Allow Permissions in Browser Settings',
    steps: [
      'Click the lock / site settings icon at the left of the address bar.',
      'Change Notifications, Location, Camera, and Microphone from Block to Allow.',
      'Refresh this page or tap Check Again.',
    ],
  };
}
