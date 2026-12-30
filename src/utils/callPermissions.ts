import type { CallKind } from '../types/pkall.ts';

export type MediaPermStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';

const permStorageKey = (userId: string, kind: 'audio' | 'video') =>
  `pkall-call-perm:${userId || 'guest'}:${kind}`;

export function isCallPermissionSaved(userId: string, kind: CallKind): boolean {
  try {
    if (localStorage.getItem(permStorageKey(userId, kind)) === 'granted') {
      return true;
    }
    if (kind === 'audio' && localStorage.getItem(permStorageKey(userId, 'video')) === 'granted') {
      return true;
    }
  } catch {
    // Ignore storage access errors
  }
  return false;
}

export function saveCallPermission(userId: string, kind: CallKind, granted: boolean): void {
  try {
    if (granted) {
      localStorage.setItem(permStorageKey(userId, kind), 'granted');
      if (kind === 'video') {
        // Video call permission always includes microphone
        localStorage.setItem(permStorageKey(userId, 'audio'), 'granted');
      }
    } else {
      localStorage.removeItem(permStorageKey(userId, kind));
      if (kind === 'audio') {
        localStorage.removeItem(permStorageKey(userId, 'video'));
      }
    }
  } catch {
    // Ignore storage access errors
  }
}

export async function queryCallMediaStatuses(): Promise<{
  microphone: MediaPermStatus;
  camera: MediaPermStatus;
}> {
  const hasMedia =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function';
  const result: { microphone: MediaPermStatus; camera: MediaPermStatus } = {
    microphone: hasMedia ? 'prompt' : 'unsupported',
    camera: hasMedia ? 'prompt' : 'unsupported',
  };
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return result;
  }
  await Promise.all([
    navigator.permissions
      .query({ name: 'microphone' as PermissionName })
      .then((s) => {
        if (s.state === 'granted' || s.state === 'denied') result.microphone = s.state;
      })
      .catch(() => {}),
    navigator.permissions
      .query({ name: 'camera' as PermissionName })
      .then((s) => {
        if (s.state === 'granted' || s.state === 'denied') result.camera = s.state;
      })
      .catch(() => {}),
  ]);
  return result;
}

export async function hasActiveCallPermission(userId: string, kind: CallKind): Promise<boolean> {
  const statuses = await queryCallMediaStatuses();
  if (kind === 'video') {
    if (statuses.camera === 'denied' || statuses.microphone === 'denied') {
      saveCallPermission(userId, 'video', false);
      return false;
    }
    if (statuses.camera === 'granted' && statuses.microphone === 'granted') {
      saveCallPermission(userId, 'video', true);
      return true;
    }
  } else {
    if (statuses.microphone === 'denied') {
      saveCallPermission(userId, 'audio', false);
      return false;
    }
    if (statuses.microphone === 'granted') {
      saveCallPermission(userId, 'audio', true);
      return true;
    }
  }
  return isCallPermissionSaved(userId, kind);
}

export interface DeviceSettingsGuide {
  platformLabel: string;
  steps: string[];
  settingsLink?: string;
  settingsLinkLabel?: string;
}

export function getDeviceSettingsGuide(kind: CallKind): DeviceSettingsGuide {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const permWords = kind === 'video' ? 'Camera & Microphone' : 'Microphone';

  if (/iPhone|iPad|iPod/i.test(ua)) {
    return {
      platformLabel: 'iPhone / iPad Settings',
      steps: [
        'Open the iPhone Settings app.',
        'Scroll down and tap Safari (or your browser).',
        `Tap ${permWords} and choose Allow.`,
        'Return here and tap Retry Call.',
      ],
      settingsLink: 'app-settings:',
      settingsLinkLabel: 'Open iPhone Settings',
    };
  }
  if (/Android/i.test(ua)) {
    return {
      platformLabel: 'Android Device Settings',
      steps: [
        'Tap the lock/tune icon next to the address bar at the top.',
        `Tap Permissions → ${permWords} → Allow.`,
        'If still blocked: open Phone Settings → Apps → Browser → Permissions.',
        'Return here and tap Retry Call.',
      ],
    };
  }
  if (/Firefox/i.test(ua)) {
    return {
      platformLabel: 'Firefox Site Settings',
      steps: [
        'Click the lock/permissions icon in the address bar.',
        `Remove the block next to ${permWords}.`,
        'Click Retry Call and choose Allow.',
      ],
    };
  }
  return {
    platformLabel: 'Browser Device Settings',
    steps: [
      'Click the lock / site settings icon at the left of the address bar.',
      `Switch ${permWords} to Allow.`,
      'Return here and click Retry Call.',
    ],
    settingsLink:
      kind === 'video' ? 'chrome://settings/content/camera' : 'chrome://settings/content/microphone',
    settingsLinkLabel: 'Copy Browser Settings Link',
  };
}
