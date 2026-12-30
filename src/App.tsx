import { Component, type ErrorInfo, type ReactNode, useEffect, useRef, useState } from 'react';
import { BottomNav } from './components/BottomNav.tsx';
import { LanguageModal } from './components/LanguageModal.tsx';
import { MirrorBootLoader, MirrorShatterLoader } from './components/MirrorShatterLoader.tsx';
import { PremiumModal } from './components/PremiumModal.tsx';
import { ShareModal } from './components/ShareModal.tsx';
import { UploadModal } from './components/UploadModal.tsx';
import { DevicePermissionBanner } from './components/DevicePermissionBanner.tsx';
import { NotificationCenterModal } from './components/NotificationCenter.tsx';
import {
  type AppNotificationItem,
  type BrowserNotifPermission,
  clearAppNotifications,
  detectNewContentNotifications,
  getNotificationPermissionState,
  loadAppNotifications,
  markAllAppNotificationsRead,
  markAppNotificationRead,
  pushAppNotification,
} from './utils/appNotifications.ts';
import {
  type DevicePermissionState,
  areAllDevicePermissionsResolved,
  dismissDevicePermBanner,
  isDevicePermBannerDismissed,
  queryDevicePermissions,
  subscribeToPermissionChanges,
} from './utils/devicePermissions.ts';
import { loadCachedMarketProducts } from './utils/marketCart.ts';
import { INITIAL_MEDIA } from './data/seedData.ts';
import { apiFetch, getAuthToken, setAuthToken } from './lib/api.ts';
import { firebaseSignOut, subscribeToAuthState } from './lib/firebase.ts';
import {
  fetchMyFirestoreUploads,
  fetchPublicFirestoreUploads,
  isFirebaseSignedIn,
} from './lib/firestoreUploads.ts';
import { AgasobanuyePage } from './pages/AgasobanuyePage.tsx';
import { AiPage } from './pages/AiPage.tsx';
import { GamingPage, MarketPage, SportsPage } from './pages/ExploreMorePages.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { KeinLitePage } from './pages/KeinLitePage.tsx';
import { LoginRegisterPage } from './pages/LoginRegisterPage.tsx';
import { MusicPage } from './pages/MusicPage.tsx';
import { QpkDashboardPage } from './pages/QpkDashboardPage.tsx';
import { VideoPage } from './pages/VideoPage.tsx';
import { canWatchAgasobanuye } from './utils/region.ts';
import { applyAppTheme, getSavedAppTheme } from './utils/appThemes.ts';
import { recordWatchSignal } from './utils/watchBot.ts';
import { upgradeMediaItemPoster } from './utils/originalVideoCatalog.ts';
import type {
  LanguageCode,
  MarketProduct,
  MediaItem,
  PageId,
  PublicRuntimeConfig,
  UserProfile,
} from './types/pkall.ts';

function loadSavedLang(): LanguageCode {
  try {
    const saved = localStorage.getItem('pkall-language');
    if (saved === 'rw' || saved === 'fr' || saved === 'en') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'rw';
}

const PAGE_LOADER_LABELS: Record<PageId, string> = {
  home: 'Opening Home...',
  video: 'Opening Videos & Reels...',
  music: 'Opening Music Studio...',
  agasobanuye: 'Opening Agasobanuyekeinnow...',
  gaming: 'Opening 8K Gaming Hub...',
  sports: 'Opening Sports Center...',
  chat: 'Opening Kein Lite...',
  ai: 'Opening PK AI...',
  market: 'Opening Ubucuruzi...',
};

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMessage: error?.message || 'Unexpected view error.' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled cleanly in dark fallback UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#050806] p-6 text-center text-[#F2F7F4]">
          <div className="max-w-md space-y-4 rounded-2xl border border-[#00FF66]/35 bg-[#0B110D] p-6 shadow-2xl">
            <h1 className="font-display text-lg font-bold text-white">
              PK All View Recovered
            </h1>
            <p className="text-xs text-neutral-300">
              {this.state.errorMessage || 'A preview component encountered an error and was isolated safely.'}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
              }}
              className="rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
            >
              Restore Player View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AppContent />
    </AppErrorBoundary>
  );
}

