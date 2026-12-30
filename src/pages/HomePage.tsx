import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowsClockwise,
  ArrowSquareOut,
  Bell,
  BookmarkSimple,
  CaretLeft,
  CaretRight,
  ChatCircleDots,
  Check,
  Clock,
  Crown,
  FilmReel,
  GameController,
  GlobeHemisphereWest,
  Heart,
  Lock,
  MapPin,
  MusicNotes,
  Newspaper,
  Play,
  Plus,
  ShareNetwork,
  ShoppingBag,
  ShoppingCart,
  Sparkle,
  Trophy,
  UserPlus,
} from '@phosphor-icons/react';
import { I18N } from '../data/i18n.ts';
import {
  AGASOBANUYE_CINEMA_IMG,
  GAMING_CITY_IMG,
  HERO_TRAILER_IMG,
  MUSIC_ARTIST_IMG,
  SPORTS_STADIUM_IMG,
} from '../data/seedData.ts';
import { apiFetch } from '../lib/api.ts';
import {
  fetchMarketProductsFromFirestore,
  isMarketFirebaseReady,
} from '../lib/firestoreMarket.ts';
import { resolveTranslatorAvatar } from '../utils/translatorAvatars.ts';
import type {
  LanguageCode,
  MarketProduct,
  MediaItem,
  PageId,
  PublicRuntimeConfig,
  UserProfile,
} from '../types/pkall.ts';
import { WatermarkPlayer } from '../components/WatermarkPlayer.tsx';
import { SocialConnectBar } from '../components/SocialConnectBar.tsx';
import { PK_TRANSPARENT_WATERMARK_SVG, PkBrandLogo } from '../components/PkAiLogo.tsx';
import { ForYouBotSection } from '../components/ForYouBotSection.tsx';
import { UserNameWithBadge } from '../components/VerifiedBadge.tsx';
import {
  addProductToCart,
  getCartTotalCount,
  loadCachedMarketProducts,
  loadCartItems,
  saveCachedMarketProducts,
  subscribeToCart,
} from '../utils/marketCart.ts';
import { canWatchAgasobanuye } from '../utils/region.ts';
import { isUploadedMedia, recordWatchSignal } from '../utils/watchBot.ts';

interface HomePageProps {
  user: UserProfile;
  media: MediaItem[];
  lang: LanguageCode;
  unreadChatCount: number;
  unreadNotifCount: number;
  runtimeConfig: PublicRuntimeConfig | null;
  onNavigate: (page: PageId) => void;
  onOpenNotifications: () => void;
  onOpenPremium: () => void;
  onOpenLanguage: () => void;
  onOpenUpload: () => void;
  onShareItem: (item: MediaItem) => void;
  onToggleWatchlist: (mediaId: string) => void;
  onWatchItem: (item: MediaItem) => void;
}

