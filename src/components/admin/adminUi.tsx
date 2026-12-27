import React, { useEffect, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { AlertTriangle, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import { adminApi } from '../../lib/adminApi';
import type { RbacAction, RbacResource } from '../../lib/rbac';

export type AdminSectionKey =
  | 'dashboard'
  | 'users'
  | 'channels'
  | 'videos'
  | 'shorts'
  | 'live'
  | 'comments'
  | 'staff'
  | 'monetization'
  | 'ads'
  | 'finance'
  | 'storage'
  | 'backups'
  | 'settings'
  | 'notifications'
  | 'support'
  | 'reports'
  | 'security'
  | 'audit';

export interface AdminCommonProps {
  lang: 'bn' | 'en';
  adminToken?: string;
  isFirebaseAdmin: boolean;
  isPrimarySuperAdmin: boolean;
  actorUid: string;
  actorLabel: string;
  actorRole: string;
  can: (resource: RbacResource, action: RbacAction) => boolean;
  notify: (text: string, tone?: 'info' | 'success' | 'error') => void;
  onNavigate?: (to: string) => void;
  onAuditLogged?: () => void;
}

export function formatMoney(n: number): string {
  const v = Number.isFinite(n) ? n : 0;
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatInt(n: number): string {
  return Math.round(Number.isFinite(n) ? n : 0).toLocaleString('en-US');
}

export function formatDateTime(msOrIso?: number | string | null): string {
  if (!msOrIso) return '—';
  const d = typeof msOrIso === 'number' ? new Date(msOrIso) : new Date(msOrIso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(msOrIso?: number | string | null): string {
  if (!msOrIso) return '—';
  const d = typeof msOrIso === 'number' ? new Date(msOrIso) : new Date(msOrIso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatUptime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

export async function logClientAudit(params: {
  adminToken?: string;
  isFirebaseAdmin: boolean;
  actorUid: string;
  actorRole: string;
  actorLabel: string;
  action: string;
  targetType: string;
  targetId: string;
  previousValue?: string;
  newValue?: string;
  status?: 'success' | 'denied' | 'failed';
}): Promise<void> {
  const payload = {
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    previousValue: (params.previousValue || '').slice(0, 500),
    newValue: (params.newValue || '').slice(0, 500),
    status: params.status || 'success',
  };

  await adminApi('/api/admin/audit-logs', {
    method: 'POST',
    body: payload,
    token: params.adminToken,
  }).catch(() => {});

  if (params.isFirebaseAdmin) {
    await addDoc(collection(db, 'auditLogs'), {
      actorId: params.actorUid || 'admin',
      actorRole: params.actorRole || 'admin',
      actorLabel: params.actorLabel || 'Admin',
      action: payload.action,
      targetType: payload.targetType,
      targetId: payload.targetId,
      previousValue: payload.previousValue,
      newValue: payload.newValue,
      status: payload.status,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  }
}

export const SectionHeader: React.FC<{
  title: string;
  description?: string;
  actions?: React.ReactNode;
}> = ({ title, description, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-neutral-800">
    <div>
      <h2 className="text-lg font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
        {title}
      </h2>
      {description && (
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">{description}</p>
      )}
    </div>
    {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
  </div>
);

export const KpiCard: React.FC<{
  label: string;
  value: string;
  meta?: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'positive' | 'warning' | 'danger';
  onClick?: () => void;
}> = ({ label, value, meta, icon, tone = 'default', onClick }) => {
  const toneText =
    tone === 'positive'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
      ? 'text-amber-700 dark:text-amber-400'
      : tone === 'danger'
      ? 'text-rose-700 dark:text-rose-400'
      : 'text-neutral-900 dark:text-neutral-100';

  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left w-full rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 transition-colors ${
        onClick ? 'hover:border-neutral-400 dark:hover:border-neutral-600 cursor-pointer' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
        <span className="truncate font-medium">{label}</span>
        {icon && <span className="shrink-0 opacity-75">{icon}</span>}
      </div>
      <div className={`mt-2 text-xl font-semibold tabular-nums font-mono ${toneText}`}>
        {value}
      </div>
      {meta && (
        <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400 truncate">
          {meta}
        </div>
      )}
    </Comp>
  );
};

export const StatusText: React.FC<{
  label: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}> = ({ label, tone = 'neutral' }) => {
  const cls =
    tone === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
      ? 'text-amber-700 dark:text-amber-400'
      : tone === 'danger'
      ? 'text-rose-700 dark:text-rose-400'
      : tone === 'info'
      ? 'text-sky-700 dark:text-sky-400'
      : 'text-neutral-600 dark:text-neutral-400';
  return <span className={`text-xs font-medium whitespace-nowrap ${cls}`}>{label}</span>;
};

export const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
  description?: string;
  danger?: boolean;
}> = ({ checked, onChange, disabled, label, description, danger }) => (
  <label
    className={`flex items-center justify-between gap-4 py-2.5 ${
      disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
    }`}
  >
    {(label || description) && (
      <div className="min-w-0">
        {label && (
          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{label}</div>
        )}
        {description && (
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">{description}</div>
        )}
      </div>
    )}
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={(e) => {
        e.preventDefault();
        if (!disabled) onChange(!checked);
      }}
      className={`relative shrink-0 inline-flex h-5 w-9 items-center rounded-full border transition-colors ${
        checked
          ? danger
            ? 'bg-rose-600 border-rose-600'
            : 'bg-neutral-900 border-neutral-900 dark:bg-neutral-100 dark:border-neutral-100'
          : 'bg-neutral-200 border-neutral-300 dark:bg-neutral-800 dark:border-neutral-700'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform ${
          checked
            ? danger
              ? 'translate-x-4 bg-white'
              : 'translate-x-4 bg-white dark:bg-neutral-900'
            : 'translate-x-0.5 bg-white dark:bg-neutral-400'
        }`}
      />
    </button>
  </label>
);

export const EmptyState: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="py-12 px-4 text-center rounded-xl border border-dashed border-neutral-300 dark:border-neutral-800">
    <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">{title}</p>
    {description && (
      <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 max-w-sm mx-auto">
        {description}
      </p>
    )}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const PaginationBar: React.FC<{
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (next: number) => void;
}> = ({ page, pageSize, total, onPageChange }) => {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <div className="flex items-center justify-between gap-3 pt-3 text-xs text-neutral-500 dark:text-neutral-400">
      <span className="tabular-nums font-mono">
        {start}–{end} of {total}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Prev
        </button>
        <span className="px-2 tabular-nums font-mono">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Next
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  requireText?: string;
  noteLabel?: string;
  notePlaceholder?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (note: string) => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  requireText,
  noteLabel,
  notePlaceholder,
  busy = false,
  onCancel,
  onConfirm,
}) => {
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (open) {
      setTyped('');
      setNote('');
    }
  }, [open]);

  if (!open) return null;
  const okTyped = !requireText || typed.trim() === requireText;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            {danger && (
              <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            )}
            <div>
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {title}
              </h3>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {noteLabel && (
          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
              {noteLabel}
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={notePlaceholder}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent focus:outline-none focus:ring-2 focus:ring-neutral-400"
            />
          </div>
        )}

        {requireText && (
          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
              Type <span className="font-mono font-semibold text-neutral-900 dark:text-neutral-100">{requireText}</span> to continue
            </label>
            <input
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoFocus
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-3.5 py-2 text-sm font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={!okTyped || busy}
            onClick={() => onConfirm(note.trim())}
            className={`px-3.5 py-2 text-sm font-medium rounded-lg text-white disabled:opacity-40 disabled:cursor-not-allowed ${
              danger
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200'
            }`}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const AdminModal: React.FC<{
  open: boolean;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ open, title, subtitle, maxWidthClass = 'max-w-2xl', onClose, children }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
      <div
        className={`w-full ${maxWidthClass} rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] max-h-[90vh] flex flex-col`}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};
