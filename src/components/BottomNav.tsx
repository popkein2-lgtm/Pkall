import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChatCircleDots,
  DotsThreeOutline,
  FilmReel,
  GameController,
  House,
  MagnifyingGlass,
  MusicNotes,
  Palette,
  Play,
  ShoppingBag,
  SignOut,
  Trophy,
  X,
} from '@phosphor-icons/react';
import { I18N } from '../data/i18n.ts';
import type { LanguageCode, MediaItem, PageId } from '../types/pkall.ts';
import {
  APP_THEMES,
  applyAppTheme,
  getSavedAppTheme,
  type AppThemeId,
} from '../utils/appThemes.ts';
import { PkAiLogo } from './PkAiLogo.tsx';

interface BottomNavProps {
  activePage: PageId;
  lang: LanguageCode;
  unreadChatCount: number;
  points: number;
  media?: MediaItem[];
  onWatchItem?: (item: MediaItem) => void;
  onNavigate: (page: PageId) => void;
  onOpenUpload: () => void;
  onLogout: () => void;
}

type SearchFilterKey = 'All' | 'Movies' | 'Agasobanuye' | 'Reels' | 'Music' | 'Gaming' | 'Sports';

const SEARCH_FILTERS: SearchFilterKey[] = [
  'All',
  'Movies',
  'Agasobanuye',
  'Reels',
  'Music',
  'Gaming',
  'Sports',
];

function formatKindLabel(kind: MediaItem['kind']): string {
  switch (kind) {
    case 'agasobanuye':
      return 'Agasobanuye';
    case 'trailer':
      return 'Movie';
    case 'reel':
      return 'Reel';
    case 'music_video':
      return 'Music Video';
    case 'music_audio':
      return 'Audio';
    case 'gaming':
      return 'Gaming';
    case 'sports_player':
      return 'Sports';
    default:
      return 'Media';
  }
}

/** 2026 modern Video icon: crisp rounded broadcast frame with bold play glyph */
function VideoIcon2026({ active }: { active: boolean }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`transition-transform duration-150 ${active ? 'scale-110' : 'group-hover:scale-105'}`}
    >
      <rect
        x="2.25"
        y="4.25"
        width="19.5"
        height="15.5"
        rx="4.8"
        fill={active ? 'currentColor' : 'none'}
        fillOpacity={active ? 0.2 : 0}
        stroke="currentColor"
        strokeWidth="2.1"
      />
      <path
        d="M9.75 8.85L15.65 12L9.75 15.15V8.85Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      <circle cx="17.8" cy="7.4" r="1.25" fill="currentColor" />
    </svg>
  );
}

