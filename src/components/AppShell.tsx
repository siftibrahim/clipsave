import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Bookmark,
  Clapperboard,
  Globe,
  History,
  Home,
  LayoutDashboard,
  Library,
  ListVideo,
  LogOut,
  MailWarning,
  Menu,
  Moon,
  Plus,
  PlusCircle,
  PlusSquare,
  Radio,
  Search,
  ShieldCheck,
  Sun,
  TvMinimalPlay,
  UserCircle2,
  Video,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { cleanPublicHandle } from '../lib/format';
import { useUploadManager } from '../context/UploadContext';
import { AuthModal } from './AuthModal';
import { BrandLogo } from './BrandLogo';
import { NotificationCenter } from './NotificationCenter';
import { SearchBar } from './SearchBar';

interface AppShellProps {
  currentPath: string;
  onNavigate: (to: string) => void;
  onSearchSubmit: (q: string) => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  currentPath,
  onNavigate,
  onSearchSubmit,
  children,
}) => {
  const {
    lang,
    setLang,
    theme,
    setTheme,
    tr,
    user,
    myChannel,
    isAdmin,
    superAdminSession,
    openAuthModal,
    signOutUser,
    resendVerification,
    refreshCurrentUser,
    unreadNotifications,
  } = useApp();
  const { activeJobsCount } = useUploadManager();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [desktopExpanded, setDesktopExpanded] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1200 : false
  );
  const [searchInput, setSearchInput] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  useEffect(() => {
    if (currentPath.startsWith('/search')) {
      const sp = new URLSearchParams(window.location.search);
      const qParam = sp.get('q') || '';
      if (qParam) setSearchInput(qParam);
    }
  }, [currentPath]);

  useEffect(() => {
    setDrawerOpen(false);
    setNotifOpen(false);
    setProfileMenuOpen(false);
  }, [currentPath]);

  const isWatchPage = currentPath.startsWith('/watch/');
  const isShortsPage = currentPath.startsWith('/shorts');
  const isChannelPage = currentPath.startsWith('/channel/');

  const navItems = [
    { path: '/', label: tr('navHome'), shortLabel: tr('navHome'), icon: Home },
    { path: '/shorts', label: tr('navShorts'), shortLabel: tr('navShorts'), icon: Clapperboard },
    { path: '/subscriptions', label: tr('navSubscriptions'), shortLabel: lang === 'bn' ? 'সাবস' : 'Subs', icon: TvMinimalPlay },
    { path: '/live', label: tr('navLive'), shortLabel: tr('navLive'), icon: Radio },
  ];

  const youItems = [
    { path: '/library', label: tr('navLibrary'), icon: Library },
    { path: '/library?tab=history', label: tr('navHistory'), icon: History },
    { path: '/playlists', label: tr('navPlaylists'), icon: ListVideo },
    { path: '/library?tab=saved', label: tr('navSaved'), icon: Bookmark },
  ];

  const creatorItems = [
    { path: '/upload', label: tr('navUpload'), icon: PlusSquare },
    ...(user ? [{ path: '/studio', label: tr('navStudio'), icon: LayoutDashboard, badge: activeJobsCount }] : []),
    ...(user ? [{ path: `/channel/${encodeURIComponent(user.uid)}`, label: tr('navChannel'), icon: Video }] : []),
    ...(isAdmin ? [{ path: '/admin', label: tr('navAdmin'), icon: ShieldCheck }] : []),
  ];

  const secondaryItems = [...youItems, ...creatorItems];

  const miniRailItems = [
    { path: '/', label: tr('navHome'), icon: Home },
    { path: '/shorts', label: tr('navShorts'), icon: Clapperboard },
    { path: '/subscriptions', label: lang === 'bn' ? 'সাবস' : 'Subs', icon: TvMinimalPlay },
    { path: '/library', label: tr('navLibrary'), icon: Library },
    ...(user ? [{ path: '/studio', label: tr('navStudio'), icon: LayoutDashboard, badge: activeJobsCount }] : []),
    ...(isAdmin ? [{ path: '/admin', label: lang === 'bn' ? 'অ্যাডমিন' : 'Admin', icon: ShieldCheck }] : []),
  ];

  const avatarSrc = myChannel?.avatarUrl || user?.photoURL || '';
  const displayName = myChannel?.name || user?.displayName || 'Account';
  const safeOwnHandle = cleanPublicHandle(myChannel?.handle, user?.uid);
  const displayHandle = safeOwnHandle ? `@${safeOwnHandle}` : user?.email || '';
  const isHomeActive = currentPath === '/';
  const isOwnChannelPage = Boolean(user && currentPath.startsWith(`/channel/${encodeURIComponent(user.uid)}`));
  const isProfileActive = isOwnChannelPage || currentPath.startsWith('/library');
  const showsVerificationGate = isOwnChannelPage || currentPath.startsWith('/upload') || currentPath.startsWith('/live');

  const isNavActive = (itemPath: string) => {
    const [base, qs] = itemPath.split('?');
    if (qs) return false;
    if (base === '/') return currentPath === '/';
    return currentPath === base || currentPath.startsWith(`${base}/`);
  };

  const handleDesktopMenuToggle = () => {
    if (isWatchPage) {
      setDrawerOpen((v) => !v);
    } else {
      setDesktopExpanded((v) => !v);
    }
  };

  const handleCreateClick = () => {
    if (user && activeJobsCount > 0) {
      onNavigate('/studio');
      return;
    }
    onNavigate('/upload');
  };

  return (
    <div className="min-h-screen bg-white dark:bg-[#0F0F0F] text-neutral-950 dark:text-neutral-100 flex flex-col">
      <AuthModal />

      {/* =================== MOBILE TOP HEADER (< md) =================== */}
      <header
        className={`sticky top-0 z-40 h-14 px-3.5 bg-white dark:bg-[#0F0F0F] border-b border-neutral-200/60 dark:border-neutral-800/60 items-center justify-between gap-3 md:hidden ${
          isChannelPage || isShortsPage ? 'hidden' : 'flex'
        }`}
      >
        {searchOpen ? (
          <div className="flex items-center gap-1.5 w-full">
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              className="w-10 h-10 -ml-1.5 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center shrink-0 text-neutral-900 dark:text-neutral-100 cursor-pointer transition-colors"
              aria-label={tr('close')}
            >
              <ArrowLeft className="w-5 h-5 stroke-[2]" />
            </button>
            <SearchBar
              variant="mobile"
              autoFocus
              value={searchInput}
              onChange={setSearchInput}
              onSubmitQuery={onSearchSubmit}
              onNavigate={onNavigate}
              onCloseMobile={() => setSearchOpen(false)}
            />
          </div>
        ) : (
          <div className="w-full flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="relative w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center cursor-pointer transition-colors"
                aria-label={tr('menu')}
              >
                <Menu className="w-5 h-5" />
                {activeJobsCount > 0 && (
                  <span
                    className="absolute top-2 right-2 w-2 h-2 rounded-full bg-rose-600 ring-2 ring-white dark:ring-[#0F0F0F]"
                    aria-hidden="true"
                  />
                )}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="flex items-center cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                aria-label="TWING BOX Home"
              >
                <BrandLogo size={26} />
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0 relative">
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    openAuthModal();
                    return;
                  }
                  setNotifOpen((v) => !v);
                }}
                className="relative w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-900 dark:text-neutral-200 cursor-pointer"
                aria-label={tr('notifications')}
              >
                <Bell className="w-5 h-5 stroke-[1.9]" />
                {user && unreadNotifications > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-950 dark:text-white cursor-pointer"
                aria-label={tr('searchBtn')}
              >
                <Search className="w-[22px] h-[22px] stroke-[2]" />
              </button>
            </div>
          </div>
        )}
      </header>

      {/* =================== YOUTUBE DESKTOP TOP HEADER (md+) =================== */}
      <header className="hidden md:flex sticky top-0 z-40 h-14 px-4 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur-md items-center justify-between gap-4">
        {/* Left: Hamburger + BrandLogo */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleDesktopMenuToggle}
            className="relative w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center cursor-pointer transition-colors"
            aria-label={tr('menu')}
          >
            <Menu className="w-5 h-5 stroke-[1.8]" />
            {activeJobsCount > 0 && (
              <span
                className="absolute top-2 right-2 w-2 h-2 rounded-full bg-rose-600 ring-2 ring-white dark:ring-[#0F0F0F]"
                aria-hidden="true"
              />
            )}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
            aria-label="TWING BOX Home"
          >
            <BrandLogo size={26} />
          </button>
        </div>

        {/* Center: Authentic YouTube Search Pill */}
        <div className="flex-1 flex justify-center min-w-0 max-w-[640px] mx-2">
          <SearchBar
            variant="desktop"
            value={searchInput}
            onChange={setSearchInput}
            onSubmitQuery={onSearchSubmit}
            onNavigate={onNavigate}
          />
        </div>

        {/* Right: + Create pill, Notification Bell, Avatar / Sign In */}
        <div className="flex items-center gap-2 shrink-0 relative">
          <button
            type="button"
            onClick={handleCreateClick}
            className="relative inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-[13.5px] font-semibold text-neutral-900 dark:text-white cursor-pointer transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.2]" />
            <span>{lang === 'bn' ? 'তৈরি' : 'Create'}</span>
            {activeJobsCount > 0 && (
              <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {activeJobsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (!user) {
                openAuthModal();
                return;
              }
              setProfileMenuOpen(false);
              setNotifOpen((v) => !v);
            }}
            className="relative w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-900 dark:text-neutral-200 cursor-pointer transition-colors"
            aria-label={tr('notifications')}
            title={tr('notifications')}
          >
            <Bell className="w-[21px] h-[21px] stroke-[1.8]" />
            {user && unreadNotifications > 0 && (
              <span className="absolute top-1.5 right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums ring-2 ring-white dark:ring-[#0F0F0F]">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            )}
          </button>

          {user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(false);
                  setProfileMenuOpen((v) => !v);
                }}
                className="w-9 h-9 rounded-full overflow-hidden ring-1 ring-neutral-200 dark:ring-neutral-700 hover:ring-2 hover:ring-neutral-400 dark:hover:ring-neutral-500 cursor-pointer transition-all flex items-center justify-center bg-rose-600 text-white text-sm font-bold"
                aria-label={displayName}
              >
                {avatarSrc ? (
                  <img
                    src={avatarSrc}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  displayName.charAt(0).toUpperCase()
                )}
              </button>

              {profileMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setProfileMenuOpen(false)} />
                  <div className="absolute right-0 top-12 z-50 w-64 rounded-2xl bg-white dark:bg-[#1f1f1f] border border-neutral-200 dark:border-neutral-800 shadow-2xl py-2 overflow-hidden">
                    <div className="px-4 py-2.5 flex items-center gap-3 border-b border-neutral-200 dark:border-neutral-800">
                      <div className="w-10 h-10 rounded-full overflow-hidden bg-rose-600 text-white font-bold flex items-center justify-center shrink-0">
                        {avatarSrc ? (
                          <img src={avatarSrc} alt={displayName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        ) : (
                          displayName.charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold truncate">{displayName}</p>
                        {displayHandle && (
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">{displayHandle}</p>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            onNavigate(`/channel/${encodeURIComponent(user.uid)}`);
                          }}
                          className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline mt-0.5 cursor-pointer"
                        >
                          {lang === 'bn' ? 'চ্যানেল দেখুন' : 'View your channel'}
                        </button>
                      </div>
                    </div>

                    <div className="py-1 text-sm">
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onNavigate('/studio');
                        }}
                        className="w-full px-4 py-2 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                      >
                        <LayoutDashboard className="w-4 h-4 text-neutral-600 dark:text-neutral-300" />
                        <span className="flex-1">{tr('navStudio')}</span>
                        {activeJobsCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                            {activeJobsCount}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onNavigate('/library');
                        }}
                        className="w-full px-4 py-2 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                      >
                        <Library className="w-4 h-4 text-neutral-600 dark:text-neutral-300" />
                        <span>{tr('navLibrary')}</span>
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            onNavigate('/admin');
                          }}
                          className="w-full px-4 py-2 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4 text-rose-500" />
                          <span>{tr('navAdmin')}</span>
                        </button>
                      )}
                    </div>

                    <div className="border-t border-neutral-200 dark:border-neutral-800 py-1 text-sm">
                      <button
                        type="button"
                        onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}
                        className="w-full px-4 py-2 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                      >
                        <Globe className="w-4 h-4 text-neutral-600 dark:text-neutral-300" />
                        <span className="flex-1">{tr('languageLabel')}</span>
                        <span className="text-xs text-neutral-500">{lang === 'bn' ? 'বাংলা' : 'EN'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                        className="w-full px-4 py-2 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                      >
                        {theme === 'dark' ? (
                          <Sun className="w-4 h-4 text-neutral-600 dark:text-neutral-300" />
                        ) : (
                          <Moon className="w-4 h-4 text-neutral-600 dark:text-neutral-300" />
                        )}
                        <span>{theme === 'dark' ? tr('lightMode') : tr('darkMode')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onNavigate('/privacy');
                        }}
                        className="w-full px-4 py-2 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                      >
                        <ShieldCheck className="w-4 h-4 text-neutral-600 dark:text-neutral-300" />
                        <span>{lang === 'bn' ? 'প্রাইভেসি পলিসি' : 'Privacy Policy'}</span>
                      </button>
                    </div>

                    <div className="border-t border-neutral-200 dark:border-neutral-800 pt-1 text-sm">
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void signOutUser();
                        }}
                        className="w-full px-4 py-2 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left text-rose-600 dark:text-rose-400 cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>{tr('signOut')}</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : superAdminSession ? (
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4 text-rose-500" />
              <span>{tr('navAdmin')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-neutral-300 dark:border-neutral-700 hover:bg-sky-50 dark:hover:bg-sky-950/30 text-sky-600 dark:text-sky-400 text-[13.5px] font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <UserCircle2 className="w-4 h-4" />
              <span>{tr('signIn')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Shared NotificationCenter (single mount for mobile + desktop) */}
      {user && (
        <NotificationCenter
          open={notifOpen}
          onClose={() => setNotifOpen(false)}
          onNavigate={onNavigate}
        />
      )}

      {/* Slide-Over Navigation Drawer (mobile always; desktop on WatchPage) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 w-[260px] max-w-[82vw] h-full bg-white dark:bg-[#0F0F0F] border-r border-neutral-200 dark:border-neutral-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="h-14 px-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onNavigate('/');
                }}
                className="flex items-center cursor-pointer"
              >
                <BrandLogo size={25} />
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="w-9 h-9 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center cursor-pointer"
                aria-label={tr('close')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar px-2.5 py-3 space-y-3">
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item.path);
                  return (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        onNavigate(item.path);
                      }}
                      className={`w-full flex items-center gap-4 px-3 py-2.5 rounded-xl text-sm transition-colors cursor-pointer ${
                        active
                          ? 'bg-neutral-100 dark:bg-neutral-800 font-semibold text-neutral-900 dark:text-white'
                          : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60'
                      }`}
                    >
                      <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-rose-600 dark:text-rose-500' : ''}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="border-t border-neutral-200 dark:border-neutral-800" />

              <nav className="space-y-1">
                {secondaryItems.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item.path);
                  const badge = 'badge' in item ? Number(item.badge || 0) : 0;
                  return (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        onNavigate(item.path);
                      }}
                      className={`w-full flex items-center gap-4 px-3 py-2.5 rounded-xl text-sm transition-colors cursor-pointer ${
                        active
                          ? 'bg-neutral-100 dark:bg-neutral-800 font-semibold text-neutral-900 dark:text-white'
                          : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60'
                      }`}
                    >
                      <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-rose-600 dark:text-rose-500' : ''}`} />
                      <span className="truncate flex-1 text-left">{item.label}</span>
                      {badge > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                          {badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="border-t border-neutral-200 dark:border-neutral-800" />

              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}
                  className="w-full flex items-center gap-4 px-3 py-2.5 rounded-xl text-sm text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 cursor-pointer"
                >
                  <Globe className="w-5 h-5 shrink-0" />
                  <span className="flex-1 text-left">{tr('languageLabel')}</span>
                  <span className="text-xs font-semibold text-neutral-500">
                    {lang === 'bn' ? 'বাংলা → EN' : 'EN → বাং'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                  className="w-full flex items-center gap-4 px-3 py-2.5 rounded-xl text-sm text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 cursor-pointer"
                >
                  {theme === 'dark' ? <Sun className="w-5 h-5 shrink-0" /> : <Moon className="w-5 h-5 shrink-0" />}
                  <span className="flex-1 text-left">
                    {theme === 'dark' ? tr('lightMode') : tr('darkMode')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onNavigate('/privacy');
                  }}
                  className="w-full flex items-center gap-4 px-3 py-2.5 rounded-xl text-sm text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 cursor-pointer"
                >
                  <ShieldCheck className="w-5 h-5 shrink-0" />
                  <span className="flex-1 text-left">
                    {lang === 'bn' ? 'প্রাইভেসি পলিসি' : 'Privacy Policy'}
                  </span>
                </button>
              </div>
            </div>

            {!user && (
              <div className="p-3 border-t border-neutral-200 dark:border-neutral-800 shrink-0">
                {superAdminSession ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onNavigate('/admin');
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 text-sm font-bold cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-rose-500" />
                    <span>{tr('navAdmin')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      openAuthModal();
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer"
                  >
                    <UserCircle2 className="w-4 h-4" />
                    <span>{tr('signIn')}</span>
                  </button>
                )}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Email Verification Reminder Banner */}
      {user && !user.emailVerified && !showsVerificationGate && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/50 px-4 py-2 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <MailWarning className="w-4 h-4 shrink-0" />
            {tr('verifyEmailBanner')}
          </span>
          <button
            type="button"
            onClick={() => void resendVerification()}
            className="font-semibold underline cursor-pointer"
          >
            {tr('resendVerification')}
          </button>
          <button
            type="button"
            onClick={() => void refreshCurrentUser()}
            className="px-2.5 py-1 rounded-full bg-amber-600 text-white font-semibold cursor-pointer"
          >
            {tr('retry')}
          </button>
        </div>
      )}

      {/* =================== BODY: Desktop Sidebar + Main Content =================== */}
      <div className="flex flex-1 min-w-0">
        {/* Authentic YouTube Desktop Left Sidebar (hidden on mobile & watch page) */}
        {!isWatchPage && (
          <aside
            className={`hidden md:flex flex-col sticky top-14 h-[calc(100vh-3.5rem)] shrink-0 overflow-y-auto no-scrollbar bg-white dark:bg-[#0F0F0F] transition-[width] duration-150 ${
              desktopExpanded ? 'w-[228px] px-3 py-2' : 'w-[72px] px-1 py-2'
            }`}
          >
            {desktopExpanded ? (
              <div className="flex flex-col flex-1 space-y-2.5">
                <nav className="space-y-0.5">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const active = isNavActive(item.path);
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => onNavigate(item.path)}
                        className={`w-full flex items-center gap-5 px-3 h-10 rounded-xl text-[14px] transition-colors cursor-pointer ${
                          active
                            ? 'bg-neutral-100 dark:bg-neutral-800/90 font-semibold text-neutral-950 dark:text-white'
                            : 'text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 font-medium'
                        }`}
                      >
                        <Icon
                          className="w-5 h-5 shrink-0"
                          fill={active && item.path === '/' ? 'currentColor' : 'none'}
                          strokeWidth={active ? 2.2 : 1.8}
                        />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </nav>

                <div className="border-t border-neutral-200 dark:border-neutral-800" />

                <div className="space-y-0.5">
                  <p className="px-3 pt-1 pb-1 text-[15px] font-semibold text-neutral-900 dark:text-neutral-100">
                    {lang === 'bn' ? 'আপনি' : 'You'}
                  </p>
                  {youItems.map((item) => {
                    const Icon = item.icon;
                    const active = isNavActive(item.path);
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => onNavigate(item.path)}
                        className={`w-full flex items-center gap-5 px-3 h-10 rounded-xl text-[14px] transition-colors cursor-pointer ${
                          active
                            ? 'bg-neutral-100 dark:bg-neutral-800/90 font-semibold text-neutral-950 dark:text-white'
                            : 'text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 font-medium'
                        }`}
                      >
                        <Icon className="w-5 h-5 shrink-0" strokeWidth={active ? 2.2 : 1.8} />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="border-t border-neutral-200 dark:border-neutral-800" />

                <nav className="space-y-0.5">
                  <p className="px-3 pt-1 pb-1 text-[15px] font-semibold text-neutral-900 dark:text-neutral-100">
                    {lang === 'bn' ? 'ক্রিয়েটর' : 'Creator'}
                  </p>
                  {creatorItems.map((item) => {
                    const Icon = item.icon;
                    const active = isNavActive(item.path);
                    const badge = 'badge' in item ? Number(item.badge || 0) : 0;
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => onNavigate(item.path)}
                        className={`w-full flex items-center gap-5 px-3 h-10 rounded-xl text-[14px] transition-colors cursor-pointer ${
                          active
                            ? 'bg-neutral-100 dark:bg-neutral-800/90 font-semibold text-neutral-950 dark:text-white'
                            : 'text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 font-medium'
                        }`}
                      >
                        <Icon className={`w-5 h-5 shrink-0 ${item.path === '/admin' ? 'text-rose-500' : ''}`} strokeWidth={active ? 2.2 : 1.8} />
                        <span className="truncate flex-1 text-left">{item.label}</span>
                        {badge > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                            {badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>

                {!user && !superAdminSession && (
                  <>
                    <div className="border-t border-neutral-200 dark:border-neutral-800" />
                    <div className="px-3 py-1 space-y-2">
                      <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                        {lang === 'bn'
                          ? 'ভিডিওতে লাইক, কমেন্ট ও সাবস্ক্রাইব করতে সাইন ইন করুন।'
                          : 'Sign in to like videos, comment, and subscribe.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => openAuthModal()}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-neutral-300 dark:border-neutral-700 hover:bg-sky-50 dark:hover:bg-sky-950/30 text-sky-600 dark:text-sky-400 text-xs font-semibold cursor-pointer"
                      >
                        <UserCircle2 className="w-4 h-4" />
                        <span>{tr('signIn')}</span>
                      </button>
                    </div>
                  </>
                )}

                <div className="mt-auto pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}
                    className="w-full flex items-center gap-5 px-3 h-9 rounded-xl text-[13px] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 cursor-pointer"
                  >
                    <Globe className="w-4 h-4 shrink-0" />
                    <span className="flex-1 text-left truncate">{lang === 'bn' ? 'English' : 'বাংলা'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                    className="w-full flex items-center gap-5 px-3 h-9 rounded-xl text-[13px] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 cursor-pointer"
                  >
                    {theme === 'dark' ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
                    <span className="flex-1 text-left truncate">{theme === 'dark' ? tr('lightMode') : tr('darkMode')}</span>
                  </button>
                  <div className="pt-2 px-3 pb-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <a
                        href="/privacy"
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate('/privacy');
                        }}
                        className="text-[12px] font-medium text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors"
                      >
                        {lang === 'bn' ? 'প্রাইভেসি পলিসি' : 'Privacy Policy'}
                      </a>
                      <a
                        href="/terms"
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate('/terms');
                        }}
                        className="text-[12px] font-medium text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors"
                      >
                        {lang === 'bn' ? 'শর্তাবলী' : 'Terms'}
                      </a>
                    </div>
                    <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
                      © {new Date().getFullYear()} TWING BOX
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <nav className="flex flex-col items-center gap-1">
                {miniRailItems.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item.path);
                  const badge = 'badge' in item ? Number(item.badge || 0) : 0;
                  return (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => onNavigate(item.path)}
                      className={`relative w-[64px] py-3.5 px-1 rounded-xl flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? 'bg-neutral-100 dark:bg-neutral-800/80 text-neutral-950 dark:text-white font-semibold'
                          : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60'
                      }`}
                    >
                      <Icon
                        className={`w-[22px] h-[22px] ${item.path === '/admin' ? 'text-rose-500' : ''}`}
                        fill={active && item.path === '/' ? 'currentColor' : 'none'}
                        strokeWidth={active ? 2.2 : 1.7}
                      />
                      <span className="text-[10px] leading-tight text-center truncate max-w-full">
                        {item.label}
                      </span>
                      {badge > 0 && (
                        <span className="absolute top-2 right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                          {badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            )}
          </aside>
        )}

        {/* Main Content */}
        <main
          className={`flex-1 min-w-0 ${
            isShortsPage
              ? 'bg-black'
              : isWatchPage
                ? ''
                : isAdmin
                  ? 'pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:pb-10'
                  : 'pb-[calc(5rem+env(safe-area-inset-bottom,0px))] md:pb-10'
          }`}
        >
          {children}
        </main>
      </div>

      {/* =================== MOBILE 4-ICON BOTTOM BAR (< md ONLY) =================== */}
      {!isWatchPage && (
        <div
          className={`fixed bottom-0 left-0 right-0 z-40 border-t transition-colors md:hidden ${
            isShortsPage
              ? 'bg-[#0F0F0F] border-neutral-800/80 text-white'
              : 'bg-white dark:bg-[#0F0F0F] border-neutral-200/80 dark:border-neutral-800'
          }`}
        >
          <nav className="max-w-3xl mx-auto h-14 pb-safe grid grid-cols-4 items-center">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="flex items-center justify-center h-full cursor-pointer"
              aria-label={tr('navHome')}
            >
              <Home
                className={`w-6 h-6 ${
                  isShortsPage
                    ? 'text-white/85'
                    : isHomeActive
                      ? 'text-neutral-950 dark:text-white'
                      : 'text-neutral-700 dark:text-neutral-400'
                }`}
                fill={!isShortsPage && isHomeActive ? 'currentColor' : 'none'}
                strokeWidth={isHomeActive ? 2.2 : 1.8}
              />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/shorts')}
              className="flex items-center justify-center h-full cursor-pointer"
              aria-label={tr('navShorts')}
            >
              <Clapperboard
                className={`w-6 h-6 ${
                  isShortsPage ? 'text-white' : 'text-neutral-700 dark:text-neutral-400'
                }`}
                strokeWidth={isShortsPage ? 2.4 : 1.8}
              />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/upload')}
              className="flex items-center justify-center h-full cursor-pointer"
              aria-label={tr('navUpload')}
            >
              <PlusCircle
                className={`w-7 h-7 ${
                  isShortsPage
                    ? 'text-white'
                    : currentPath.startsWith('/upload')
                      ? 'text-rose-600'
                      : 'text-neutral-900 dark:text-neutral-200'
                }`}
                strokeWidth={1.7}
              />
            </button>

            <button
              type="button"
              onClick={() => (user ? onNavigate(`/channel/${encodeURIComponent(user.uid)}`) : openAuthModal())}
              className="flex items-center justify-center h-full cursor-pointer"
              aria-label={user ? tr('navChannel') : tr('signIn')}
            >
              {user && avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={myChannel?.name || 'Profile'}
                  referrerPolicy="no-referrer"
                  className={`w-7 h-7 rounded-full object-cover ${
                    isProfileActive
                      ? isShortsPage
                        ? 'ring-2 ring-white'
                        : 'ring-2 ring-neutral-950 dark:ring-white'
                      : isShortsPage
                        ? 'ring-1 ring-white/40'
                        : 'ring-1 ring-neutral-300 dark:ring-neutral-700'
                  }`}
                />
              ) : user ? (
                <div
                  className={`w-7 h-7 rounded-full bg-rose-600 text-white text-xs font-bold flex items-center justify-center ${
                    isProfileActive ? (isShortsPage ? 'ring-2 ring-white' : 'ring-2 ring-neutral-950 dark:ring-white') : ''
                  }`}
                >
                  {(myChannel?.name || user.displayName || 'U').charAt(0).toUpperCase()}
                </div>
              ) : (
                <UserCircle2
                  className={`w-6 h-6 ${isShortsPage ? 'text-white/85' : 'text-neutral-700 dark:text-neutral-400'}`}
                  strokeWidth={1.8}
                />
              )}
            </button>
          </nav>
        </div>
      )}
    </div>
  );
};
