import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { adminApi, type ServerPlatformState } from '../../lib/adminApi';
import {
  type AdminCommonProps,
  SectionHeader,
  ToggleSwitch,
} from './adminUi';

interface Props extends AdminCommonProps {
  platformState: ServerPlatformState | null;
  onPlatformSaved: (state: ServerPlatformState) => void;
  onSyncAppSettings: (patch: Record<string, unknown>) => void;
}

const CONTROL_ITEMS: { key: keyof ServerPlatformState['controls']; label: string; desc: string; danger?: boolean }[] = [
  { key: 'registrationEnabled', label: 'User Registration', desc: 'Allow new accounts to sign up.' },
  { key: 'uploadEnabled', label: 'Video Uploads', desc: 'Enforced on backend /api/storage/upload.' },
  { key: 'shortsEnabled', label: 'Shorts Feature', desc: 'Enable Shorts creation and playback.' },
  { key: 'liveEnabled', label: 'Live Streaming', desc: 'Allow creators to start live streams.' },
  { key: 'commentsEnabled', label: 'Comments System', desc: 'Allow viewers to post comments.' },
  { key: 'communityEnabled', label: 'Community Posts', desc: 'Allow channel posts and polls.' },
  { key: 'adsEnabled', label: 'Advertising System', desc: 'Global advertisement delivery switch.' },
  { key: 'monetizationEnabled', label: 'Creator Monetization', desc: 'Allow monetization applications and payouts.' },
  { key: 'newChannelsEnabled', label: 'New Channels', desc: 'Allow creating new creator channels.' },
  { key: 'publicSharingEnabled', label: 'Public Sharing', desc: 'Allow public share links and embeds.' },
  { key: 'youtubeEmbedsEnabled', label: 'YouTube Embed API & Videos', desc: 'Master switch to enable or disable all YouTube embedded videos (both live API search/feed and saved embeds) globally.' },
  { key: 'maintenanceMode', label: 'Maintenance Mode', desc: 'Shows maintenance screen to non-admin visitors.', danger: true },
  { key: 'temporaryShutdown', label: 'Temporary Shutdown', desc: 'Blocks uploads and displays temporary offline notice.', danger: true },
  { key: 'emergencyLockdown', label: 'Emergency Lockdown', desc: 'Immediate platform lockdown except admins.', danger: true },
];