export function BottomNav({
  activePage,
  lang,
  unreadChatCount,
  media = [],
  onWatchItem,
  onNavigate,
  onLogout,
}: BottomNavProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState<SearchFilterKey>('All');
  const [themeId, setThemeId] = useState<AppThemeId>(() => getSavedAppTheme());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dict = I18N[lang];

  useEffect(() => {
    if (!searchOpen) return;
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSearchOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [searchOpen]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const parts = q ? q.split(/\s+/).filter(Boolean) : [];
    const filtered = media.filter((item) => {
      if (searchFilter === 'Movies' && item.kind !== 'trailer' && item.kind !== 'agasobanuye') {
        return false;
      }
      if (searchFilter === 'Agasobanuye' && item.kind !== 'agasobanuye') return false;
      if (searchFilter === 'Reels' && item.kind !== 'reel') return false;
      if (
        searchFilter === 'Music' &&
        item.kind !== 'music_audio' &&
        item.kind !== 'music_video'
      ) {
        return false;
      }
      if (searchFilter === 'Gaming' && item.kind !== 'gaming') return false;
      if (searchFilter === 'Sports' && item.kind !== 'sports_player') return false;
      if (parts.length === 0) return true;
      const hay = [
        item.title,
        item.description,
        item.category,
        item.year,
        item.artistName,
        item.albumName,
        item.translatorName,
        formatKindLabel(item.kind),
        ...(Array.isArray(item.genres) ? item.genres : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return parts.every((part) => hay.includes(part));
    });
    return filtered.slice(0, 36);
  }, [media, searchQuery, searchFilter]);

  const isMoreActive =
    activePage === 'agasobanuye' ||
    activePage === 'sports' ||
    activePage === 'gaming' ||
    activePage === 'market';

  const handleGo = (page: PageId) => {
    setMoreOpen(false);
    setSearchOpen(false);
    onNavigate(page);
  };

  const handlePickTheme = (nextId: AppThemeId) => {
    const applied = applyAppTheme(nextId);
    setThemeId(applied);
  };

  const handleOpenSearch = () => {
    setMoreOpen(false);
    setSearchOpen(true);
  };

  const handleSelectResult = (item: MediaItem) => {
    setSearchOpen(false);
    setSearchQuery('');
    if (onWatchItem) {
      onWatchItem(item);
      return;
    }
    if (item.kind === 'agasobanuye') onNavigate('agasobanuye');
    else if (item.kind === 'music_audio' || item.kind === 'music_video') onNavigate('music');
    else if (item.kind === 'gaming') onNavigate('gaming');
    else if (item.kind === 'sports_player') onNavigate('sports');
    else onNavigate('video');
  };

  const renderMoreMenu = (desktopMode: boolean) => (
    <div
      className={
        desktopMode
          ? 'fixed bottom-4 left-[96px] z-50 w-64 rounded-2xl border border-[#00FF66]/40 bg-[#0B110D] p-2 shadow-2xl'
          : 'mx-auto max-w-4xl px-2'
      }
    >
      <div
        className={
          desktopMode
            ? 'space-y-1'
            : 'ml-auto mb-2 w-64 space-y-1 rounded-2xl border border-[#00FF66]/40 bg-[#0B110D] p-2 shadow-2xl'
        }
      >
        <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-bold text-neutral-300">
          <span>Explore PK All</span>
          <button
            type="button"
            onClick={() => setMoreOpen(false)}
            aria-label="Close menu"
            className="rounded-lg p-1 text-neutral-300 hover:text-white"
          >
            <X size={14} weight="bold" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => handleGo('agasobanuye')}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-white hover:bg-[#00FF66]/15 hover:text-[#00FF66]"
        >
          <FilmReel size={16} weight="bold" className="text-[#00FF66]" />
          <span>Agasobanuyekeinnow</span>
        </button>
        <button
          type="button"
          onClick={() => handleGo('sports')}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-white hover:bg-[#00FF66]/15 hover:text-[#00FF66]"
        >
          <Trophy size={16} weight="bold" className="text-[#00FF66]" />
          <span>World {dict.nav_sports}</span>
        </button>
        <button
          type="button"
          onClick={() => handleGo('gaming')}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-white hover:bg-[#00FF66]/15 hover:text-[#00FF66]"
        >
          <GameController size={16} weight="bold" className="text-[#00FF66]" />
          <span>{dict.nav_gaming} Videos</span>
        </button>
        {lang !== 'fr' ? (
          <button
            type="button"
            onClick={() => handleGo('market')}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-white hover:bg-[#00FF66]/15 hover:text-[#00FF66]"
          >
            <ShoppingBag size={16} weight="bold" className="text-[#FF7A00]" />
            <span>{dict.nav_market}</span>
          </button>
        ) : null}

        <div className="my-1.5 border-t border-white/10" />

        <div className="px-2.5 py-1">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-neutral-300">
            <Palette size={14} weight="bold" className="text-[#00FF66]" />
            <span>Theme</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {APP_THEMES.map((option) => {
              const selected = themeId === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => handlePickTheme(option.id)}
                  className={`flex items-center gap-1.5 rounded-xl border px-2 py-1.5 text-[11px] font-bold transition-colors ${
                    selected
                      ? 'border-[#00FF66] bg-[#00FF66]/15 text-white'
                      : 'border-white/15 bg-[#050806] text-neutral-200 hover:border-white/35'
                  }`}
                >
                  <span
                    className="h-3 w-3 shrink-0 rounded-full border border-white/30"
                    style={{ backgroundColor: option.accent }}
                  />
                  <span className="truncate">{option.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="my-1.5 border-t border-white/10" />

        <button
          type="button"
          onClick={() => {
            setMoreOpen(false);
            onLogout();
          }}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-red-300 hover:bg-red-500/15"
        >
          <SignOut size={16} weight="bold" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  const renderNavItems = (layout: 'desktop' | 'mobile') => {
    const isDesktop = layout === 'desktop';
    const itemBase = isDesktop
      ? 'group relative flex w-full min-h-[56px] flex-col items-center justify-center gap-1 rounded-2xl px-1.5 py-2 transition-all duration-150'
      : 'group relative flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1 transition-all duration-150';

    const indicator = isDesktop ? (
      <span className="absolute left-0 top-1/2 h-7 w-1 -translate-y-1/2 rounded-r-full bg-[#00FF66]" />
    ) : (
      <span className="absolute bottom-0.5 h-0.5 w-4 rounded-full bg-[#00FF66]" />
    );

    const activeCls = isDesktop
      ? 'bg-[#00FF66]/15 text-[#00FF66]'
      : 'text-[#00FF66]';
    const idleCls = isDesktop
      ? 'text-neutral-100 hover:bg-white/10 hover:text-white'
      : 'text-neutral-100 hover:text-white';
    const labelCls = isDesktop
      ? 'whitespace-nowrap text-[10px] font-bold tracking-tight'
      : 'max-w-full truncate text-[9px] font-bold tracking-tight';

    return (
      <>
        <button
          type="button"
          onClick={() => handleGo('home')}
          className={`${itemBase} ${activePage === 'home' ? activeCls : idleCls}`}
        >
          <div className="relative flex h-6 w-6 items-center justify-center">
            <House
              size={isDesktop ? 22 : 20}
              weight={activePage === 'home' ? 'fill' : 'bold'}
              className={`transition-transform duration-150 ${
                activePage === 'home' ? 'scale-110' : 'group-hover:scale-105'
              }`}
            />
          </div>
          <span className={labelCls}>{dict.nav_home}</span>
          {activePage === 'home' ? indicator : null}
        </button>

        <button
          type="button"
          onClick={() => handleGo('video')}
          className={`${itemBase} ${activePage === 'video' ? activeCls : idleCls}`}
        >
          <div className="relative flex h-6 w-6 items-center justify-center">
            <VideoIcon2026 active={activePage === 'video'} />
          </div>
          <span className={labelCls}>{dict.nav_video}</span>
          {activePage === 'video' ? indicator : null}
        </button>

        <button
          type="button"
          onClick={() => handleGo('music')}
          className={`${itemBase} ${activePage === 'music' ? activeCls : idleCls}`}
        >
          <div className="relative flex h-6 w-6 items-center justify-center">
            <MusicNotes
              size={isDesktop ? 22 : 20}
              weight={activePage === 'music' ? 'fill' : 'bold'}
              className={`transition-transform duration-150 ${
                activePage === 'music' ? 'scale-110' : 'group-hover:scale-105'
              }`}
            />
          </div>
          <span className={labelCls}>{dict.nav_music}</span>
          {activePage === 'music' ? indicator : null}
        </button>

        <button
          type="button"
          onClick={() => handleGo('chat')}
          className={`${itemBase} ${activePage === 'chat' ? activeCls : idleCls}`}
        >
          <div className="relative flex h-6 w-6 items-center justify-center">
            <ChatCircleDots
              size={isDesktop ? 22 : 20}
              weight={activePage === 'chat' ? 'fill' : 'bold'}
              className={`transition-transform duration-150 ${
                activePage === 'chat' ? 'scale-110' : 'group-hover:scale-105'
              }`}
            />
            {unreadChatCount > 0 ? (
              <span className="font-mono-tabular absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">
                {unreadChatCount > 99 ? '99+' : unreadChatCount}
              </span>
            ) : null}
          </div>
          <span className={labelCls}>{dict.nav_chat}</span>
          {activePage === 'chat' ? indicator : null}
        </button>

        <button
          type="button"
          onClick={() => handleGo('ai')}
          className={`${itemBase} ${activePage === 'ai' ? activeCls : idleCls}`}
        >
          <div className="relative flex h-6 w-6 items-center justify-center">
            <PkAiLogo
              size={isDesktop ? 22 : 20}
              className={`transition-transform duration-150 ${
                activePage === 'ai' ? 'scale-110 text-[#00FF66]' : 'text-neutral-100 group-hover:scale-105'
              }`}
            />
          </div>
          <span className={labelCls}>{dict.nav_ai}</span>
          {activePage === 'ai' ? indicator : null}
        </button>

        <button
          type="button"
          onClick={handleOpenSearch}
          aria-expanded={searchOpen}
          aria-label="Search PK All"
          className={`${itemBase} ${searchOpen ? activeCls : idleCls}`}
        >
          <div className="relative flex h-6 w-6 items-center justify-center">
            <MagnifyingGlass
              size={isDesktop ? 22 : 20}
              weight={searchOpen ? 'fill' : 'bold'}
              className={`transition-transform duration-150 ${
                searchOpen ? 'scale-110' : 'group-hover:scale-105'
              }`}
            />
          </div>
          <span className={labelCls}>Search</span>
          {searchOpen ? indicator : null}
        </button>

        <button
          type="button"
          onClick={() => {
            setSearchOpen(false);
            setMoreOpen((v) => !v);
          }}
          aria-expanded={moreOpen}
          aria-label="More PK All Sections"
          className={`${itemBase} ${moreOpen || isMoreActive ? activeCls : idleCls}`}
        >
          <div className="relative flex h-6 w-6 items-center justify-center">
            <DotsThreeOutline
              size={isDesktop ? 22 : 20}
              weight={moreOpen || isMoreActive ? 'fill' : 'bold'}
            />
          </div>
          <span className={labelCls}>{dict.nav_more}</span>
          {isMoreActive ? indicator : null}
        </button>
      </>
    );
  };

  return (
    <>
      {moreOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px]"
          onClick={() => setMoreOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      {searchOpen ? (
        <div
          className="fixed inset-0 z-[60] flex items-start justify-center bg-[#050806]/85 p-3 pt-10 backdrop-blur-md sm:p-6 sm:pt-14"
          onClick={() => setSearchOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Search PK All"
        >
          <div
            className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#00FF66]/35 bg-[#0B110D] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b border-white/10 px-4 py-3">
              <MagnifyingGlass size={19} weight="bold" className="shrink-0 text-[#00FF66]" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search movies, series, Agasobanuye, reels, music, gaming, sports..."
                aria-label="Search all media"
                className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-neutral-400 outline-none"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="rounded-lg p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
                >
                  <X size={16} weight="bold" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search"
                className="rounded-xl border border-white/15 px-2.5 py-1 text-[11px] font-bold text-neutral-200 hover:border-[#00FF66]/50 hover:text-[#00FF66]"
              >
                Close
              </button>
            </div>

            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-white/10 px-4 py-2.5">
              {SEARCH_FILTERS.map((chip) => {
                const active = searchFilter === chip;
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setSearchFilter(chip)}
                    className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                      active
                        ? 'border-[#00FF66] bg-[#00FF66] text-[#050806]'
                        : 'border-white/15 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45 hover:text-white'
                    }`}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-3 sm:p-4">
              {searchResults.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                  <MagnifyingGlass size={30} className="text-neutral-500" />
                  <p className="text-sm font-semibold text-white">
                    No media matched &ldquo;{searchQuery.trim() || searchFilter}&rdquo;
                  </p>
                  <p className="text-xs text-neutral-400">
                    Try another keyword or switch category filter above.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {searchResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectResult(item)}
                      className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-[#050806] p-2 text-left transition-colors hover:border-[#00FF66]/55 hover:bg-[#00FF66]/5"
                    >
                      <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-xl bg-neutral-900">
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                        <span className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-[#00FF66]">
                          <Play size={10} weight="fill" />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="truncate text-xs font-bold text-white group-hover:text-[#00FF66]">
                          {item.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-neutral-400">
                          <span className="font-semibold text-[#00FF66]">
                            {formatKindLabel(item.kind)}
                          </span>
                          {item.year ? <span>· {item.year}</span> : null}
                          {item.artistName ? (
                            <span className="truncate">· {item.artistName}</span>
                          ) : item.translatorName ? (
                            <span className="truncate">· {item.translatorName}</span>
                          ) : null}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Desktop Left-Side Navigation Rail */}
      <aside
        aria-label="Primary Sidebar Navigation"
        className="fixed inset-y-0 left-0 z-50 hidden w-[88px] flex-col items-center justify-between border-r border-[#00FF66]/20 bg-[#050806]/95 px-2 py-4 backdrop-blur-lg md:flex"
      >
        <div className="flex w-full flex-col items-center gap-1.5 overflow-y-auto no-scrollbar">
          <button
            type="button"
            onClick={() => handleGo('home')}
            className="mb-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#00FF66]/45 bg-[#0B110D] text-sm font-black tracking-tight text-[#00FF66] shadow-lg transition-transform hover:scale-105"
            aria-label="PK All Home"
          >
            PK
          </button>
          {renderNavItems('desktop')}
        </div>

        <button
          type="button"
          onClick={() => handlePickTheme(themeId === 'cyberpunk-green' ? 'solar-orange' : 'cyberpunk-green')}
          title={`Switch to ${themeId === 'cyberpunk-green' ? 'Orange' : 'Green'} theme`}
          aria-label="Switch app color theme"
          className="mt-2 flex shrink-0 flex-col items-center gap-1 rounded-2xl border border-white/15 bg-[#0B110D] px-2.5 py-2 text-neutral-100 transition-colors hover:border-[#00FF66]"
        >
          <span
            className="h-4 w-4 rounded-full border border-white/40"
            style={{ backgroundColor: themeId === 'solar-orange' ? '#FF7A00' : '#00FF66' }}
          />
          <span className="text-[9px] font-bold">Theme</span>
        </button>
      </aside>

      {/* Desktop More Popover */}
      {moreOpen ? <div className="hidden md:block">{renderMoreMenu(true)}</div> : null}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Primary Bottom Navigation"
        className="fixed bottom-0 left-0 right-0 z-50 border-t border-[#00FF66]/20 bg-[#050806]/95 backdrop-blur-lg md:hidden"
      >
        {moreOpen ? renderMoreMenu(false) : null}
        <div className="mx-auto grid h-16 max-w-4xl grid-cols-7 items-center px-0.5 sm:px-2">
          {renderNavItems('mobile')}
        </div>
      </nav>
    </>
  );
}
