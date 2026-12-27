import React, { useState } from 'react';
import {
  Bell,
  BellRing,
  Bookmark,
  CheckCheck,
  Clapperboard,
  Globe,
  History,
  Home,
  LayoutDashboard,
  Library,
  ListVideo,
  MailWarning,
  Menu,
  Moon,
  PlusCircle,
  PlusSquare,
  Radio,
  Search,
  ShieldCheck,
  Sun,
  TvMinimalPlay,
  UserCircle2,
  Video,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatRelativeTime } from '../lib/format';
import { AuthModal } from './AuthModal';
import { BrandLogo } from './BrandLogo';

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
    resendVerification,
    refreshCurrentUser,
    notifications,
    unreadNotifications,
    markAllNotificationsRead,
    browserNotifPermission,
    browserNotifEnabled,
    requestBrowserNotifications,
  } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const isWatchPage = currentPath.startsWith('/watch/');
  const isShortsPage = currentPath.startsWith('/shorts');
  const isChannelPage = currentPath.startsWith('/channel/');

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) return;
    setMobileSearchOpen(false);
    onSearchSubmit(q);
  };

  const navItems = [
    { path: '/', label: tr('navHome'), icon: Home },
    { path: '/shorts', label: tr('navShorts'), icon: Clapperboard },
    { path: '/live', label: tr('navLive'), icon: Radio },
    { path: '/subscriptions', label: tr('navSubscriptions'), icon: TvMinimalPlay },
    { path: '/playlists', label: tr('navPlaylists'), icon: ListVideo },
  ];

  const secondaryItems = [
    { path: '/upload', label: tr('navUpload'), icon: PlusSquare },
    { path: '/library', label: tr('navLibrary'), icon: Library },
    { path: '/library?tab=history', label: tr('navHistory'), icon: History },
    { path: '/library?tab=saved', label: tr('navSaved'), icon: Bookmark },
    ...(user ? [{ path: '/studio', label: tr('navStudio'), icon: LayoutDashboard }] : []),
    ...(user ? [{ path: `/channel/${encodeURIComponent(user.uid)}`, label: tr('navChannel'), icon: Video }] : []),
    ...(isAdmin ? [{ path: '/admin', label: tr('navAdmin'), icon: ShieldCheck }] : []),
  ];

  const avatarSrc = myChannel?.avatarUrl || user?.photoURL || '';
  const isHomeActive = currentPath === '/';
  const isOwnChannelPage = Boolean(user && currentPath.startsWith(`/channel/${encodeURIComponent(user.uid)}`));
  const isProfileActive = isOwnChannelPage || currentPath.startsWith('/library');
  const showsVerificationGate = isOwnChannelPage || currentPath.startsWith('/upload') || currentPath.startsWith('/live');

  return (
    <div className="min-h-screen bg-white dark:bg-[#0F0F0F] text-neutral-950 dark:text-neutral-100 flex flex-col">
      <AuthModal />

      {/* Clean Sticky Top Bar */}
      <header
        className={`sticky top-0 z-40 h-14 px-3.5 sm:px-4 bg-white dark:bg-[#0F0F0F] md:border-b md:border-neutral-200/70 md:dark:border-neutral-800/70 items-center justify-between gap-3 ${
          isChannelPage || isShortsPage ? 'hidden md:flex' : 'flex'
        }`}
      >
        {mobileSearchOpen ? (
          <form onSubmit={handleSearch} className="flex items-center gap-2 w-full sm:hidden">
            <button
              type="button"
              onClick={() => setMobileSearchOpen(false)}
              className="w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center shrink-0 text-base font-semibold cursor-pointer"
              aria-label={tr('close')}
            >
              ←
            </button>
            <input
              type="text"
              autoFocus
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={tr('searchPlaceholder')}
              className="flex-1 h-10 px-4 rounded-full bg-neutral-100 dark:bg-neutral-800 text-sm outline-none focus:ring-2 focus:ring-rose-500"
            />
            <button
              type="submit"
              className="w-10 h-10 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label={tr('searchBtn')}
            >
              <Search className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <>
            {/* Left: Menu (desktop) + BrandLogo */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                className="hidden md:flex w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 items-center justify-center cursor-pointer transition-colors"
                aria-label={tr('menu')}
              >
                <Menu className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="flex items-center cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                aria-label="ClipSave Home"
              >
                <BrandLogo size={26} />
              </button>
            </div>

            {/* Center: Desktop Search Bar */}
            <form
              onSubmit={handleSearch}
              className="hidden sm:flex items-center flex-1 max-w-[580px] mx-2"
            >
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={tr('searchPlaceholder')}
                className="flex-1 h-10 pl-4 pr-3 rounded-l-full bg-neutral-50 dark:bg-[#121212] border border-neutral-300 dark:border-neutral-700 focus:border-rose-500 dark:focus:border-rose-500 text-sm outline-none transition-colors"
              />
              <button
                type="submit"
                className="h-10 px-5 rounded-r-full bg-neutral-100 dark:bg-neutral-800 border border-l-0 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center cursor-pointer transition-colors"
                aria-label={tr('searchBtn')}
              >
                <Search className="w-4 h-4 text-neutral-700 dark:text-neutral-200" />
              </button>
            </form>

            {/* Right: Ultra-clean mobile Search + Notifications; full controls on desktop */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {user && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setNotifOpen((v) => !v)}
                    className="relative w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-900 dark:text-neutral-200 cursor-pointer"
                    aria-label={tr('notifications')}
                  >
                    <Bell className="w-5 h-5 stroke-[1.9]" />
                    {unreadNotifications > 0 && (
                      <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                        {unreadNotifications > 9 ? '9+' : unreadNotifications}
                      </span>
                    )}
                  </button>

                  {notifOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setNotifOpen(false)} />
                      <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-24px)] z-50 rounded-2xl bg-white dark:bg-[#181818] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden">
                        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-neutral-200 dark:border-neutral-800">
                          <span className="font-semibold text-sm">{tr('notifications')}</span>
                          <div className="flex items-center gap-2">
                            {browserNotifPermission !== 'unsupported' && (
                              <button
                                type="button"
                                onClick={() => void requestBrowserNotifications()}
                                title={
                                  browserNotifPermission === 'granted' && browserNotifEnabled
                                    ? lang === 'bn' ? 'ব্রাউজার নোটিফিকেশন চালু আছে' : 'Push alerts on'
                                    : lang === 'bn' ? 'ব্রাউজার নোটিফিকেশন চালু করুন' : 'Enable push alerts'
                                }
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10.5px] font-semibold cursor-pointer transition-colors ${
                                  browserNotifPermission === 'granted' && browserNotifEnabled
                                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                                }`}
                              >
                                <BellRing className="w-3 h-3" />
                                <span>
                                  {browserNotifPermission === 'granted' && browserNotifEnabled
                                    ? lang === 'bn' ? 'চালু' : 'On'
                                    : lang === 'bn' ? 'পুশ' : 'Push'}
                                </span>
                              </button>
                            )}
                            {unreadNotifications > 0 && (
                              <button
                                type="button"
                                onClick={() => void markAllNotificationsRead()}
                                className="inline-flex items-center gap-1 text-xs text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                              >
                                <CheckCheck className="w-3.5 h-3.5" />
                                {tr('markAllRead')}
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="max-h-80 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/70">
                          {notifications.length === 0 ? (
                            <p className="p-5 text-center text-xs text-neutral-500">{tr('noNotifications')}</p>
                          ) : (
                            notifications.map((n) => (
                              <button
                                key={n.notifId}
                                type="button"
                                onClick={() => {
                                  setNotifOpen(false);
                                  onNavigate(n.link);
                                }}
                                className={`w-full text-left px-4 py-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 transition cursor-pointer ${
                                  !n.read ? 'bg-rose-50/50 dark:bg-rose-950/15' : ''
                                }`}
                              >
                                <p className="text-xs font-medium leading-snug">{n.title}</p>
                                <p className="text-[11px] text-neutral-400 mt-1">{formatRelativeTime(n.createdAtMs, lang)}</p>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Mobile Search Icon (crisp & prominent like reference) */}
              <button
                type="button"
                onClick={() => setMobileSearchOpen(true)}
                className="sm:hidden w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-950 dark:text-white cursor-pointer"
                aria-label={tr('searchBtn')}
              >
                <Search className="w-6 h-6 stroke-[2]" />
              </button>

              {/* Desktop-only Header Controls */}
              <button
                type="button"
                onClick={() => onNavigate('/upload')}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <PlusSquare className="w-4 h-4 text-rose-600 dark:text-rose-500" />
                <span>{tr('upload')}</span>
              </button>

              <button
                type="button"
                onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}
                className="hidden sm:inline-flex items-center gap-1 h-9 px-2.5 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs font-semibold text-neutral-700 dark:text-neutral-300 cursor-pointer transition-colors"
                title={tr('languageLabel')}
              >
                <Globe className="w-4 h-4" />
                <span>{lang === 'bn' ? 'EN' : 'বাং'}</span>
              </button>

              <button
                type="button"
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                className="hidden sm:flex w-9 h-9 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 items-center justify-center text-neutral-700 dark:text-neutral-300 cursor-pointer transition-colors"
                aria-label={theme === 'dark' ? tr('lightMode') : tr('darkMode')}
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              {user ? (
                <button
                  type="button"
                  onClick={() => onNavigate(`/channel/${encodeURIComponent(user.uid)}`)}
                  className="hidden sm:block w-8 h-8 rounded-full overflow-hidden ring-2 ring-transparent hover:ring-rose-500/40 transition-all shrink-0 cursor-pointer"
                  aria-label={tr('navChannel')}
                >
                  {avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt={myChannel?.name || user.displayName || 'Profile'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-rose-600 text-white text-xs font-bold flex items-center justify-center">
                      {(myChannel?.name || user.displayName || 'U').charAt(0).toUpperCase()}
                    </div>
                  )}
                </button>
              ) : superAdminSession ? (
                <button
                  type="button"
                  onClick={() => onNavigate('/admin')}
                  className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-rose-500" />
                  <span>{tr('navAdmin')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openAuthModal}
                  className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-neutral-300 dark:border-neutral-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <UserCircle2 className="w-4 h-4" />
                  <span>{tr('signIn')}</span>
                </button>
              )}
            </div>
          </>
        )}
      </header>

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

      {/* Main Layout */}
      <div className="flex flex-1 min-h-0">
        {!isWatchPage && (
          <aside
            className={`hidden md:flex flex-col shrink-0 border-r border-neutral-200/70 dark:border-neutral-800/70 bg-white dark:bg-[#0F0F0F] sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto no-scrollbar transition-all duration-150 ${
              sidebarOpen ? 'w-56 px-2.5 py-3' : 'w-[72px] px-1.5 py-3'
            }`}
          >
            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = item.path === '/' ? currentPath === '/' : currentPath.startsWith(item.path);
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => onNavigate(item.path)}
                    className={`w-full flex items-center rounded-xl transition-colors cursor-pointer ${
                      sidebarOpen ? 'gap-4 px-3 py-2.5 text-sm' : 'flex-col gap-1 py-3 px-1 text-[10px]'
                    } ${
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

            {sidebarOpen && (
              <>
                <div className="my-3 border-t border-neutral-200 dark:border-neutral-800" />
                <nav className="space-y-1">
                  {secondaryItems.map((item) => {
                    const Icon = item.icon;
                    const active = currentPath === item.path.split('?')[0] && item.path.indexOf('?') === -1;
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => onNavigate(item.path)}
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
              </>
            )}
          </aside>
        )}

        <main
          className={`flex-1 min-w-0 ${
            isWatchPage || isShortsPage
              ? ''
              : isAdmin
                ? 'pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:pb-8'
                : 'pb-[calc(5rem+env(safe-area-inset-bottom,0px))] md:pb-8'
          }`}
        >
          {children}
        </main>
      </div>

      {/* Ultra-Clean 4-Icon Mobile Bottom Bar (dark translucent/solid style on Shorts) */}
      {!isWatchPage && (
        <div className="md:hidden fixed bottom-0 left-0 right-0 z-40">
          <nav
            className={`h-14 pb-safe border-t grid grid-cols-4 items-center transition-colors ${
              isShortsPage
                ? 'bg-[#0F0F0F] border-neutral-800/80 text-white'
                : 'bg-white dark:bg-[#0F0F0F] border-neutral-200/80 dark:border-neutral-800'
            }`}
          >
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