export const AdminSettingsControlsView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  can,
  notify,
  platformState,
  onPlatformSaved,
  onSyncAppSettings,
  onAuditLogged,
}) => {
  const w = platformState?.website;
  const c = platformState?.controls;

  const [siteName, setSiteName] = useState(w?.siteName || 'TWING BOX');
  const [logoUrl, setLogoUrl] = useState(w?.logoUrl || '');
  const [faviconUrl, setFaviconUrl] = useState(w?.faviconUrl || '');
  const [description, setDescription] = useState(w?.description || '');
  const [seoTitle, setSeoTitle] = useState(w?.seoTitle || 'TWING BOX – Video Streaming Platform');
  const [seoDescription, setSeoDescription] = useState(w?.seoDescription || '');
  const [homepageLayout, setHomepageLayout] = useState<'grid' | 'compact' | 'featured'>(
    w?.homepageLayout || 'grid'
  );
  const [defaultTheme, setDefaultTheme] = useState<'light' | 'dark'>(w?.defaultTheme || 'light');
  const [defaultLanguage, setDefaultLanguage] = useState<'bn' | 'en'>(w?.defaultLanguage || 'en');
  const [privacyUrl, setPrivacyUrl] = useState(w?.privacyUrl || '');
  const [termsUrl, setTermsUrl] = useState(w?.termsUrl || '');
  const [guidelinesUrl, setGuidelinesUrl] = useState(w?.guidelinesUrl || '');

  const [controls, setControls] = useState<ServerPlatformState['controls']>(
    c || {
      registrationEnabled: true,
      uploadEnabled: true,
      shortsEnabled: true,
      liveEnabled: true,
      commentsEnabled: true,
      communityEnabled: true,
      adsEnabled: true,
      monetizationEnabled: true,
      newChannelsEnabled: true,
      publicSharingEnabled: true,
      youtubeEmbedsEnabled: false,
      maintenanceMode: false,
      temporaryShutdown: false,
      emergencyLockdown: false,
    }
  );
  const [saving, setSaving] = useState(false);

  // Sync form fields whenever server platformState loads or updates
  useEffect(() => {
    if (!platformState) return;
    const nw = platformState.website;
    const nc = platformState.controls;
    if (nw) {
      setSiteName(nw.siteName || 'TWING BOX');
      setLogoUrl(nw.logoUrl || '');
      setFaviconUrl(nw.faviconUrl || '');
      setDescription(nw.description || '');
      setSeoTitle(nw.seoTitle || 'TWING BOX – Video Streaming Platform');
      setSeoDescription(nw.seoDescription || '');
      if (nw.homepageLayout) setHomepageLayout(nw.homepageLayout);
      if (nw.defaultTheme) setDefaultTheme(nw.defaultTheme);
      if (nw.defaultLanguage) setDefaultLanguage(nw.defaultLanguage);
      setPrivacyUrl(nw.privacyUrl || '');
      setTermsUrl(nw.termsUrl || '');
      setGuidelinesUrl(nw.guidelinesUrl || '');
    }
    if (nc) {
      setControls(nc);
    }
  }, [platformState]);

  const canManage = can('settings', 'edit') || can('settings', 'manage');

  const saveAll = async () => {
    if (!canManage) return;
    setSaving(true);
    try {
      const websitePayload = {
        siteName: siteName.trim().slice(0, 80) || 'TWING BOX',
        logoUrl: logoUrl.trim().slice(0, 500),
        faviconUrl: faviconUrl.trim().slice(0, 500),
        description: description.trim().slice(0, 300),
        seoTitle: seoTitle.trim().slice(0, 120),
        seoDescription: seoDescription.trim().slice(0, 240),
        homepageLayout,
        defaultTheme,
        defaultLanguage,
        privacyUrl: privacyUrl.trim().slice(0, 300),
        termsUrl: termsUrl.trim().slice(0, 300),
        guidelinesUrl: guidelinesUrl.trim().slice(0, 300),
      };

      const res = await adminApi<{ ok: boolean; state: ServerPlatformState }>(
        '/api/admin/platform-state',
        { method: 'PATCH', body: { website: websitePayload, controls }, token: adminToken }
      );
      if (res.state) onPlatformSaved(res.state);

      if (isFirebaseAdmin) {
        await setDoc(
          doc(db, 'settings', 'site'),
          {
            siteName: websitePayload.siteName,
            seoTitle: websitePayload.seoTitle,
            seoDescription: websitePayload.seoDescription,
            logoUrl: websitePayload.logoUrl,
            faviconUrl: websitePayload.faviconUrl,
            homepageLayout: websitePayload.homepageLayout,
            defaultTheme: websitePayload.defaultTheme,
            defaultLanguage: websitePayload.defaultLanguage,
            platformCommissionPct: platformState?.monetization?.platformCommissionPct ?? 15,
            ...controls,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => {});
      }

      onSyncAppSettings({ ...websitePayload, ...controls });
      notify('Website settings & global controls saved', 'success');
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'bn' ? 'ওয়েবসাইট সেটিংস ও গ্লোবাল কন্ট্রোল' : 'Settings & Global Controls'}
        description="Configure site branding, SEO, policy links, and master platform feature & emergency lockdown switches."
        actions={
          canManage && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveAll()}
              className="px-4 py-1.5 text-xs font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save All Changes'}
            </button>
          )
        }
      />

      {/* Global Platform Switches */}
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5">
        <h3 className="text-sm font-semibold mb-2">Global Platform Controls & Lockdown</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 divide-y divide-neutral-200 dark:divide-neutral-800">
          {CONTROL_ITEMS.map((item) => (
            <ToggleSwitch
              key={item.key}
              label={item.label}
              description={item.desc}
              danger={item.danger}
              disabled={!canManage}
              checked={Boolean(controls[item.key])}
              onChange={(next) => setControls((prev) => ({ ...prev, [item.key]: next }))}
            />
          ))}
        </div>
      </div>

      {/* Website Branding & SEO */}
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-4">
        <h3 className="text-sm font-semibold">Global Website Settings</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Site Name</label>
            <input type="text" value={siteName} onChange={(e) => setSiteName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">SEO Title</label>
            <input type="text" value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Logo URL</label>
            <input type="url" value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Favicon URL</label>
            <input type="url" value={faviconUrl} onChange={(e) => setFaviconUrl(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs text-neutral-500 mb-1">Site Description</label>
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs text-neutral-500 mb-1">SEO Meta Description</label>
            <textarea rows={2} value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Homepage Layout</label>
            <select value={homepageLayout} onChange={(e) => setHomepageLayout(e.target.value as typeof homepageLayout)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]">
              <option value="grid">Standard Grid</option>
              <option value="compact">Compact Grid</option>
              <option value="featured">Featured Hero + Grid</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Default Theme</label>
              <select value={defaultTheme} onChange={(e) => setDefaultTheme(e.target.value as 'light' | 'dark')} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]">
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Default Language</label>
              <select value={defaultLanguage} onChange={(e) => setDefaultLanguage(e.target.value as 'bn' | 'en')} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]">
                <option value="bn">Bangla</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Privacy Policy URL</label>
            <input type="url" value={privacyUrl} onChange={(e) => setPrivacyUrl(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Terms of Service URL</label>
            <input type="url" value={termsUrl} onChange={(e) => setTermsUrl(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs text-neutral-500 mb-1">Community Guidelines URL</label>
            <input type="url" value={guidelinesUrl} onChange={(e) => setGuidelinesUrl(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
        </div>
      </div>
    </div>
  );
};
