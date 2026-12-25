import React, { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { ReportItem } from '../types/media';

interface ReportModalProps {
  targetType: ReportItem['targetType'];
  targetId: string;
  targetTitle: string;
  onClose: () => void;
}

const REASONS = [
  'Spam or misleading',
  'Harassment or bullying',
  'Copyright violation',
  'Harmful or dangerous content',
  'Inappropriate or explicit content',
  'Other',
];

export const ReportModal: React.FC<ReportModalProps> = ({ targetType, targetId, targetTitle, onClose }) => {
  const { submitReport, tr, lang } = useApp();
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await submitReport(targetType, targetId, targetTitle, reason, details);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#161616] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Flag className="w-4 h-4 text-rose-600" />
            {tr('report')}
          </div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-2">
            {REASONS.map((r) => (
              <label key={r} className="flex items-center gap-2.5 text-sm cursor-pointer">
                <input
                  type="radio"
                  name="reason"
                  value={r}
                  checked={reason === r}
                  onChange={() => setReason(r)}
                  className="accent-rose-600"
                />
                <span>{r}</span>
              </label>
            ))}
          </div>

          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder={lang === 'bn' ? 'অতিরিক্ত তথ্য (ঐচ্ছিক)...' : 'Additional details (optional)...'}
            className="w-full p-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 resize-none"
          />

          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-xl text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800">
              {tr('cancel')}
            </button>
            <button type="submit" disabled={busy} className="h-10 px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold disabled:opacity-60">
              {tr('report')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