export function HomePage({
  user,
  media,
  lang,
  unreadChatCount,
  unreadNotifCount,
  runtimeConfig,
  onNavigate,
  onOpenNotifications,
  onOpenPremium,
  onOpenLanguage,
  onOpenUpload,
  onShareItem,
  onToggleWatchlist,
  onWatchItem,
}: HomePageProps) {
  const dict = I18N[lang];
  const trailers = media.filter((m) => m.kind === 'trailer').slice(0, 5);
  const musicSlides = media
    .filter((m) => m.kind === 'music_audio' || m.kind === 'music_video')
    .slice(0, 5);
  const reelHighlights = media.filter((m) => m.kind === 'reel').slice(0, 5);
  const gamingTrailers = media.filter((m) => m.kind === 'gaming').slice(0, 5);
  const freshUploads = media.slice(0, 4);
  const trendingAga = media
    .filter((m) => m.kind === 'agasobanuye')
    .slice(0, 6);
  const sportsAndNews = media.filter(
    (m) => m.kind === 'sports_player' || m.kind === 'news'
  );
  const watchlistItems = media.filter((m) => (user.watchlist || []).includes(m.id));

  const NEWS_CATEGORIES = [
    'All',
    'Sports Players',
    'Gaming Videos',
    'Music & Artists',
    'Movie Players',
    'Live Entertainment',
  ] as const;

  const [newsFeed, setNewsFeed] = useState<MediaItem[]>(() =>
    media.filter((m) => m.kind === 'news')
  );
  const [newsCategory, setNewsCategory] =
    useState<(typeof NEWS_CATEGORIES)[number]>('All');
  const [nextNewsSyncAt, setNextNewsSyncAt] = useState<number>(
    Date.now() + 3 * 60 * 60 * 1000
  );
  const [newsRefreshing, setNewsRefreshing] = useState(false);

  // Ubucuruzi / Marketing Slideshow (all posted products)
  const [marketProducts, setMarketProducts] = useState<MarketProduct[]>(() =>
    loadCachedMarketProducts()
  );
  const [marketSlideIdx, setMarketSlideIdx] = useState(0);
  const [cartCount, setCartCount] = useState(() => getCartTotalCount(loadCartItems()));
  const [homeAddedProductId, setHomeAddedProductId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeToCart((items) => setCartCount(getCartTotalCount(items)));
    return unsub;
  }, []);

  useEffect(() => {
    let active = true;
    const loadMarketingProducts = async () => {
      try {
        const prodRes = await apiFetch<{ products: MarketProduct[] }>('/api/market/products').catch(
          () => ({ products: loadCachedMarketProducts() })
        );
        const byId = new Map<string, MarketProduct>();
        for (const cp of loadCachedMarketProducts()) {
          if (cp?.id) byId.set(cp.id, cp);
        }
        if (isMarketFirebaseReady()) {
          const fsProducts = await fetchMarketProductsFromFirestore();
          for (const fp of fsProducts) {
            if (fp?.id) byId.set(fp.id, fp);
          }
        }
        for (const p of prodRes.products || []) {
          if (!p?.id) continue;
          const prev = byId.get(p.id);
          byId.set(
            p.id,
            prev
              ? {
                  ...prev,
                  ...p,
                  images: p.images?.length ? p.images : prev.images,
                  contactNote: p.contactNote || prev.contactNote,
                  sellerVerified: Boolean(p.sellerVerified || prev.sellerVerified),
                }
              : p
          );
        }
        const merged = Array.from(byId.values()).sort((a, b) => b.createdAt - a.createdAt);
        if (!active) return;
        setMarketProducts(merged);
        saveCachedMarketProducts(merged);
      } catch {
        // Keep cached products on transient error
      }
    };
    void loadMarketingProducts();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (marketProducts.length <= 1) return;
    const timer = window.setInterval(() => {
      setMarketSlideIdx((prev) => (prev + 1) % marketProducts.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [marketProducts.length]);

  const activeMarketProduct =
    marketProducts.length > 0 ? marketProducts[marketSlideIdx % marketProducts.length] : null;

  useEffect(() => {
    let active = true;
    const loadNews = async () => {
      try {
        const res = await apiFetch<{
          news: MediaItem[];
          nextSyncAt: number;
        }>('/api/news');
        if (!active) return;
        if (Array.isArray(res.news) && res.news.length > 0) {
          setNewsFeed(res.news);
        }
        if (typeof res.nextSyncAt === 'number') {
          setNextNewsSyncAt(res.nextSyncAt);
        }
      } catch {
        // Keep seeded/local news on transient failure
      }
    };
    void loadNews();
    const poll = window.setInterval(() => {
      void loadNews();
    }, 5 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(poll);
    };
  }, []);

  const handleRefreshNews = async () => {
    if (newsRefreshing) return;
    setNewsRefreshing(true);
    try {
      const res = await apiFetch<{
        news: MediaItem[];
        nextSyncAt: number;
      }>('/api/news/refresh', { method: 'POST' });
      if (Array.isArray(res.news)) {
        setNewsFeed(res.news);
      }
      if (typeof res.nextSyncAt === 'number') {
        setNextNewsSyncAt(res.nextSyncAt);
      }
    } catch {
      // Ignore transient error
    } finally {
      setNewsRefreshing(false);
    }
  };

  const effectiveNewsList =
    newsFeed.length > 0
      ? newsFeed
      : sportsAndNews.filter((m) => m.kind === 'news');

  const filteredNews = effectiveNewsList.filter((item) => {
    if (newsCategory === 'All') return true;
    return item.category.toLowerCase() === newsCategory.toLowerCase();
  });

  const formatRemainingTime = (targetMs: number) => {
    const diff = Math.max(0, targetMs - Date.now());
    const totalMins = Math.ceil(diff / 60000);
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  };

  // Movie Trailers: 3-second HD picture -> 5-second auto-play video, cycling 1..5
  const [trailerIdx, setTrailerIdx] = useState(0);
  const [trailerPhase, setTrailerPhase] = useState<'poster' | 'playing'>('poster');

  useEffect(() => {
    if (trailers.length === 0) return;
    setTrailerPhase('poster');
    const posterTimer = window.setTimeout(() => {
      setTrailerPhase('playing');
    }, 3000);
    const nextTimer = window.setTimeout(() => {
      setTrailerIdx((prev) => (prev + 1) % trailers.length);
    }, 8000);
    return () => {
      window.clearTimeout(posterTimer);
      window.clearTimeout(nextTimer);
    };
  }, [trailerIdx, trailers.length]);

  const [heroIdx, setHeroIdx] = useState(0);
  const UNIVERSAL_SLIDES: Array<{
    eyebrow: string;
    title: string;
    caption: string;
    bgImg: string;
    primaryLabel: string;
    primaryTarget: PageId | 'upload';
    secondaryLabel: string;
    secondaryTarget: PageId | 'upload';
  }> = [
    {
      eyebrow: 'Welcome to PK All',
      title: 'Everything you love. One universe.',
      caption: 'Movies, Agasobanuyekeinnow, music, 8K gaming, live sports, vertical reels, and direct chat — all under one fast roof.',
      bgImg: HERO_TRAILER_IMG,
      primaryLabel: 'Explore Agasobanuyekeinnow',
      primaryTarget: 'agasobanuye',
      secondaryLabel: 'Open Kein Lite',
      secondaryTarget: 'chat',
    },
    {
      eyebrow: 'Welcome to PK All · Cinema',
      title: 'Feel every story in your own language.',
      caption: 'Stream trending movies and full series narrated by top translators including Rocky Kimomo, Junior Giti, Sankara Da Premier, Gaheza Simba, and Savimbi.',
      bgImg: AGASOBANUYE_CINEMA_IMG,
      primaryLabel: 'Watch Agasobanuyekeinnow',
      primaryTarget: 'agasobanuye',
      secondaryLabel: 'Browse Trailers',
      secondaryTarget: 'video',
    },
    {
      eyebrow: 'Welcome to PK All · Music Studio',
      title: 'Your soundtrack never stops.',
      caption: 'Play Afrobeats, Hip Hop, Drill, Worship, and global hits with 1080P music videos and instant in-app playback.',
      bgImg: MUSIC_ARTIST_IMG,
      primaryLabel: 'Open Music Studio',
      primaryTarget: 'music',
      secondaryLabel: 'Watch Music Videos',
      secondaryTarget: 'video',
    },
    {
      eyebrow: 'Welcome to PK All · 8K Gaming',
      title: 'Step inside the arena.',
      caption: 'Watch crisp gameplay trailers and highlights across GTA V, EA Sports FC 26, Fortnite, Call of Duty, Minecraft, and Free Fire.',
      bgImg: GAMING_CITY_IMG,
      primaryLabel: 'Watch Gaming Hub',
      primaryTarget: 'gaming',
      secondaryLabel: 'Explore Live Sports',
      secondaryTarget: 'sports',
    },
    {
      eyebrow: 'Welcome to PK All · Sports Desk',
      title: 'Every goal. Every buzzer. Live.',
      caption: 'Follow matchday scores, player spotlights, embedded highlights, and live entertainment updates refreshed every 5 minutes.',
      bgImg: SPORTS_STADIUM_IMG,
      primaryLabel: 'Open Sports Center',
      primaryTarget: 'sports',
      secondaryLabel: lang === 'rw' ? 'Visit Ubucuruzi' : lang === 'fr' ? 'Open Gaming Hub' : 'Visit Marketing',
      secondaryTarget: lang === 'fr' ? 'gaming' : 'market',
    },
    {
      eyebrow: 'Welcome to PK All · Smart Feed',
      title: 'A feed that learns your taste.',
      caption: 'Your Smart Feed adapts to what you like, save, and share to serve personalized movies, songs, reels, and gaming picks automatically.',
      bgImg: HERO_TRAILER_IMG,
      primaryLabel: 'Explore Videos & Reels',
      primaryTarget: 'video',
      secondaryLabel: 'Upload Your Clip',
      secondaryTarget: 'upload',
    },
    {
      eyebrow: 'Welcome to PK All · Vertical Reels',
      title: 'Scroll faster. Create louder.',
      caption: 'Edit clips with filters, speed control, text stickers, and sound mixes right inside PK All Reel Studio — then post in seconds.',
      bgImg: MUSIC_ARTIST_IMG,
      primaryLabel: 'Create a Reel',
      primaryTarget: 'upload',
      secondaryLabel: 'Watch Reels',
      secondaryTarget: 'video',
    },
    {
      eyebrow: 'Welcome to PK All · Kein Lite',
      title: 'Direct chat built for real friends.',
      caption: 'Message friends, share movies directly into conversations, and hang out in themed public groups — fast, clean, and secure.',
      bgImg: AGASOBANUYE_CINEMA_IMG,
      primaryLabel: 'Start Chatting',
      primaryTarget: 'chat',
      secondaryLabel: 'Explore Gaming',
      secondaryTarget: 'gaming',
    },
    {
      eyebrow: 'Welcome to PK All · Creator Shield',
      title: 'Built to protect original creators.',
      caption: 'Every uploaded video, movie, and song carries the official PK watermark and stays locked inside PK All with export protection.',
      bgImg: GAMING_CITY_IMG,
      primaryLabel: 'Open Upload Studio',
      primaryTarget: 'upload',
      secondaryLabel: 'Watch Library',
      secondaryTarget: 'video',
    },
    {
      eyebrow: 'Welcome to PK All · Global Voices',
      title: 'Rwanda to the world, in 3 languages.',
      caption: 'Switch seamlessly between Kinyarwanda, French, and English anytime — designed for local pride and worldwide discovery.',
      bgImg: HERO_TRAILER_IMG,
      primaryLabel: 'Discover Movies',
      primaryTarget: 'agasobanuye',
      secondaryLabel: 'Open Music Studio',
      secondaryTarget: 'music',
    },
    {
      eyebrow: 'Welcome to PK All · Night Mode Cinema',
      title: 'Late-night binges hit different here.',
      caption: 'Deep obsidian emerald contrast, zero clutter, full-screen playback, and instant resume across your saved watchlist.',
      bgImg: AGASOBANUYE_CINEMA_IMG,
      primaryLabel: 'Open Watchlist & Films',
      primaryTarget: 'agasobanuye',
      secondaryLabel: 'Watch Trailers',
      secondaryTarget: 'video',
    },
    ...(lang === 'fr'
      ? []
      : [
          {
            eyebrow: `Welcome to PK All · ${lang === 'rw' ? 'Ubucuruzi' : 'Marketing'}`,
            title: 'Shop tech, gear & essentials online.',
            caption: `Discover computer clips, mobile phones, headphones, Bluetooth speakers, and creator essentials inside ${lang === 'rw' ? 'Ubucuruzi' : 'Marketing'}.`,
            bgImg: GAMING_CITY_IMG,
            primaryLabel: `Open ${lang === 'rw' ? 'Ubucuruzi' : 'Marketing'}`,
            primaryTarget: 'market' as PageId,
            secondaryLabel: 'Open Gaming Hub',
            secondaryTarget: 'gaming' as PageId,
          },
        ]),
    {
      eyebrow: 'Welcome to PK All · Share the Vibe',
      title: 'Great moments are better shared.',
      caption: 'Tap the share icon on any movie, reel, song, or highlight to invite friends straight back into PK All with one click.',
      bgImg: MUSIC_ARTIST_IMG,
      primaryLabel: 'Explore Trending',
      primaryTarget: 'video',
      secondaryLabel: 'Chat With Friends',
      secondaryTarget: 'chat',
    },
  ];

  const [musicIdx, setMusicIdx] = useState(0);
  const [reelIdx, setReelIdx] = useState(0);
  const [gamingIdx, setGamingIdx] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setHeroIdx((p) => (p + 1) % UNIVERSAL_SLIDES.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [UNIVERSAL_SLIDES.length]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (musicSlides.length > 0) setMusicIdx((p) => (p + 1) % musicSlides.length);
      if (reelHighlights.length > 0) setReelIdx((p) => (p + 1) % reelHighlights.length);
      if (gamingTrailers.length > 0) setGamingIdx((p) => (p + 1) % gamingTrailers.length);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [musicSlides.length, reelHighlights.length, gamingTrailers.length]);

  const handleHeroAction = (target: PageId | 'upload') => {
    if (target === 'upload') {
      onOpenUpload();
    } else {
      onNavigate(target);
    }
  };

  const isPremium = Boolean(user.premiumExpiresAt && user.premiumExpiresAt > Date.now());
  const activeTrailer = trailers[trailerIdx] || media[0];
  const activeMusic = musicSlides[musicIdx] || media[0];
  const activeReel = reelHighlights[reelIdx] || media[0];
  const activeGaming = gamingTrailers[gamingIdx] || gamingTrailers[0];
  const activeHero = UNIVERSAL_SLIDES[heroIdx % UNIVERSAL_SLIDES.length];

  const QUICK_HUB_TILES: Array<{
    label: string;
    sub: string;
    target: PageId | 'upload';
    Icon: typeof FilmReel;
  }> = [
    { label: 'Agasobanuye', sub: 'Movies & Series', target: 'agasobanuye', Icon: FilmReel },
    { label: 'Videos & Reels', sub: 'Trailers & Clips', target: 'video', Icon: Play },
    { label: 'Music Studio', sub: 'Audio & 1080P', target: 'music', Icon: MusicNotes },
    { label: 'Gaming', sub: '8K Trailers', target: 'gaming', Icon: GameController },
    { label: 'Sports', sub: 'Live Scores', target: 'sports', Icon: Trophy },
    { label: 'Kein Lite', sub: 'Chat & Groups', target: 'chat', Icon: ChatCircleDots },
    ...(lang === 'fr'
      ? []
      : [
          {
            label: lang === 'rw' ? 'Ubucuruzi' : 'Marketing',
            sub: 'Shop & Gear',
            target: 'market' as PageId,
            Icon: ShoppingBag,
          },
        ]),
    { label: 'Upload', sub: 'Reel Studio', target: 'upload', Icon: Plus },
  ];

  return (
    <div className="min-h-screen bg-[#050806] pb-24">
      {/* Top Bar: Clean PK All emblem + brand on left, compact quick actions on right (3-dots moved to bottom bar) */}
      <header className="sticky top-0 z-30 border-b border-[#00FF66]/20 bg-[#050806]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <PkBrandLogo
              className="animate-ring-beat h-9 w-9 rounded-xl border-2 border-[#00FF66] shadow-lg shadow-[#00FF66]/20"
              svgClassName="h-7 w-7"
            />
            <span className="font-display shrink-0 text-lg font-extrabold tracking-tight text-white">
              <span className="pk-keyword-gradient">PK</span> All
            </span>
            <span className="hidden truncate text-[11px] text-neutral-400 md:inline-flex md:items-center md:gap-1">
              <span>{user.flag}</span>
              <UserNameWithBadge
                name={user.displayName || user.username}
                isAdmin={user.isAdmin}
                isVerified={user.isVerified}
                badgeSize={13}
              />
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">

            <button
              type="button"
              onClick={onOpenLanguage}
              title="Change Language"
              className="flex items-center gap-1 whitespace-nowrap rounded-xl border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:border-[#00FF66]/45"
            >
              <span>{dict.flag}</span>
              <span>{dict.code}</span>
            </button>

            <button
              type="button"
              onClick={onOpenNotifications}
              title="Notifications"
              aria-label="Open Notifications"
              className="relative flex h-8 w-8 items-center justify-center rounded-xl border border-[#00FF66]/45 bg-[#0B110D] text-[#00FF66] hover:bg-[#00FF66]/15"
            >
              <Bell size={16} weight="fill" />
              {unreadChatCount + unreadNotifCount > 0 ? (
                <span className="font-mono-tabular absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">
                  {unreadChatCount + unreadNotifCount}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={onOpenPremium}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#00FF66] hover:bg-[#00FF66]/20"
            >
              <Crown size={14} weight="duotone" />
              <span className="hidden md:inline">
                {isPremium ? 'Premium Active' : 'Remove Watermark'}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 pt-5 sm:px-6">
        {/* Universal Hero Slideshow (14 Engaging Messages + Controls + Quick-Launch Hub) */}
        <section className="relative overflow-hidden rounded-3xl border border-[#00FF66]/30 bg-[#07150D] shadow-2xl shadow-black/50">
          {/* Ambient HD Backdrop */}
          <img
            src={activeHero.bgImg}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full scale-105 object-cover opacity-28 transition-all duration-700"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#050806]/95 via-[#071F11]/82 to-[#050806]/70" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050806] via-transparent to-black/25" />

          <div className="relative z-10 p-5 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em]">
                <Sparkle size={13} weight="fill" className="text-[#00FF66]" />
                <span className="pk-keyword-gradient">{activeHero.eyebrow}</span>
              </p>
            </div>

            <div className="mt-3 max-w-2xl">
              <h1 className="font-display text-2xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl">
                {activeHero.title}
              </h1>
              <p className="mt-2.5 max-w-xl text-xs leading-relaxed text-neutral-200 sm:text-sm">
                {activeHero.caption}
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleHeroAction(activeHero.primaryTarget)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-extrabold text-[#050806] transition-colors hover:bg-[#00E676]"
                >
                  <span>{activeHero.primaryLabel}</span>
                  <ArrowRight size={14} weight="bold" />
                </button>
                <button
                  type="button"
                  onClick={() => handleHeroAction(activeHero.secondaryTarget)}
                  className="rounded-xl border border-[#00FF66]/45 bg-[#050806]/75 px-4 py-2 text-xs font-bold text-[#00FF66] backdrop-blur-sm transition-colors hover:bg-[#00FF66]/15"
                >
                  {activeHero.secondaryLabel}
                </button>
              </div>
            </div>

            {/* Slide Progress Dots */}
            <div className="mt-5 flex flex-wrap items-center gap-1.5">
              {UNIVERSAL_SLIDES.map((s, idx) => (
                <button
                  key={s.title}
                  type="button"
                  onClick={() => setHeroIdx(idx)}
                  aria-label={`Message ${idx + 1}: ${s.title}`}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    idx === heroIdx
                      ? 'w-7 bg-[#00FF66]'
                      : 'w-2 bg-white/30 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>

            {/* Quick-Launch Hub Rail */}
            <div className="no-scrollbar mt-5 flex items-stretch gap-2 overflow-x-auto border-t border-white/10 pt-4">
              {QUICK_HUB_TILES.map((tile) => {
                const Icon = tile.Icon;
                return (
                  <button
                    key={tile.label}
                    type="button"
                    onClick={() => handleHeroAction(tile.target)}
                    className="group flex shrink-0 items-center gap-2.5 rounded-2xl border border-white/10 bg-[#050806]/80 px-3 py-2 text-left backdrop-blur-sm transition-colors hover:border-[#00FF66]/55 hover:bg-[#0B110D]"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#00FF66]/12 text-[#00FF66] transition-colors group-hover:bg-[#00FF66] group-hover:text-[#050806]">
                      <Icon size={16} weight="duotone" />
                    </span>
                    <div>
                      <p className="whitespace-nowrap text-xs font-bold text-white">{tile.label}</p>
                      <p className="whitespace-nowrap text-[10px] text-neutral-400">{tile.sub}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <GlobeHemisphereWest
            size={180}
            weight="duotone"
            className="pointer-events-none absolute -bottom-8 right-6 text-[#00FF66]/12 sm:right-12"
          />
        </section>

        {/* Personalized Smart Feed */}
        <ForYouBotSection
          user={user}
          media={media}
          isPremium={isPremium}
          onWatch={onWatchItem}
          onShare={onShareItem}
          onToggleWatchlist={onToggleWatchlist}
        />

        {/* Marketing (EN) / Ubucuruzi (RW) Products Slideshow — hidden in Français */}
        {lang !== 'fr' ? (
        <section aria-labelledby="home-marketing-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShoppingBag size={18} weight="duotone" className="text-[#FF7A00]" />
              <div>
                <h2
                  id="home-marketing-heading"
                  className="font-display text-base font-bold text-white sm:text-lg"
                >
                  <span className="text-[#FF7A00]">
                    {lang === 'rw' ? 'Ubucuruzi' : 'Marketing'}
                  </span>
                </h2>
                <p className="text-[11px] text-neutral-400">
                  {marketProducts.length > 0
                    ? `${marketProducts.length} posted product${marketProducts.length === 1 ? '' : 's'} streaming live`
                    : 'Shop computer clips, mobile phones, headphones & Bluetooth speakers'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('market')}
                aria-label={`Open ${lang === 'rw' ? 'Ubucuruzi' : 'Marketing'} Shopping Cart (${cartCount} items)`}
                className="animate-cart-beat relative inline-flex items-center gap-1.5 rounded-xl border border-[#FFB366]/60 bg-[#FF7A00] px-3 py-1.5 text-xs font-extrabold text-white shadow-lg shadow-[#FF7A00]/30 hover:bg-[#FF8C1A]"
              >
                <ShoppingCart size={15} weight="fill" />
                <span>Cart</span>
                <span className="font-mono-tabular flex h-4 min-w-[16px] items-center justify-center rounded-full bg-white px-1 text-[10px] font-black text-[#FF7A00]">
                  {cartCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('market')}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-semibold text-[#00FF66] hover:underline"
              >
                Shop All
                <ArrowRight size={14} weight="bold" />
              </button>
            </div>
          </div>

          {activeMarketProduct ? (
            <div className="space-y-3 rounded-3xl border border-[#FF7A00]/35 bg-gradient-to-r from-[#1A0E04] via-[#0B110D] to-[#07150D] p-4 shadow-xl sm:p-5">
              <div className="grid items-center gap-4 sm:grid-cols-12">
                <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-white/10 bg-black sm:col-span-5">
                  <img
                    src={activeMarketProduct.images[0]}
                    alt={activeMarketProduct.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-500"
                  />
                  <span className="absolute left-2.5 top-2.5 rounded-lg bg-[#FF7A00] px-2 py-0.5 text-[10px] font-extrabold text-white">
                    {activeMarketProduct.category}
                  </span>
                  {activeMarketProduct.status === 'sold' ? (
                    <span className="absolute bottom-2.5 left-2.5 rounded-lg bg-rose-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                      SOLD
                    </span>
                  ) : null}
                  {marketProducts.length > 1 ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setMarketSlideIdx(
                            (prev) => (prev - 1 + marketProducts.length) % marketProducts.length
                          )
                        }
                        aria-label="Previous product"
                        className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-white hover:bg-[#FF7A00]"
                      >
                        <CaretLeft size={15} weight="bold" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setMarketSlideIdx((prev) => (prev + 1) % marketProducts.length)
                        }
                        aria-label="Next product"
                        className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-white hover:bg-[#FF7A00]"
                      >
                        <CaretRight size={15} weight="bold" />
                      </button>
                    </>
                  ) : null}
                </div>

                <div className="space-y-2.5 sm:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-tabular text-xs font-semibold text-neutral-400">
                      {(marketSlideIdx % marketProducts.length) + 1} / {marketProducts.length}
                    </span>
                    <span className="font-mono-tabular text-xl font-black text-[#FF7A00]">
                      {activeMarketProduct.currency}{' '}
                      {Number(activeMarketProduct.price || 0).toLocaleString(undefined, {
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-extrabold text-white sm:text-xl">
                    {activeMarketProduct.title}
                  </h3>
                  <p className="line-clamp-2 text-xs leading-relaxed text-neutral-300">
                    {activeMarketProduct.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-300">
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={13} weight="fill" className="text-[#00FF66]" />
                      {activeMarketProduct.location}
                    </span>
                    <span>
                      Seller:{' '}
                      <UserNameWithBadge
                        name={activeMarketProduct.sellerName}
                        isVerified={activeMarketProduct.sellerVerified}
                        badgeSize={13}
                        className="font-semibold text-white"
                      />
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={activeMarketProduct.status === 'sold'}
                      onClick={() => {
                        addProductToCart(activeMarketProduct, 1);
                        setHomeAddedProductId(activeMarketProduct.id);
                        window.setTimeout(
                          () =>
                            setHomeAddedProductId((prev) =>
                              prev === activeMarketProduct.id ? null : prev
                            ),
                          1200
                        );
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition-colors disabled:opacity-45 ${
                        homeAddedProductId === activeMarketProduct.id
                          ? 'bg-[#00FF66] text-[#050806]'
                          : 'bg-[#FF7A00] text-white hover:bg-[#FF8C1A]'
                      }`}
                    >
                      {homeAddedProductId === activeMarketProduct.id ? (
                        <>
                          <Check size={14} weight="bold" />
                          <span>Added to Cart</span>
                        </>
                      ) : (
                        <>
                          <ShoppingCart size={14} weight="fill" />
                          <span>
                            {activeMarketProduct.status === 'sold' ? 'Sold Out' : 'Add to Cart'}
                          </span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('market')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF66]/55 bg-[#00FF66]/15 px-3.5 py-2 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/25"
                    >
                      <ChatCircleDots size={15} weight="fill" />
                      <span>Chat Seller</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('market')}
                      className="rounded-xl border border-white/20 bg-black/40 px-3.5 py-2 text-xs font-bold text-white hover:border-[#00FF66]"
                    >
                      Open {lang === 'rw' ? 'Ubucuruzi' : 'Marketing'}
                    </button>
                  </div>
                </div>
              </div>

              {marketProducts.length > 1 ? (
                <div className="no-scrollbar flex items-center gap-2 overflow-x-auto border-t border-white/10 pt-3">
                  {marketProducts.map((mp, idx) => (
                    <button
                      key={mp.id}
                      type="button"
                      onClick={() => setMarketSlideIdx(idx)}
                      className={`flex shrink-0 items-center gap-2 rounded-xl border p-1.5 pr-2.5 text-left transition-colors ${
                        idx === marketSlideIdx % marketProducts.length
                          ? 'border-[#FF7A00] bg-[#FF7A00]/15'
                          : 'border-white/10 bg-[#050806]/70 hover:border-white/30'
                      }`}
                    >
                      <img
                        src={mp.images[0]}
                        alt={mp.title}
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 rounded-lg object-cover bg-black"
                      />
                      <div className="max-w-[110px]">
                        <p className="truncate text-[11px] font-bold text-white">{mp.title}</p>
                        <p className="font-mono-tabular truncate text-[10px] font-bold text-[#FF7A00]">
                          {mp.currency} {Number(mp.price || 0).toLocaleString()}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-[#FF7A00]/35 bg-[#0B110D] p-5">
              <div className="space-y-1">
                <p className="font-display text-sm font-bold text-white">
                  Explore {lang === 'rw' ? 'Ubucuruzi' : 'Marketing'} Online Shopping Mall
                </p>
                <p className="text-xs text-neutral-400">
                  Post products like computer clips, mobile phones, headphones &amp; Bluetooth speakers — every posted product automatically appears here as a slideshow.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('market')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF7A00] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#FF8C1A]"
              >
                <ShoppingCart size={15} weight="fill" />
                Open {lang === 'rw' ? 'Ubucuruzi' : 'Marketing'}
              </button>
            </div>
          )}
        </section>
        ) : null}

        {/* 1. Movie Trailers Slideshow (Full-Width, No Side Slide List) */}
        <section aria-labelledby="home-trailers-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2
                id="home-trailers-heading"
                className="font-display text-base font-bold text-white sm:text-lg"
              >
                <span className="pk-keyword-gradient">Movie Trailers</span> Showcase
              </h2>
              <p className="text-[11px] text-neutral-400">
                {trailerPhase === 'poster' ? 'HD Preview' : 'Auto-Playing Trailer'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('video')}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[#00FF66] hover:underline"
            >
              View more
              <ArrowRight size={14} weight="bold" />
            </button>
          </div>

          {activeTrailer ? (
            <div>
              {trailerPhase === 'poster' ? (
                <div className="relative mx-auto aspect-video max-h-[300px] sm:max-h-[340px] w-full max-w-2xl overflow-hidden rounded-2xl border border-[#00FF66]/25 bg-[#0B110D]">
                  <img
                    src={activeTrailer.thumbnailUrl}
                    alt={activeTrailer.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                  {(!isPremium || isUploadedMedia(activeTrailer)) && !/gta\s*(vi|6)/i.test(activeTrailer.title) ? (
                    <img
                      src={PK_TRANSPARENT_WATERMARK_SVG}
                      alt="PK All Watermark"
                      className="pointer-events-none absolute right-3 top-3 h-7 w-7 opacity-85 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                    />
                  ) : null}
                  <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-[#00FF66]">
                        {activeTrailer.category} · {activeTrailer.year} · {activeTrailer.qualityBadge}
                      </p>
                      <h3 className="font-display mt-0.5 truncate text-base font-bold text-white sm:text-lg">
                        {activeTrailer.title}
                      </h3>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onShareItem(activeTrailer)}
                        aria-label={`Share ${activeTrailer.title}`}
                        title={`Share ${activeTrailer.title}`}
                        className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white hover:border-[#00FF66] hover:text-[#00FF66]"
                      >
                        <ShareNetwork size={16} weight="duotone" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          recordWatchSignal(user.id, activeTrailer, 'view');
                          setTrailerPhase('playing');
                        }}
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-[#00FF66] text-[#050806]"
                        aria-label="Start trailer playback now"
                      >
                        <Play size={18} weight="fill" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <WatermarkPlayer
                  mediaId={activeTrailer.id}
                  title={activeTrailer.title}
                  subtitle={activeTrailer.subtitle}
                  thumbnailUrl={activeTrailer.thumbnailUrl}
                  mediaUrl={activeTrailer.mediaUrl}
                  embedUrlOverride={activeTrailer.embedUrl}
                  streamTypeOverride={activeTrailer.streamType}
                  qualityBadge={activeTrailer.qualityBadge}
                  isPremium={isPremium}
                  alwaysWatermark={isUploadedMedia(activeTrailer)}
                  autoPlay
                  onRequestPremium={onOpenPremium}
                  onShare={() => onShareItem(activeTrailer)}
                  onPlayTracked={() => recordWatchSignal(user.id, activeTrailer, 'view')}
                  onDownloadTracked={() => recordWatchSignal(user.id, activeTrailer, 'download')}
                />
              )}
            </div>
          ) : null}
        </section>

        {/* 2. Music Artists & Song News Slideshow (Full-Width, No Slide List) */}
        <section aria-labelledby="home-music-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <MusicNotes size={18} weight="duotone" className="text-[#00FF66]" />
              <h2 id="home-music-heading" className="font-display text-base font-bold text-white sm:text-lg">
                <span className="pk-keyword-gradient">Music Artists</span> &amp; <span className="pk-accent-2">Song News</span>
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('music')}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[#00FF66] hover:underline"
            >
              View more
              <ArrowRight size={14} weight="bold" />
            </button>
          </div>

          {activeMusic ? (
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0B110D]">
              <img
                src={activeMusic.thumbnailUrl}
                alt={activeMusic.artistName || activeMusic.title}
                referrerPolicy="no-referrer"
                className="h-60 w-full object-cover sm:h-72"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent" />
              {!isPremium || isUploadedMedia(activeMusic) ? (
                <img
                  src={PK_TRANSPARENT_WATERMARK_SVG}
                  alt="Watermark"
                  className="pointer-events-none absolute right-3 top-3 h-7 w-7 opacity-85 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                />
              ) : null}
              <div className="absolute bottom-4 left-4 right-4 flex flex-wrap items-end justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-[11px] font-medium text-[#00FF66]">
                    Album: {activeMusic.albumName || 'PK All Singles'} · {activeMusic.category}
                  </p>
                  <h3 className="font-display text-base font-bold text-white sm:text-lg">
                    {activeMusic.title}
                  </h3>
                  <p className="text-[11px] text-neutral-300">
                    Artist: {activeMusic.artistName || activeMusic.creatorName} · {activeMusic.duration}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onShareItem(activeMusic)}
                    aria-label={`Share ${activeMusic.title}`}
                    title={`Share ${activeMusic.title}`}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/25 bg-black/70 text-white hover:border-[#00FF66] hover:text-[#00FF66]"
                  >
                    <ShareNetwork size={15} weight="duotone" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onWatchItem(activeMusic)}
                    className="rounded-xl bg-[#00FF66] px-3.5 py-2 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
                  >
                    Open Music Studio
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </section>

        {/* Mid-Page Spotlight */}
        <section className="rounded-2xl border border-[#00FF66]/25 bg-[#0B110D] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkle size={18} weight="duotone" className="text-[#00FF66]" />
              <h2 className="font-display text-sm font-bold text-white sm:text-base">
                Freshly Uploaded Across PK All
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('video')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-3.5 py-1.5 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
            >
              View more
              <ArrowRight size={14} weight="bold" />
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {freshUploads.map((item) => (
              <div
                key={item.id}
                className="group relative overflow-hidden rounded-xl border border-white/10 bg-[#050806] transition-colors hover:border-[#00FF66]/45"
              >
                <button
                  type="button"
                  onClick={() => onWatchItem(item)}
                  className="block w-full text-left"
                >
                  <div className="relative aspect-[4/3] overflow-hidden">
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    {(!isPremium || isUploadedMedia(item)) && !/gta\s*(vi|6)/i.test(item.title) ? (
                      <img
                        src={PK_TRANSPARENT_WATERMARK_SVG}
                        alt="PK All Watermark"
                        className="pointer-events-none absolute right-2 top-2 h-4 w-4 object-contain drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]"
                      />
                    ) : null}
                  </div>
                </button>
                <div className="flex items-center justify-between gap-2 p-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-white">{item.title}</p>
                    <p className="mt-0.5 truncate text-[10px] text-neutral-400">
                      {item.category} · {item.year}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onShareItem(item)}
                    aria-label={`Share ${item.title}`}
                    title={`Share ${item.title}`}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                  >
                    <ShareNetwork size={13} weight="duotone" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Reels & Video Interaction Showcase */}
        <section aria-labelledby="home-reels-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <FilmReel size={18} weight="duotone" className="text-[#00FF66]" />
              <h2 id="home-reels-heading" className="font-display text-base font-bold text-white sm:text-lg">
                <span className="pk-keyword-gradient">Reels</span> &amp; <span className="pk-accent-2">Interactive</span> Videos
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('video')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[#00FF66] hover:underline"
              >
                View more
                <ArrowRight size={14} weight="bold" />
              </button>
            </div>
          </div>

          {activeReel ? (
            <div className="grid gap-4 md:grid-cols-12">
              <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0B110D] md:col-span-7">
                <img
                  src={activeReel.thumbnailUrl}
                  alt={activeReel.title}
                  referrerPolicy="no-referrer"
                  className="h-56 w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                {!isPremium || isUploadedMedia(activeReel) ? (
                  <img
                    src={PK_TRANSPARENT_WATERMARK_SVG}
                    alt="Watermark"
                    className="pointer-events-none absolute right-3 top-3 h-7 w-7 opacity-85 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                  />
                ) : null}
                <div className="absolute bottom-3.5 left-3.5 right-3.5 flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-medium text-[#00FF66]">
                      {activeReel.creatorName} · {activeReel.category}
                    </p>
                    <h3 className="font-display text-base font-bold text-white">{activeReel.title}</h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onShareItem(activeReel)}
                      aria-label="Share reel"
                      className="flex h-8 w-8 items-center justify-center rounded-xl bg-black/70 text-white hover:text-[#00FF66]"
                    >
                      <ShareNetwork size={15} weight="duotone" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onWatchItem(activeReel)}
                      className="rounded-xl bg-[#00FF66] px-3 py-1.5 text-xs font-bold text-[#050806]"
                    >
                      Watch Reels
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-col justify-center gap-2.5 rounded-2xl border border-white/10 bg-[#0B110D] p-4 md:col-span-5">
                <h3 className="font-display text-sm font-bold text-white">
                  Built for 2026 Vertical Discovery
                </h3>
                <div className="grid grid-cols-2 gap-2.5 text-[11px] text-neutral-300">
                  <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#050806] p-2.5">
                    <Heart size={15} weight="duotone" className="text-[#00FF66]" />
                    <span>Instant Likes &amp; Saves</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#050806] p-2.5">
                    <ChatCircleDots size={15} weight="duotone" className="text-[#00FF66]" />
                    <span>Live Comments</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#050806] p-2.5">
                    <UserPlus size={15} weight="duotone" className="text-[#00FF66]" />
                    <span>Follow Creators</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#050806] p-2.5">
                    <ShareNetwork size={15} weight="duotone" className="text-[#00FF66]" />
                    <span>Multi-App Sharing</span>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </section>

        {/* 4. 8K Gaming Trailers */}
        <section aria-labelledby="home-gaming-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <GameController size={18} weight="duotone" className="text-[#00FF66]" />
              <h2 id="home-gaming-heading" className="font-display text-base font-bold text-white sm:text-lg">
                <span className="pk-keyword-gradient">8K Gaming</span> Trailers (GTA V, FC 26, Fortnite &amp; More)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('gaming')}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[#00FF66] hover:underline"
            >
              Watch all games
              <ArrowRight size={14} weight="bold" />
            </button>
          </div>

          {activeGaming ? (
            <WatermarkPlayer
              mediaId={activeGaming.id}
              title={activeGaming.title}
              subtitle={activeGaming.subtitle}
              thumbnailUrl={activeGaming.thumbnailUrl}
              mediaUrl={activeGaming.mediaUrl}
              embedUrlOverride={activeGaming.embedUrl}
              streamTypeOverride={activeGaming.streamType}
              qualityBadge="8K"
              isPremium={isPremium}
              alwaysWatermark={isUploadedMedia(activeGaming)}
              autoPlay
              onRequestPremium={onOpenPremium}
              onShare={() => onShareItem(activeGaming)}
              onPlayTracked={() => recordWatchSignal(user.id, activeGaming, 'view')}
              onDownloadTracked={() => recordWatchSignal(user.id, activeGaming, 'download')}
            />
          ) : null}
        </section>

        {/* 5. Live 3-Hour Entertainment Newsroom (Sports Players, Gaming Videos, Music Artists, Movie Players & Live Culture) */}
        <section aria-labelledby="home-sports-heading" className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Newspaper size={18} weight="duotone" className="text-[#00FF66]" />
              <div>
                <h2 id="home-sports-heading" className="font-display text-base font-bold text-white sm:text-lg">
                  <span className="pk-accent-2">Live</span> Entertainment <span className="pk-keyword-gradient">Newsroom</span>
                </h2>
                <p className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                  <Clock size={12} weight="duotone" className="text-[#00FF66]" />
                  <span>Auto-updated every 5 minutes · Next drop in {formatRemainingTime(nextNewsSyncAt)}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRefreshNews}
                disabled={newsRefreshing}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-semibold text-[#00FF66] hover:bg-[#00FF66]/20 disabled:opacity-50"
              >
                <ArrowsClockwise
                  size={13}
                  weight="bold"
                  className={newsRefreshing ? 'animate-spin' : ''}
                />
                <span>{newsRefreshing ? 'Updating...' : 'Refresh'}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('sports')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[#00FF66] hover:underline"
              >
                Sports Hub
                <ArrowRight size={14} weight="bold" />
              </button>
            </div>
          </div>

          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
            {NEWS_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setNewsCategory(cat)}
                className={`whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  newsCategory === cat
                    ? 'bg-[#00FF66] text-[#050806]'
                    : 'border border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            {filteredNews.slice(0, 6).map((item) => (
              <article
                key={item.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-[#0B110D] p-3.5 transition-colors hover:border-[#00FF66]/35"
              >
                <div className="flex items-start gap-3.5">
                  <img
                    src={item.thumbnailUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="h-20 w-24 shrink-0 rounded-xl object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[10px] font-bold uppercase tracking-wider text-[#00FF66]">
                        {item.category}
                      </span>
                      <span className="font-mono-tabular shrink-0 text-[10px] text-neutral-400">
                        {new Date(item.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <h3 className="mt-1 line-clamp-2 font-display text-xs font-bold text-white sm:text-sm">
                      {item.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-[11px] text-neutral-400">
                      {item.description}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[11px]">
                  <span className="truncate text-neutral-400">
                    {item.sourceName || item.creatorName}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onShareItem(item)}
                      aria-label={`Share ${item.title}`}
                      title={`Share ${item.title}`}
                      className="flex h-6 w-6 items-center justify-center rounded-md border border-white/10 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                    >
                      <ShareNetwork size={12} weight="duotone" />
                    </button>
                    {item.externalUrl && !isUploadedMedia(item) ? (
                      <a
                        href={item.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#00FF66] hover:underline"
                      >
                        <span>Read story</span>
                        <ArrowSquareOut size={12} weight="bold" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(
                            item.category.includes('Gaming')
                              ? 'gaming'
                              : item.category.includes('Music')
                                ? 'music'
                                : item.category.includes('Movie')
                                  ? 'agasobanuye'
                                  : 'sports'
                          )
                        }
                        className="font-semibold text-[#00FF66] hover:underline"
                      >
                        View in app →
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Trending Now in Agasobanuyekeinnow */}
        {trendingAga.length > 0 ? (
          <section aria-labelledby="home-trending-aga-heading" className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <FilmReel size={18} weight="duotone" className="text-[#00FF66]" />
                <h2 id="home-trending-aga-heading" className="font-display text-base font-bold text-white sm:text-lg">
                  <span className="pk-accent-2">Trending Now</span> in <span className="pk-keyword-gradient">Agasobanuyekeinnow</span>
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('agasobanuye')}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-semibold text-[#00FF66] hover:underline"
              >
                View All
                <ArrowRight size={13} weight="bold" />
              </button>
            </div>

            {canWatchAgasobanuye(user) ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-6">
                {trendingAga.map((m) => (
                  <div
                    key={m.id}
                    className="group relative overflow-hidden rounded-2xl border border-white/10 bg-[#0B110D] text-left transition-colors hover:border-[#00FF66]/55"
                  >
                    <button
                      type="button"
                      onClick={() => onWatchItem(m)}
                      className="relative block aspect-[3/4] w-full overflow-hidden text-left"
                    >
                      <img
                        src={m.thumbnailUrl}
                        alt={m.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
                      <span
                        className={`font-mono-tabular absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-extrabold shadow ${
                          /^S\d+\s*EP/i.test(m.qualityBadge || '')
                            ? 'bg-[#00FF66] text-[#050806]'
                            : 'bg-red-600 text-white'
                        }`}
                      >
                        {m.qualityBadge || 'HD'}
                      </span>
                      {!isPremium || isUploadedMedia(m) ? (
                        <img
                          src={PK_TRANSPARENT_WATERMARK_SVG}
                          alt="PK All Watermark"
                          className="pointer-events-none absolute right-2 bottom-12 h-4 w-4 object-contain drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]"
                        />
                      ) : null}
                      <div className="absolute bottom-2 left-2 right-2">
                        <p className="truncate text-xs font-bold text-white">{m.title}</p>
                        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[10px] text-[#00FF66]">
                          {m.translatorName ? (
                            <img
                              src={m.translatorAvatar || resolveTranslatorAvatar(m.translatorName)}
                              alt={m.translatorName}
                              referrerPolicy="no-referrer"
                              className="h-3.5 w-3.5 shrink-0 rounded-full border border-[#00FF66]/60 object-cover"
                            />
                          ) : null}
                          <span className="truncate">
                            {m.translatorName} · {m.year}
                          </span>
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onShareItem(m)}
                      aria-label={`Share ${m.title}`}
                      title={`Share ${m.title}`}
                      className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg border border-white/25 bg-black/70 text-white hover:border-[#00FF66] hover:text-[#00FF66]"
                    >
                      <ShareNetwork size={13} weight="duotone" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="relative overflow-hidden rounded-2xl border border-amber-400/30 bg-[#0B110D] p-4">
                <div className="pointer-events-none grid grid-cols-3 gap-3 opacity-35 blur-md sm:grid-cols-6">
                  {trendingAga.map((m) => (
                    <img
                      key={m.id}
                      src={m.thumbnailUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="aspect-[3/4] w-full rounded-xl object-cover"
                    />
                  ))}
                </div>
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#050806]/65 p-4 text-center backdrop-blur-[2px]">
                  <Lock size={24} weight="duotone" className="text-amber-300" />
                  <p className="mt-1.5 font-display text-xs font-bold text-white sm:text-sm">
                    Agasobanuyekeinnow Blurred Outside Rwanda &amp; Burundi
                  </p>
                  <p className="mt-0.5 text-[11px] text-neutral-300">
                    Switch country to Rwanda (+250) or Burundi (+257) in Kein Lite Settings to unlock full narrated streaming.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('chat')}
                    className="mt-2.5 rounded-xl bg-[#00FF66] px-3.5 py-1.5 text-xs font-bold text-[#050806]"
                  >
                    Switch Country (+250 / +257)
                  </button>
                </div>
              </div>
            )}
          </section>
        ) : null}

        {/* Quick Launch Cards & Watchlist */}
        <section className="space-y-3.5">
          {watchlistItems.length > 0 ? (
            <div className="space-y-2.5 rounded-2xl border border-[#00FF66]/25 bg-[#0B110D] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BookmarkSimple size={16} weight="duotone" className="text-[#00FF66]" />
                  <h2 className="font-display text-sm font-bold text-white">
                    {dict.btn_watch_later} ({watchlistItems.length})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('agasobanuye')}
                  className="text-xs font-semibold text-[#00FF66] hover:underline"
                >
                  Open Library →
                </button>
              </div>
              <div className="no-scrollbar flex items-center gap-3 overflow-x-auto pb-1">
                {watchlistItems.map((item) => (
                  <div
                    key={item.id}
                    className="relative w-36 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#050806] text-left hover:border-[#00FF66]/45"
                  >
                    <button
                      type="button"
                      onClick={() => onWatchItem(item)}
                      className="block w-full text-left"
                    >
                      <img
                        src={item.thumbnailUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="h-20 w-full object-cover"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onShareItem(item)}
                      aria-label={`Share ${item.title}`}
                      className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md border border-white/20 bg-black/75 text-white hover:border-[#00FF66] hover:text-[#00FF66]"
                    >
                      <ShareNetwork size={12} weight="duotone" />
                    </button>
                    <div className="p-2">
                      <p className="truncate text-xs font-bold text-white">{item.title}</p>
                      <p className="truncate text-[10px] text-[#00FF66]">{item.category}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onNavigate('sports')}
              className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#0B110D] p-3.5 text-left hover:border-[#00FF66]/45"
            >
              <div>
                <p className="text-[11px] font-bold text-[#00FF66]">World {dict.nav_sports}</p>
                <p className="mt-0.5 text-xs font-bold text-white sm:text-sm">Live Scores &amp; Highlights</p>
              </div>
              <Trophy size={22} weight="duotone" className="text-[#00FF66]" />
            </button>
            {lang !== 'fr' ? (
              <button
                type="button"
                onClick={() => onNavigate('market')}
                className="flex items-center justify-between rounded-2xl border border-[#FF7A00]/30 bg-[#0B110D] p-3.5 text-left hover:border-[#FF7A00]/70"
              >
                <div>
                  <p className="text-[11px] font-bold text-[#FF7A00]">{dict.nav_market}</p>
                  <p className="mt-0.5 text-xs font-bold text-white sm:text-sm">Online Shopping Mall &amp; Gear</p>
                </div>
                <span className="animate-cart-beat flex h-10 w-10 items-center justify-center rounded-xl bg-[#FF7A00] text-white">
                  <ShoppingCart size={20} weight="fill" />
                </span>
              </button>
            ) : null}
          </div>
        </section>

        <SocialConnectBar runtimeConfig={runtimeConfig} />
      </main>
    </div>
  );
}
