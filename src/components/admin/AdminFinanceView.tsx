import React, { useMemo, useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Check, Download, Plus, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import { exportToCsv } from '../../lib/adminApi';
import type { PayoutRequest, TransactionRecord } from '../../types/media';
import {
  type AdminCommonProps,
  AdminModal,
  EmptyState,
  formatDateTime,
  formatMoney,
  KpiCard,
  logClientAudit,
  SectionHeader,
  StatusText,
} from './adminUi';

interface Props extends AdminCommonProps {
  payouts: PayoutRequest[];
  transactions: TransactionRecord[];
  commissionPct: number;
  onRefresh: () => void;
}

export const AdminFinanceView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  payouts,
  transactions,
  commissionPct,
  onRefresh,
  onAuditLogged,
}) => {
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [txType, setTxType] = useState<TransactionRecord['type']>('ad_revenue');
  const [txAmount, setTxAmount] = useState('');
  const [txNote, setTxNote] = useState('');
  const [busy, setBusy] = useState(false);

  const canApprove = can('payments', 'approve') && isFirebaseAdmin;

  const summary = useMemo(() => {
    const adIncome = transactions
      .filter((t) => t.type === 'ad_revenue')
      .reduce((s, t) => s + t.amountUsd, 0);
    const commission = transactions
      .filter((t) => t.type === 'commission')
      .reduce((s, t) => s + t.amountUsd, 0);
    const creatorEarnings = transactions
      .filter((t) => t.type === 'creator_earning')
      .reduce((s, t) => s + t.amountUsd, 0);
    const expenses = transactions
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + t.amountUsd, 0);
    const paidOut = payouts
      .filter((p) => p.status === 'approved')
      .reduce((s, p) => s + p.amountUsd, 0);
    const pendingSum = payouts
      .filter((p) => p.status === 'pending')
      .reduce((s, p) => s + p.amountUsd, 0);
    const rejectedCount = payouts.filter((p) => p.status === 'rejected').length;
    return { adIncome, commission, creatorEarnings, expenses, paidOut, pendingSum, rejectedCount };
  }, [transactions, payouts]);

  const handlePayoutDecision = async (p: PayoutRequest, status: 'approved' | 'rejected') => {
    if (!canApprove) return;
    setBusy(true);
    try {
      await updateDoc(doc(db, 'payoutRequests', p.requestId), {
        status,
        updatedAt: serverTimestamp(),
      });
      if (status === 'approved') {
        await addDoc(collection(db, 'transactions'), {
          ownerUid: p.ownerUid,
          type: 'payout',
          amountUsd: p.amountUsd,
          note: `Approved payout (${p.method}) for ${p.channelName}`,
          actorUid,
          createdAt: serverTimestamp(),
        });
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: `payout.${status}`,
        targetType: 'payoutRequest',
        targetId: p.requestId,
        previousValue: p.status,
        newValue: `${status} ($${p.amountUsd})`,
      });
      notify(`Payout ${status}`, 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordTx = async () => {
    if (!canApprove) return;
    const amt = Number(txAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      notify('Enter a valid positive amount', 'error');
      return;
    }
    setBusy(true);
    try {
      const ref = await addDoc(collection(db, 'transactions'), {
        type: txType,
        amountUsd: amt,
        note: txNote.trim().slice(0, 200),
        actorUid,
        createdAt: serverTimestamp(),
      });
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'finance.record_tx',
        targetType: 'transaction',
        targetId: ref.id,
        newValue: `${txType}: $${amt} ${txNote.trim()}`,
      });
      setLedgerOpen(false);
      setTxAmount('');
      setTxNote('');
      notify('Immutable ledger entry recorded', 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'bn' ? 'আর্থিক ব্যবস্থাপনা ও পেআউট' : 'Financial Management'}
        description="Immutable transaction ledger, creator payout approvals, commission tracking, and CSV exports."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'clipsave-ledger.csv',
                  ['TxID', 'Type', 'AmountUSD', 'Note', 'Actor', 'Date'],
                  transactions.map((t) => [
                    t.txId,
                    t.type,
                    t.amountUsd,
                    t.note || '',
                    t.actorUid,
                    new Date(t.createdAtMs).toISOString(),
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            {canApprove && (
              <button
                type="button"
                onClick={() => setLedgerOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
              >
                <Plus className="w-3.5 h-3.5" />
                Record Entry
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Ad Income" value={formatMoney(summary.adIncome)} tone="positive" />
        <KpiCard label="Platform Commission" value={formatMoney(summary.commission)} meta={`Default rate ${commissionPct}%`} />
        <KpiCard label="Creator Earnings" value={formatMoney(summary.creatorEarnings)} />
        <KpiCard label="Platform Expenses" value={formatMoney(summary.expenses)} tone={summary.expenses > 0 ? 'warning' : 'default'} />
        <KpiCard label="Pending Withdrawals" value={formatMoney(summary.pendingSum)} tone={summary.pendingSum > 0 ? 'warning' : 'default'} />
        <KpiCard label="Approved Payouts" value={formatMoney(summary.paidOut)} tone="positive" />
        <KpiCard label="Rejected Requests" value={String(summary.rejectedCount)} />
        <KpiCard label="Ledger Entries" value={String(transactions.length)} meta="Append-only immutable" />
      </div>

      {/* Payout requests */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Creator Withdrawal Requests</h3>
        {payouts.length === 0 ? (
          <EmptyState title="No payout requests" />
        ) : (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Channel</th>
                  <th className="px-4 py-3 font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Method</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {payouts.map((p) => (
                  <tr key={p.requestId}>
                    <td className="px-4 py-3 font-medium">{p.channelName}</td>
                    <td className="px-4 py-3 font-mono tabular-nums font-semibold">
                      {formatMoney(p.amountUsd)}
                    </td>
                    <td className="px-4 py-3 text-xs text-neutral-600 dark:text-neutral-400">
                      {p.method}
                      {p.accountNote ? ` · ${p.accountNote}` : ''}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={p.status}
                        tone={p.status === 'approved' ? 'success' : p.status === 'rejected' ? 'danger' : 'warning'}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-neutral-500">
                      {formatDateTime(p.createdAtMs)}
                    </td>
                    <td className="px-4 py-3">
                      {canApprove && p.status === 'pending' && (
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePayoutDecision(p, 'approved')}
                            title="Approve & log transaction"
                            className="p-1.5 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-950/40 text-emerald-600"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePayoutDecision(p, 'rejected')}
                            title="Reject"
                            className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Immutable Transaction Ledger */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Immutable Transaction Ledger</h3>
        {transactions.length === 0 ? (
          <EmptyState title="No ledger transactions yet" />
        ) : (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Note</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {transactions.slice(0, 50).map((t) => (
                  <tr key={t.txId}>
                    <td className="px-4 py-3 text-xs font-mono uppercase">{t.type.replace('_', ' ')}</td>
                    <td className="px-4 py-3 font-mono tabular-nums font-semibold">
                      {formatMoney(t.amountUsd)}
                    </td>
                    <td className="px-4 py-3 text-xs text-neutral-600 dark:text-neutral-400">
                      {t.note || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-neutral-500">
                      {formatDateTime(t.createdAtMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdminModal open={ledgerOpen} title="Record Immutable Transaction" maxWidthClass="max-w-md" onClose={() => setLedgerOpen(false)}>
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Type</label>
            <select
              value={txType}
              onChange={(e) => setTxType(e.target.value as TransactionRecord['type'])}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
            >
              <option value="ad_revenue">Ad Revenue</option>
              <option value="commission">Platform Commission</option>
              <option value="creator_earning">Creator Earning</option>
              <option value="expense">Platform Expense</option>
              <option value="adjustment">Adjustment</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Amount (USD)</label>
            <input
              type="number"
              step="0.01"
              value={txAmount}
              onChange={(e) => setTxAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Reference Note</label>
            <input
              type="text"
              value={txNote}
              onChange={(e) => setTxNote(e.target.value)}
              placeholder="e.g. Monthly AdSense settlement"
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <p className="text-xs text-neutral-500">
            Ledger transactions are immutable and cannot be edited or deleted once recorded.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setLedgerOpen(false)} className="px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700">Cancel</button>
            <button type="button" disabled={busy} onClick={() => void handleRecordTx()} className="px-3.5 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50">Record Entry</button>
          </div>
        </div>
      </AdminModal>
    </div>
  );
};