function AppContent() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activePage, setActivePage] = useState<PageId>('home');
  const [lang, setLang] = useState<LanguageCode>(loadSavedLang);

  const [media, setMedia] = useState<MediaItem[]>(INITIAL_MEDIA);
  const [runtimeConfig, setRuntimeConfig] = useState<PublicRuntimeConfig | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [pendingShareMedia, setPendingShareMedia] = useState<MediaItem | null>(null);

  const [premiumOpen, setPremiumOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [qpkOpen, setQpkOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<MediaItem | null>(null);
  const [devicePermissions, setDevicePermissions] = useState<DevicePermissionState>(() => ({
    location: 'prompt',
    camera: 'prompt',
    microphone: 'prompt',
    notifications: (() => {
      const p = getNotificationPermissionState();
      return p === 'granted' || p === 'denied' || p === 'unsupported' ? p : 'prompt';
    })(),
  }));
  const [devicePermsChecked, setDevicePermsChecked] = useState(false);
  const [devicePermBannerDismissed, setDevicePermBannerDismissed] = useState(() =>
    isDevicePermBannerDismissed()
  );
  const [devicePermModalOpen, setDevicePermModalOpen] = useState(false);
  const [notifCenterOpen, setNotifCenterOpen] = useState(false);
  const [appNotifications, setAppNotifications] = useState<AppNotificationItem[]>(() =>
    loadAppNotifications()
  );
  const prevUnreadChatRef = useRef(0);
  const [videoInitialCategory, setVideoInitialCategory] = useState<'All' | 'Reels'>('All');
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);
  const [pendingWatchId, setPendingWatchId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return new URLSearchParams(window.location.search).get('watch')?.trim() || null;
    } catch {
      return null;
    }
  });
  const [mirrorLoader, setMirrorLoader] = useState<{ id: number; label: string } | null>(null);
  const pendingSwitchRef = useRef<(() => void) | null>(null);

  const launchMirrorTransition = (label: string, onSwitch: () => void) => {
    pendingSwitchRef.current = onSwitch;
    setMirrorLoader({ id: Date.now() + Math.random(), label });
  };

  const handleMirrorSwitch = () => {
    const fn = pendingSwitchRef.current;
    pendingSwitchRef.current = null;
    if (fn) fn();
  };

  const handleMirrorComplete = () => {
    setMirrorLoader(null);
  };

  useEffect(() => {
    applyAppTheme(getSavedAppTheme());
    void (async () => {
      try {
        const cfg = await apiFetch<PublicRuntimeConfig>('/api/config');
        setRuntimeConfig(cfg);
      } catch {
        // Fallback defaults handled by components
      }
    })();
    void refreshMedia();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Restore existing session token (username/password) & always sync returning Firebase Auth users
  useEffect(() => {
    let active = true;
    const savedToken = getAuthToken();
    if (savedToken) {
      void (async () => {
        try {
          const data = await apiFetch<{ user: UserProfile }>('/api/auth/me');
          if (!active) return;
          setUser(data.user);
          void refreshMedia();
        } catch {
          if (!active) return;
          setAuthToken(null);
        } finally {
          if (active) setCheckingAuth(false);
        }
      })();
    }

    const unsubscribe = subscribeToAuthState(async (firebaseUser) => {
      if (!active) return;
      if (!firebaseUser) {
        if (!savedToken) setCheckingAuth(false);
        return;
      }
      // If local session is already restored, refresh media now that Firestore auth is live
      if (getAuthToken()) {
        void refreshMedia();
        return;
      }
      try {
        const idToken = await firebaseUser.getIdToken();
        const data = await apiFetch<{ token: string; user: UserProfile }>(
          '/api/auth/google',
          {
            method: 'POST',
            body: JSON.stringify({ idToken, mode: 'auto' }),
          }
        );
        if (!active) return;
        setAuthToken(data.token);
        setUser(data.user);
        void refreshMedia();
      } catch {
        // Fall back to login screen if token exchange fails
      } finally {
        if (active) setCheckingAuth(false);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleSelectLanguage = (nextLang: LanguageCode) => {
    setLang(nextLang);
    try {
      localStorage.setItem('pkall-language', nextLang);
    } catch {
      // Ignore storage access errors
    }
  };

  const refreshMedia = async () => {
    try {
      const res = await apiFetch<{ media: MediaItem[] }>('/api/media');
      let combined = res.media;
      try {
        const [pub, mine] = await Promise.all([
          fetchPublicFirestoreUploads().catch(() => [] as MediaItem[]),
          isFirebaseSignedIn()
            ? fetchMyFirestoreUploads().catch(() => [] as MediaItem[])
            : Promise.resolve([] as MediaItem[]),
        ]);
        if (pub.length > 0 || mine.length > 0) {
          const serverMap = new Map<string, MediaItem>(res.media.map((m) => [m.id, m]));
          const fsMap = new Map<string, MediaItem>();
          for (const fsItem of [...pub, ...mine]) {
            const srv = serverMap.get(fsItem.id);
            fsMap.set(
              fsItem.id,
              srv
                ? {
                    ...srv,
                    ...fsItem,
                    mediaUrl: fsItem.mediaUrl || srv.mediaUrl,
                    embedUrl: fsItem.embedUrl || srv.embedUrl,
                    streamType: fsItem.streamType || srv.streamType,
                    downloadUrl: fsItem.downloadUrl || srv.downloadUrl,
                    genres: fsItem.genres?.length ? fsItem.genres : srv.genres,
                    country: fsItem.country || srv.country,
                    episodes: fsItem.episodes?.length ? fsItem.episodes : srv.episodes,
                  }
                : fsItem
            );
          }
          const fsItems = Array.from(fsMap.values()).sort(
            (a, b) => b.createdAt - a.createdAt
          );
          const serverOnly = res.media.filter((m) => !fsMap.has(m.id));
          combined = [...fsItems, ...serverOnly];
        }
      } catch {
        // Keep server feed if Firestore read fails transiently
      }
      setMedia(combined.map(upgradeMediaItemPoster));
      try {
        const prodRes = await apiFetch<{ products: MarketProduct[] }>('/api/market/products').catch(
          () => ({ products: loadCachedMarketProducts() })
        );
        const { inbox } = detectNewContentNotifications(combined, prodRes.products || []);
        setAppNotifications(inbox);
      } catch {
        // Non-blocking notification check
      }
    } catch {
      // Keep current list on transient error
    }
  };

  // Check device permissions (Location, Camera, Microphone) on login/online/focus
  useEffect(() => {
    if (!user) return;
    let active = true;
    const syncDevicePerms = () => {
      void queryDevicePermissions().then((next) => {
        if (!active) return;
        setDevicePermissions(next);
        setDevicePermsChecked(true);
      });
    };
    syncDevicePerms();
    const unsubscribePerms = subscribeToPermissionChanges((next) => {
      if (!active) return;
      setDevicePermissions(next);
      setDevicePermsChecked(true);
    });
    const handleOnline = () => {
      syncDevicePerms();
      void refreshMedia();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', syncDevicePerms);
    const poll = window.setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void refreshMedia();
      }
    }, 90_000);
    return () => {
      active = false;
      unsubscribePerms();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', syncDevicePerms);
      window.clearInterval(poll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Notify when unread Kein Lite messages increase
  useEffect(() => {
    if (!user) {
      prevUnreadChatRef.current = 0;
      return;
    }
    if (unreadChatCount > prevUnreadChatRef.current) {
      const nextInbox = pushAppNotification({
        id: `chat-unread-${Date.now()}`,
        title: 'New Message in Kein Lite',
        body: `You have ${unreadChatCount} unread message${unreadChatCount === 1 ? '' : 's'}.`,
        category: 'chat',
        targetPage: 'chat',
        createdAt: Date.now(),
      });
      setAppNotifications(nextInbox);
    }
    prevUnreadChatRef.current = unreadChatCount;
  }, [unreadChatCount, user]);

  const unreadNotifCount = appNotifications.filter((n) => !n.read).length;

  const handleOpenNotificationItem = (item: AppNotificationItem) => {
    setAppNotifications(markAppNotificationRead(item.id));
    setNotifCenterOpen(false);
    if (item.targetMediaId) {
      const matched = media.find((m) => m.id === item.targetMediaId);
      if (matched) {
        handleOpenWatchMedia(matched);
        return;
      }
    }
    triggerPageTransition(item.targetPage);
  };

  // Enforce automatic watermark re-activation at the exact paid date, hour, minute & second
  useEffect(() => {
    if (!user?.premiumExpiresAt) return;
    const interval = window.setInterval(() => {
      if (user.premiumExpiresAt && Date.now() >= user.premiumExpiresAt) {
        setUser((prev) =>
          prev
            ? {
                ...prev,
                premiumExpiresAt: null,
                premiumPlanLabel: null,
                premiumPaidAt: null,
                premiumScreenshotUrl: null,
                premiumScreenshotName: null,
                premiumTransactionRef: null,
                premiumReceiverPhone: null,
              }
            : null
        );
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [user?.premiumExpiresAt]);

  // Cinematic mirror-shatter + orange orbit transition across all icons and media launches
  const triggerPageTransition = (
    target: PageId,
    labelOverride?: string,
    targetMediaId?: string | null
  ) => {
    if (target === activePage && !labelOverride && !targetMediaId) return;
    const label = labelOverride || PAGE_LOADER_LABELS[target];
    launchMirrorTransition(label, () => {
      if (targetMediaId !== undefined) {
        setSelectedMediaId(targetMediaId);
      } else {
        setSelectedMediaId(null);
      }
      setActivePage(target);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    });
  };

  const handleOpenUpload = () => {
    launchMirrorTransition('Opening Qpk Access...', () => {
      setQpkOpen(true);
    });
  };

  const handleOpenQpk = () => {
    launchMirrorTransition('Opening Qpk Dashboard...', () => {
      setQpkOpen(true);
    });
  };

  const handleAuthSuccess = (loggedUser: UserProfile) => {
    void refreshMedia();
    launchMirrorTransition('Welcome to PK All...', () => {
      setUser(loggedUser);
      setActivePage('home');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    });
  };

  const handleLogout = () => {
    void firebaseSignOut().catch(() => {});
    setAuthToken(null);
    setUser(null);
    setActivePage('home');
    setUnreadChatCount(0);
    setPendingShareMedia(null);
  };

  const handleUserUpdated = (updated: UserProfile) => {
    const countryChanged =
      updated.isRwanda !== user?.isRwanda ||
      canWatchAgasobanuye(updated) !== canWatchAgasobanuye(user);
    setUser(updated);
    if (countryChanged) {
      void refreshMedia();
    }
  };

  const handleToggleWatchlist = async (mediaId: string) => {
    const targetItem = media.find((m) => m.id === mediaId);
    if (user && targetItem && !(user.watchlist || []).includes(mediaId)) {
      recordWatchSignal(user.id, targetItem, 'watchlist');
    }
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/watchlist', {
        method: 'POST',
        body: JSON.stringify({ mediaId }),
      });
      setUser(res.user);
    } catch {
      // Ignore transient errors
    }
  };

  const handleToggleFollow = async (targetUserId: string) => {
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/friends/follow', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      setUser(res.user);
    } catch {
      // Ignore transient errors
    }
  };

  const handleSendToChat = (item: MediaItem) => {
    setPendingShareMedia(item);
    triggerPageTransition('chat');
  };

  const handleShareMediaItem = (item: MediaItem) => {
    if (user) {
      recordWatchSignal(user.id, item, 'share');
    }
    setShareTarget(item);
  };

  const handleOpenWatchMedia = (item: MediaItem) => {
    if (user) {
      recordWatchSignal(user.id, item, 'view');
    }
    const shortTitle = item.title.length > 34 ? `${item.title.slice(0, 34)}…` : item.title;
    if (item.kind === 'agasobanuye') {
      triggerPageTransition('agasobanuye', `Opening ${shortTitle}`, item.id);
    } else if (item.kind === 'music_audio' || item.kind === 'music_video') {
      triggerPageTransition('music', `Playing ${shortTitle}`, item.id);
    } else if (item.kind === 'gaming') {
      triggerPageTransition('gaming', `Loading ${shortTitle}`, item.id);
    } else if (item.kind === 'sports_player') {
      triggerPageTransition('sports', `Opening ${shortTitle}`, item.id);
    } else if (item.kind === 'reel') {
      setVideoInitialCategory('Reels');
      triggerPageTransition('video', `Opening ${shortTitle}`, item.id);
    } else {
      setVideoInitialCategory('All');
      triggerPageTransition('video', `Opening ${shortTitle}`, item.id);
    }
  };

  useEffect(() => {
    if (!user || !pendingWatchId) return;
    const match = media.find((m) => m.id === pendingWatchId);
    if (!match) return;
    setPendingWatchId(null);
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('watch');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      } catch {
        // Ignore history errors
      }
    }
    handleOpenWatchMedia(match);
  }, [user, pendingWatchId, media]);

  const handleMediaUpdated = (updatedItem: MediaItem) => {
    const clean = upgradeMediaItemPoster(updatedItem);
    setMedia((prev) => prev.map((m) => (m.id === clean.id ? clean : m)));
  };

  const handleMediaDeleted = (mediaId: string) => {
    setMedia((prev) => prev.filter((m) => m.id !== mediaId));
  };

  const handleMediaCreated = (newItem: MediaItem) => {
    const clean = upgradeMediaItemPoster(newItem);
    setMedia((prev) => [clean, ...prev]);
    handleOpenWatchMedia(clean);
  };

  const loaderOverlay = mirrorLoader ? (
    <MirrorShatterLoader
      key={mirrorLoader.id}
      active
      label={mirrorLoader.label}
      onSwitchContent={handleMirrorSwitch}
      onComplete={handleMirrorComplete}
    />
  ) : null;

  if (qpkOpen) {
    return (
      <>
        <QpkDashboardPage
          runtimeConfig={runtimeConfig}
          onBack={() =>
            launchMirrorTransition('Returning to Login...', () => setQpkOpen(false))
          }
          onMediaChanged={() => {
            void refreshMedia();
          }}
        />
        {loaderOverlay}
      </>
    );
  }

  if (checkingAuth) {
    return <MirrorBootLoader />;
  }

  if (!user) {
    return (
      <>
        <LoginRegisterPage
          onSuccess={handleAuthSuccess}
          onOpenQpk={handleOpenQpk}
        />
        {loaderOverlay}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#050806] text-[#F2F7F4] md:pl-[88px]">
      {activePage === 'home' ? (
        <HomePage
          user={user}
          media={media}
          lang={lang}
          unreadChatCount={unreadChatCount}
          unreadNotifCount={unreadNotifCount}
          runtimeConfig={runtimeConfig}
          onNavigate={triggerPageTransition}
          onOpenNotifications={() => setNotifCenterOpen(true)}
          onOpenPremium={() => setPremiumOpen(true)}
          onOpenLanguage={() => setLanguageOpen(true)}
          onOpenUpload={handleOpenUpload}
          onShareItem={handleShareMediaItem}
          onToggleWatchlist={handleToggleWatchlist}
          onWatchItem={handleOpenWatchMedia}
        />
      ) : activePage === 'video' ? (
        <VideoPage
          user={user}
          media={media}
          lang={lang}
          initialCategory={videoInitialCategory}
          initialSelectedMediaId={selectedMediaId}
          onClearInitialSelection={() => setSelectedMediaId(null)}
          onMediaUpdated={handleMediaUpdated}
          onToggleWatchlist={handleToggleWatchlist}
          onSendToChat={handleSendToChat}
          onOpenUpload={handleOpenUpload}
          onOpenPremium={() => setPremiumOpen(true)}
          onShareItem={handleShareMediaItem}
          onNavigate={triggerPageTransition}
        />
      ) : activePage === 'music' ? (
        <MusicPage
          user={user}
          media={media}
          initialSelectedMediaId={selectedMediaId}
          onClearInitialSelection={() => setSelectedMediaId(null)}
          onOpenPremium={() => setPremiumOpen(true)}
          onShareItem={handleShareMediaItem}
          onNavigate={triggerPageTransition}
        />
      ) : activePage === 'chat' ? (
        <KeinLitePage
          user={user}
          media={media}
          lang={lang}
          runtimeConfig={runtimeConfig}
          pendingShareMedia={pendingShareMedia}
          onClearPendingShare={() => setPendingShareMedia(null)}
          onUserUpdated={handleUserUpdated}
          onSelectLanguage={handleSelectLanguage}
          onToggleFollow={handleToggleFollow}
          onOpenPremium={() => setPremiumOpen(true)}
          onUnreadTotalChange={setUnreadChatCount}
          onOpenWatchMedia={handleOpenWatchMedia}
          onNavigate={triggerPageTransition}
        />
      ) : activePage === 'ai' ? (
        <AiPage
          user={user}
          onNavigate={triggerPageTransition}
          onOpenPremium={() => setPremiumOpen(true)}
        />
      ) : activePage === 'agasobanuye' ? (
        <AgasobanuyePage
          user={user}
          media={media}
          lang={lang}
          runtimeConfig={runtimeConfig}
          initialSelectedMediaId={selectedMediaId}
          onClearInitialSelection={() => setSelectedMediaId(null)}
          onMediaUpdated={handleMediaUpdated}
          onToggleWatchlist={handleToggleWatchlist}
          onSendToChat={handleSendToChat}
          onShareItem={handleShareMediaItem}
          onNavigate={triggerPageTransition}
          onOpenPremium={() => setPremiumOpen(true)}
        />
      ) : activePage === 'sports' ? (
        <SportsPage
          user={user}
          media={media}
          initialSelectedMediaId={selectedMediaId}
          onClearInitialSelection={() => setSelectedMediaId(null)}
          onShareItem={handleShareMediaItem}
          onNavigate={triggerPageTransition}
        />
      ) : activePage === 'gaming' ? (
        <GamingPage
          user={user}
          media={media}
          initialSelectedMediaId={selectedMediaId}
          onClearInitialSelection={() => setSelectedMediaId(null)}
          onNavigate={triggerPageTransition}
          onOpenPremium={() => setPremiumOpen(true)}
          onShareItem={handleShareMediaItem}
        />
      ) : (
        <MarketPage user={user} lang={lang} runtimeConfig={runtimeConfig} onNavigate={triggerPageTransition} />
      )}

      <BottomNav
        activePage={activePage}
        lang={lang}
        unreadChatCount={unreadChatCount}
        points={user.points ?? 2450}
        media={media}
        onWatchItem={handleOpenWatchMedia}
        onNavigate={triggerPageTransition}
        onOpenUpload={handleOpenUpload}
        onLogout={handleLogout}
      />

      <LanguageModal
        open={languageOpen}
        currentLang={lang}
        onSelect={handleSelectLanguage}
        onClose={() => setLanguageOpen(false)}
      />

      <PremiumModal
        open={premiumOpen}
        user={user}
        onClose={() => setPremiumOpen(false)}
        onUpdatedUser={handleUserUpdated}
      />

      {/* Upload & Delete are restricted exclusively to the password-protected Qpk Dashboard */}

      <ShareModal
        open={Boolean(shareTarget)}
        title={shareTarget?.title || 'PK All'}
        shareUrl={
          typeof window !== 'undefined'
            ? shareTarget?.id
              ? `${window.location.origin}/?watch=${encodeURIComponent(shareTarget.id)}`
              : `${window.location.origin}/pkall/home`
            : 'https://pkall.app/pkall/home'
        }
        whatsappChannelUrl={
          runtimeConfig?.whatsappChannelUrl ||
          'https://whatsapp.com/channel/0029VaPKAllChannel'
        }
        onClose={() => setShareTarget(null)}
      />

      <DevicePermissionBanner
        userId={user.id}
        permissions={devicePermissions}
        showPromptCard={
          devicePermsChecked &&
          !devicePermBannerDismissed &&
          !areAllDevicePermissionsResolved(devicePermissions)
        }
        open={devicePermModalOpen}
        onOpenChange={setDevicePermModalOpen}
        onPermissionsChange={(next) => {
          setDevicePermissions(next);
          if (areAllDevicePermissionsResolved(next)) {
            setDevicePermBannerDismissed(true);
          }
        }}
        onDismiss={() => {
          dismissDevicePermBanner();
          setDevicePermBannerDismissed(true);
        }}
      />

      <NotificationCenterModal
        open={notifCenterOpen}
        permission={
          (devicePermissions.notifications === 'prompt'
            ? 'default'
            : devicePermissions.notifications) as BrowserNotifPermission
        }
        items={appNotifications}
        onPermissionChange={(next) =>
          setDevicePermissions((prev) => ({
            ...prev,
            notifications:
              next === 'granted' || next === 'denied' || next === 'unsupported' ? next : 'prompt',
          }))
        }
        onSelectItem={handleOpenNotificationItem}
        onMarkAllRead={() => setAppNotifications(markAllAppNotificationsRead())}
        onClearAll={() => setAppNotifications(clearAppNotifications())}
        onOpenPermissions={() => setDevicePermModalOpen(true)}
        onClose={() => setNotifCenterOpen(false)}
      />

      {loaderOverlay}
    </div>
  );
}
