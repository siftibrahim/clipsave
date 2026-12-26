import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Check, ShieldOff, Trash2, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import type { ReportItem } from '../../types/media';
import {
  type AdminCommonProps,
  ConfirmDialog,
  EmptyState,
  formatDateTime,
  logClientAudit,
  PaginationBar,
  SectionHeader,
  StatusText,
} from './adminUi';

interface Props extends AdminCommonProps {
  reports: ReportItem[];
  onRefresh: () => void;
}

function classifyReport(r: ReportItem): 'copyright' | 'spam' | 'abuse' | 'general' {
  if (r.category && r.category !== 'general') return r.category;
  const hay = `${r.reason} ${r.details || ''}`.toLowerCase();
  if (hay.includes('copyright') || hay.includes('dmca') || hay.includes('stolen')) return 'copyright';
  if (hay.includes('spam') || hay.includes('scam') || hay.includes('mislead')) return 'spam';
  if (hay.includes('abuse') || hay.includes('harass') || hay.includes('hate') || hay.includes('viol')) return 'abuse';
  return 'general';
}

export const AdminReportsCopyrightView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  reports,
  onRefresh,
  onAuditLogged,
}) => {
  const [tab, setTab] = useState<'all' | 'copyright' | 'spam' | 'abuse'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved' | 'dismissed'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [actionTarget, setActionTarget] = useState<{
    report: ReportItem;
    kind: 'resolved' | 'dismissed' | 'remove_content' | 'suspend_reporter';
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const canApprove = can('reports', 'approve') && isFirebaseAdmin;

  const filtered = useMemo(() => {
    return reports.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (tab === 'all') return true;
      return classifyReport(r) === tab;
    });
  }, [reports, tab, statusFilter]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  );

  const runAction = async (note: string) => {
    if (!actionTarget || !canApprove) return;
    const { report, kind } = actionTarget;
    setBusy(true);
    try {
      if (kind === 'remove_content') {
        if (report.targetType === 'video') {
          await updateDoc(doc(db, 'videos', report.targetId), {
            softDeleted: true,
            visibility: 'private',
            moderationNote: (note || `Removed due to report: ${report.reason}`).slice(0, 300),
            updatedAt: serverTimestamp(),
          });
        } else if (report.targetType === 'channel') {
          await updateDoc(doc(db, 'channels', report.targetId), {
            suspended: true,
            restrictionsNote: (note || report.reason).slice(0, 200),
            updatedAt: serverTimestamp(),
          });
        }
        await updateDoc(doc(db, 'reports', report.reportId), {
          status: 'resolved',
          resolutionNote: (note || 'Violating content removed').slice(0, 300),
        });
      } else if (kind === 'suspend_reporter') {
        await updateDoc(doc(db, 'users', report.reporterUid), {
          suspended: true,
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'reports', report.reportId), {
          status: 'dismissed',
          resolutionNote: (note || 'Abusive report — user suspended').slice(0, 300),
        });
      } else {
        await updateDoc(doc(db, 'reports', report.reportId), {
          status: kind,
          resolutionNote: note.slice(0, 300),
        });
      }

      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: `report.${kind}`,
        targetType: 'report',
        targetId: report.reportId,
        previousValue: report.status,
        newValue: `${kind}${note ? ` (${note})` : ''}`,
      });
      notify('Report updated', 'success');
      setActionTarget(null);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={lang === 'bn' ? 'রিপোর্ট ও কপিরাইট ব্যবস্থাপনা' : 'Reports & Copyright'}
        description="Review copyright claims, spam, and abuse reports. Resolve, dismiss, or directly remove violating content."
        actions={
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as typeof statusFilter);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
          >
            <option value="all">All statuses</option>
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
            <option value="dismissed">Dismissed</option>
          </select>
        }
      />

      <div className="flex flex-wrap gap-1 border-b border-neutral-200 dark:border-neutral-800">
        {(['all', 'copyright', 'spam', 'abuse'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setPage(1);
            }}
            className={`px-3 py-2 text-xs font-medium capitalize border-b-2 transition-colors ${
              tab === t
                ? 'border-neutral-900 dark:border-neutral-100 text-neutral-900 dark:text-neutral-100'
                : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {paged.length === 0 ? (
        <EmptyState title="No reports in this queue" />
      ) : (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Target</th>
                <th className="px-4 py-3 font-medium">Category & Reason</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Submitted</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {paged.map((r) => {
                const cat = classifyReport(r);
                return (
                  <tr key={r.reportId} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                    <td className="px-4 py-3">
                      <div className="font-medium truncate max-w-xs">
                        {r.targetTitle || r.targetId}
                      </div>
                      <div className="text-xs font-mono text-neutral-500">
                        {r.targetType} · {r.targetId.slice(0, 14)}
                      </div>
                    </td>
                    <td className="px-4 py-3 max-w-sm">
                      <div className="text-xs font-medium capitalize text-neutral-900 dark:text-neutral-100">
                        {cat} · {r.reason}
                      </div>
                      {r.details && (
                        <div className="text-xs text-neutral-500 truncate mt-0.5">{r.details}</div>
                      )}
                      {r.resolutionNote && (
                        <div className="text-xs text-emerald-700 dark:text-emerald-400 mt-0.5">
                          Note: {r.resolutionNote}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={r.status}
                        tone={r.status === 'open' ? 'warning' : r.status === 'resolved' ? 'success' : 'neutral'}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-neutral-500">
                      {formatDateTime(r.createdAtMs)}
                    </td>
                    <td className="px-4 py-3">
                      {canApprove && (
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setActionTarget({ report: r, kind: 'resolved' })}
                            title="Resolve report"
                            className="p-1.5 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-950/40 text-emerald-600"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setActionTarget({ report: r, kind: 'dismissed' })}
                            title="Dismiss report"
                            className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                          >
                            <X className="w-4 h-4" />
                          </button>
                          {(r.targetType === 'video' || r.targetType === 'channel') && (
                            <button
                              type="button"
                              onClick={() => setActionTarget({ report: r, kind: 'remove_content' })}
                              title="Remove violating content"
                              className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setActionTarget({ report: r, kind: 'suspend_reporter' })}
                            title="Suspend abusive reporter"
                            className="p-1.5 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/40 text-amber-600"
                          >
                            <ShieldOff className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <PaginationBar page={page} pageSize={pageSize} total={filtered.length} onPageChange={setPage} />

      <ConfirmDialog
        open={Boolean(actionTarget)}
        busy={busy}
        danger={actionTarget?.kind === 'remove_content' || actionTarget?.kind === 'suspend_reporter'}
        title={
          actionTarget?.kind === 'remove_content'
            ? 'Remove Violating Content'
            : actionTarget?.kind === 'suspend_reporter'
            ? 'Suspend Reporter'
            : actionTarget?.kind === 'resolved'
            ? 'Mark Report Resolved'
            : 'Dismiss Report'
        }
        description={
          actionTarget
            ? `Action on ${actionTarget.report.targetType} "${actionTarget.report.targetTitle || actionTarget.report.targetId}".`
            : ''
        }
        noteLabel="Moderation note"
        notePlaceholder="Add decision details for the audit log…"
        onCancel={() => setActionTarget(null)}
        onConfirm={runAction}
      />
    </div>
  );
};
