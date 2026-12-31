import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, KeyRound, Lock, Mail, Phone, RefreshCw, Search, ShieldCheck, XCircle } from 'lucide-react';
import {
  adminApi,
  exportToCsv,
  type ServerAuditLog,
  type ServerSecurityPayload,
  type SuperAdminIdentityPayload,
} from '../../lib/adminApi';
import {
  type AdminCommonProps,
  ConfirmDialog,
  EmptyState,
  formatDateTime,
  KpiCard,
  PaginationBar,
  SectionHeader,
  StatusText,
} from './adminUi';

interface Props extends AdminCommonProps {
  mode: 'security' | 'audit';
  auditLogs: ServerAuditLog[];
  onRefreshAudit: () => void;
  onSessionRefreshed?: (session: { token: string; maskedPhone: string; expiresAt: number }) => void;
}

export const AdminSecurityAuditView: React.FC<Props> = ({
  lang,
  adminToken,
  notify,
  mode,
  auditLogs,
  onRefreshAudit,
  onSessionRefreshed,
}) => {
  const [security, setSecurity] = useState<ServerSecurityPayload | null>(null);
  const [loadingSec, setLoadingSec] = useState(false);
  const [revokeJti, setRevokeJti] = useState<string | null>(null);
  const [reverifyOpen, setReverifyOpen] = useState(false);

  // Persisted Super Admin Identity (Mobile + Email) state
  const [identity, setIdentity] = useState<SuperAdminIdentityPayload | null>(null);
  const [identityLoading, setIdentityLoading] = useState(false);
  const [editIdentityOpen, setEditIdentityOpen] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [updatingIdentity, setUpdatingIdentity] = useState(false);

  const [auditSearch, setAuditSearch] = useState('');
  const [auditStatus, setAuditStatus] = useState<'all' | 'success' | 'denied' | 'failed'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = window.setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [otpCooldown]);

  const loadIdentity = useCallback(async () => {
    setIdentityLoading(true);
    try {
      const res = await adminApi<SuperAdminIdentityPayload>('/api/admin/identity', {
        token: adminToken,
      });
      setIdentity(res);
    } catch {
      // Secondary admins cannot read primary Super Admin identity — ignore quietly
      setIdentity(null);
    } finally {
      setIdentityLoading(false);
    }
  }, [adminToken]);

  const loadSecurity = useCallback(async () => {
    setLoadingSec(true);
    try {
      const res = await adminApi<ServerSecurityPayload>('/api/admin/security', {
        token: adminToken,
      });
      setSecurity(res);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load security center', 'error');
    } finally {
      setLoadingSec(false);
    }
  }, [adminToken, notify]);

  useEffect(() => {
    if (mode === 'security') {
      void loadSecurity();
      void loadIdentity();
    }
  }, [mode, loadSecurity, loadIdentity]);

  const handleSendIdentityOtp = async () => {
    const cleanPhone = newPhone.trim();
    const cleanEmail = newEmail.trim();
    if (!cleanPhone && !cleanEmail) {
      notify(
        lang === 'bn'
          ? 'নতুন মোবাইল নাম্বার অথবা নতুন ইমেইল লিখুন।'
          : 'Enter a new mobile number or new email first.',
        'error'
      );
      return;
    }
    setSendingOtp(true);
    try {
      const res = await adminApi<{ ok: boolean; sentToMaskedPhone: string; expiresInSec: number }>(
        '/api/admin/identity/send-otp',
        {
          method: 'POST',
          token: adminToken,
          body: {
            newPhone: cleanPhone || undefined,
            newEmail: cleanEmail || undefined,
          },
        }
      );
      setOtpSentTo(res.sentToMaskedPhone);
      setOtpCooldown(60);
      notify(
        lang === 'bn'
          ? `বর্তমান নাম্বারে (${res.sentToMaskedPhone}) OTP পাঠানো হয়েছে!`
          : `OTP sent to current number (${res.sentToMaskedPhone})!`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not send OTP', 'error');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleConfirmIdentityUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = otpCode.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      notify(lang === 'bn' ? 'সঠিক ৬ সংখ্যার OTP কোড লিখুন।' : 'Enter a valid 6-digit OTP code.', 'error');
      return;
    }
    setUpdatingIdentity(true);
    try {
      const res = await adminApi<SuperAdminIdentityPayload>('/api/admin/identity/update', {
        method: 'POST',
        token: adminToken,
        body: {
          otp: cleanOtp,
          newPhone: newPhone.trim() || undefined,
          newEmail: newEmail.trim() || undefined,
        },
      });
      setIdentity(res);
      if (res.refreshedSession && onSessionRefreshed) {
        onSessionRefreshed(res.refreshedSession);
      }
      setEditIdentityOpen(false);
      setNewPhone('');
      setNewEmail('');
      setOtpCode('');
      setOtpSentTo(null);
      setOtpCooldown(0);
      notify(
        lang === 'bn'
          ? 'সুপার অ্যাডমিনের মোবাইল/ইমেইল ডাটাবেজে আপডেট হয়েছে!'
          : 'Super Admin mobile/email updated in database!',
        'success'
      );
      onRefreshAudit();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setUpdatingIdentity(false);
    }
  };

  const handleRevoke = async () => {
    if (!revokeJti) return;
    try {
      await adminApi(`/api/admin/security/sessions/${encodeURIComponent(revokeJti)}/revoke`, {
        method: 'POST',
        token: adminToken,
      });
      notify('Session terminated', 'success');
      setRevokeJti(null);
      await loadSecurity();
      onRefreshAudit();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Revoke failed', 'error');
    }
  };

  const handleStepUp = async () => {
    try {
      await adminApi('/api/admin/reverify', {
        method: 'POST',
        body: { confirmText: 'CONFIRM' },
        token: adminToken,
      });
      notify('Step-up security check verified & logged', 'success');
      setReverifyOpen(false);
      onRefreshAudit();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Verification failed', 'error');
    }
  };

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (auditStatus !== 'all' && l.status !== auditStatus) return false;
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.actorLabel.toLowerCase().includes(q) ||
        l.targetId.toLowerCase().includes(q) ||
        l.targetType.toLowerCase().includes(q) ||
        l.ip.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch, auditStatus]);

  const pagedLogs = useMemo(
    () => filteredLogs.slice((page - 1) * pageSize, page * pageSize),
    [filteredLogs, page]
  );

  if (mode === 'audit') {
    return (
      <div className="space-y-4">
        <SectionHeader
          title={lang === 'bn' ? 'অডিট লগ (অপরিবর্তনীয়)' : 'Immutable Audit Logs'}
          description="Append-only security record of every administrative action. Logs cannot be edited or deleted."
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRefreshAudit}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
              <button
                type="button"
                onClick={() =>
                  exportToCsv(
                    'twingbox-audit-logs.csv',
                    ['Timestamp', 'Actor', 'Role', 'Action', 'Target', 'Previous', 'New', 'IP', 'Status'],
                    filteredLogs.map((l) => [
                      l.timestamp,
                      l.actorLabel,
                      l.actorRole,
                      l.action,
                      `${l.targetType}:${l.targetId}`,
                      l.previousValue,
                      l.newValue,
                      l.ip,
                      l.status,
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          }
        />

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => {
                setAuditSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by actor, action, target ID, or IP…"
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
            />
          </div>
          <select
            value={auditStatus}
            onChange={(e) => {
              setAuditStatus(e.target.value as typeof auditStatus);
              setPage(1);
            }}
            className="px-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
          >
            <option value="all">All statuses</option>
            <option value="success">Success</option>
            <option value="denied">Denied</option>
            <option value="failed">Failed</option>
          </select>
        </div>

        {pagedLogs.length === 0 ? (
          <EmptyState title="No audit logs found" />
        ) : (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Action & Target</th>
                  <th className="px-4 py-3 font-medium">Change</th>
                  <th className="px-4 py-3 font-medium">IP</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {pagedLogs.map((l) => (
                  <tr key={l.logId}>
                    <td className="px-4 py-2.5 font-mono text-neutral-500 whitespace-nowrap">
                      {formatDateTime(l.timestamp)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-neutral-900 dark:text-neutral-100">{l.actorLabel}</div>
                      <div className="font-mono text-neutral-500">{l.actorRole}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-semibold text-neutral-900 dark:text-neutral-100">{l.action}</div>
                      <div className="font-mono text-neutral-500 truncate max-w-[180px]">
                        {l.targetType}:{l.targetId}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-neutral-600 dark:text-neutral-400 max-w-xs truncate">
                      {l.previousValue ? `${l.previousValue} → ` : ''}
                      {l.newValue || '—'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-neutral-500">{l.ip || '—'}</td>
                    <td className="px-4 py-2.5">
                      <StatusText
                        label={l.status}
                        tone={l.status === 'success' ? 'success' : l.status === 'denied' ? 'warning' : 'danger'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar page={page} pageSize={pageSize} total={filteredLogs.length} onPageChange={setPage} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'bn' ? 'সিকিউরিটি সেন্টার' : 'Security Center'}
        description="Active admin sessions, failed login tracking, suspicious activity alerts, and step-up verification."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setReverifyOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Step-up Verify
            </button>
            <button
              type="button"
              onClick={() => void loadSecurity()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSec ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Active Sessions" value={String(security?.activeSessions?.length || 0)} tone="positive" />
        <KpiCard label="Security Alerts" value={String(security?.alertsCount || 0)} tone={(security?.alertsCount || 0) > 0 ? 'warning' : 'default'} />
        <KpiCard label="Mandatory 2FA" value={security?.mandatory2fa ? 'Enforced' : 'Optional'} tone="positive" icon={<Lock className="w-4 h-4" />} />
        <KpiCard label="Primary Super Admin" value={security?.primarySuperAdminProtected ? 'Protected' : 'Check'} tone="positive" icon={<ShieldCheck className="w-4 h-4" />} />
      </div>

      {/* Persisted Super Admin Mobile & Email Identity (OTP-Protected Update) */}
      {identity && (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-rose-500" />
                {lang === 'bn' ? 'সুপার অ্যাডমিন মোবাইল ও ইমেইল (ডাটাবেজ)' : 'Super Admin Mobile & Email (Database)'}
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5">
                {lang === 'bn'
                  ? 'বর্তমান মোবাইলে OTP ভেরিফাই করেই যেকোনো সময় মোবাইল নাম্বার বা ইমেইল পরিবর্তন করা যাবে।'
                  : 'Stored persistently on the server. Updating requires a 6-digit SMS OTP sent to your current mobile number.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditIdentityOpen((v) => !v);
                setOtpSentTo(null);
                setOtpCode('');
              }}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {editIdentityOpen
                ? lang === 'bn'
                  ? 'বাতিল করুন'
                  : 'Cancel'
                : lang === 'bn'
                  ? 'মোবাইল / ইমেইল পরিবর্তন করুন (OTP)'
                  : 'Change Phone / Email (OTP)'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 px-3.5 py-2.5 flex items-center gap-3">
              <Phone className="w-4 h-4 text-neutral-500 shrink-0" />
              <div className="min-w-0">
                <div className="text-neutral-500">{lang === 'bn' ? 'বর্তমান মোবাইল নাম্বার' : 'Current Mobile Number'}</div>
                <div className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 text-sm">
                  {identityLoading ? '…' : identity.phoneLocal}
                </div>
              </div>
            </div>
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 px-3.5 py-2.5 flex items-center gap-3">
              <Mail className="w-4 h-4 text-neutral-500 shrink-0" />
              <div className="min-w-0">
                <div className="text-neutral-500">{lang === 'bn' ? 'বর্তমান ইমেইল' : 'Current Email'}</div>
                <div className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 text-sm truncate">
                  {identityLoading ? '…' : identity.email}
                </div>
              </div>
            </div>
          </div>

          <div className="text-[11px] text-neutral-500 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              {lang === 'bn' ? 'সর্বশেষ আপডেট:' : 'Last updated:'} {formatDateTime(identity.updatedAt)}
            </span>
            {identity.bulksmsConfigured === false && (
              <span className="text-amber-600 dark:text-amber-400">
                {lang === 'bn'
                  ? 'OTP পাঠানোর জন্য সার্ভারে BulkSMSBD সেটআপ থাকা জরুরি।'
                  : 'BulkSMSBD must be configured on the server to send OTP SMS.'}
              </span>
            )}
          </div>

          {editIdentityOpen && (
            <form
              onSubmit={handleConfirmIdentityUpdate}
              className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    {lang === 'bn' ? 'নতুন মোবাইল নাম্বার (ঐচ্ছিক)' : 'New Mobile Number (optional)'}
                  </label>
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0f0f0f] font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    {lang === 'bn' ? 'নতুন ইমেইল ঠিকানা (ঐচ্ছিক)' : 'New Email Address (optional)'}
                  </label>
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="admin@example.com"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0f0f0f] font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={sendingOtp || otpCooldown > 0 || (!newPhone.trim() && !newEmail.trim())}
                  onClick={() => void handleSendIdentityOtp()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 disabled:opacity-50 cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                  {sendingOtp
                    ? lang === 'bn'
                      ? 'OTP পাঠানো হচ্ছে…'
                      : 'Sending OTP…'
                    : otpCooldown > 0
                      ? lang === 'bn'
                        ? `আবার পাঠান (${otpCooldown}s)`
                        : `Resend in ${otpCooldown}s`
                      : lang === 'bn'
                        ? `বর্তমান মোবাইলে OTP পাঠান (${identity.phoneMasked})`
                        : `Send OTP to ${identity.phoneMasked}`}
                </button>
                {otpSentTo && (
                  <span className="text-xs text-emerald-600 dark:text-emerald-400">
                    {lang === 'bn'
                      ? `${otpSentTo} নাম্বারে OTP পাঠানো হয়েছে (৫ মিনিট মেয়াদ)`
                      : `OTP sent to ${otpSentTo} (expires in 5 min)`}
                  </span>
                )}
              </div>

              {otpSentTo && (
                <div className="flex flex-col sm:flex-row sm:items-end gap-3 pt-1">
                  <div className="space-y-1 flex-1 max-w-xs">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {lang === 'bn' ? '৬ সংখ্যার OTP কোড' : '6-Digit OTP Code'}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0f0f0f] font-mono tracking-widest"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={updatingIdentity || otpCode.length !== 6}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {updatingIdentity
                      ? lang === 'bn'
                        ? 'আপডেট হচ্ছে…'
                        : 'Updating…'
                      : lang === 'bn'
                        ? 'যাচাই করে আপডেট করুন'
                        : 'Verify & Update'}
                  </button>
                </div>
              )}

              <p className="text-[11px] text-neutral-500">
                {lang === 'bn'
                  ? 'নোট: ইমেইল পরিবর্তন করলে ডাটাবেজ সিকিউরিটি রুলসেও নতুন ইমেইল/UID যুক্ত করতে হবে যেন ফায়ারস্টোর অ্যাডমিন অ্যাক্সেস বজায় থাকে।'
                  : 'Note: If you change your email, also sync the new email/UID to Firestore admin access so direct database rules remain matched.'}
              </p>
            </form>
          )}
        </div>
      )}

      {/* Active Sessions */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Active Super Admin Sessions</h3>
        {!security || security.activeSessions.length === 0 ? (
          <EmptyState title="No active OTP admin sessions" />
        ) : (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Session</th>
                  <th className="px-4 py-3 font-medium">IP Address</th>
                  <th className="px-4 py-3 font-medium">Started</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {security.activeSessions.map((s) => (
                  <tr key={s.jti}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-neutral-900 dark:text-neutral-100">{s.label}</div>
                      <div className="font-mono text-neutral-500 truncate max-w-xs">{s.userAgent}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono">{s.ip}</td>
                    <td className="px-4 py-2.5 font-mono text-neutral-500">{formatDateTime(s.createdAt)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setRevokeJti(s.jti)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Terminate
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Security Events */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Security Events & IP Activity</h3>
        {!security || security.events.length === 0 ? (
          <EmptyState title="No security events recorded" />
        ) : (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] divide-y divide-neutral-200 dark:divide-neutral-800 max-h-96 overflow-y-auto">
            {security.events.slice(0, 50).map((ev) => (
              <div key={ev.eventId} className="px-4 py-2.5 flex items-start justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <StatusText
                      label={ev.severity}
                      tone={ev.severity === 'critical' ? 'danger' : ev.severity === 'warning' ? 'warning' : 'info'}
                    />
                    <span className="font-mono font-semibold">{ev.type}</span>
                    <span className="text-neutral-500">{ev.label}</span>
                  </div>
                  <div className="text-neutral-500 font-mono mt-0.5 truncate">
                    {ev.details} · IP: {ev.ip}
                  </div>
                </div>
                <span className="font-mono text-neutral-400 whitespace-nowrap shrink-0">
                  {formatDateTime(ev.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(revokeJti)}
        danger
        title="Terminate Admin Session"
        description="Immediately revoke this active Super Admin session token?"
        confirmLabel="Terminate"
        onCancel={() => setRevokeJti(null)}
        onConfirm={() => void handleRevoke()}
      />

      <ConfirmDialog
        open={reverifyOpen}
        title="Step-up Security Verification"
        description="Confirm your identity before performing sensitive platform operations."
        requireText="CONFIRM"
        confirmLabel="Verify"
        onCancel={() => setReverifyOpen(false)}
        onConfirm={() => void handleStepUp()}
      />
    </div>
  );
};
