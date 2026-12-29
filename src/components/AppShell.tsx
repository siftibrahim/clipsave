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
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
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
    resendVerification,
    refreshCurrentUser,
    unreadNotifications,
  } = useApp();
  const { activeJobsCount } = useUploadManager();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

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
  }, [currentPath]);

  const isWatchPage = currentPath.startsWith('/watch/');
  const isShortsPage = currentPath.startsWith('/shorts');
  const isChannelPage = currentPath.startsWith('/channel/');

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
    ...(user ? [{ path: '/studio', label: tr('navStudio'), icon: LayoutDashboard, badge: activeJobsCount }] : []),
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

      {/* Unified Mobile-Rule Sticky Top Bar (identical across mobile, tablet & desktop) */}
      <header
        className={`sticky top-0 z-40 h-14 px-3.5 bg-white dark:bg-[#0F0F0F] border-b border-neutral-200/60 dark:border-neutral-800/60 items-center justify-between gap-3 ${
          isChannelPage || isShortsPage ? 'hidden' : 'flex'
        }`}
      >
        {searchOpen ? (
          <div className="flex items-center gap-1.5 w-full max-w-4xl mx-auto">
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
          <div className="w-full max-w-4xl mx-auto flex items-center justify-between gap-2">
            {/* Left: Slide-over Menu + BrandLogo */}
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

            {/* Right: Clean Mobile-Rule Bell + Search Icon */}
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
              {user && (
                <NotificationCenter
                  open={notifOpen}
                  onClose={() => setNotifOpen(false)}
                  onNavigate={onNavigate}
                />
              )}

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

      {/* Unified Slide-Over Navigation Drawer (same across all devices) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 w-[280px] max-w-[82vw] h-full bg-white dark:bg-[#0F0F0F] border-r border-neutral-200 dark:border-neutral-800 shadow-2xl flex flex-col overflow-hidden">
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

            <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3">
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = item.path === '/' ? currentPath === '/' : currentPath.startsWith(item.path);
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
                  const active = currentPath === item.path.split('?')[0] && item.path.indexOf('?') === -1;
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

      {/* Main Content (unified bottom padding for bottom nav across all devices) */}
      <main
        className={`flex-1 min-w-0 ${
          isWatchPage || isShortsPage
            ? ''
            : isAdmin
              ? 'pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))]'
              : 'pb-[calc(5rem+env(safe-area-inset-bottom,0px))]'
        }`}
      >
        {children}
      </main>

      {/* Unified 4-Icon Bottom Bar (visible on ALL devices — mobile, tablet & desktop) */}
      {!isWatchPage && (
        <div
          className={`fixed bottom-0 left-0 right-0 z-40 border-t transition-colors ${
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
