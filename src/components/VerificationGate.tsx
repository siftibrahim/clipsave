import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, Mail, ShieldAlert, Smartphone } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const VerificationGate: React.FC = () => {
  const {
    user,
    phoneVerified,
    maskedPhone,
    resendVerification,
    refreshCurrentUser,
    sendOtp,
    verifyOtp,
    tr,
    lang,
  } = useApp();

  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [sentMask, setSentMask] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  if (!user) return null;
  const emailOk = Boolean(user.emailVerified);
  if (emailOk && phoneVerified) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    setBusy(true);
    try {
      const res = await sendOtp(phone, 'verify');
      setSentMask(res.maskedPhone);
      setOtpSent(true);
      setOtp('');
      setMsg(
        lang === 'bn'
          ? `${res.maskedPhone} নাম্বারে ওটিপি পাঠানো হয়েছে।`
          : `OTP sent to ${res.maskedPhone}.`
      );
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to send OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    setBusy(true);
    try {
      await verifyOtp(phone, otp, 'verify');
      setOtp('');
      setOtpSent(false);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Invalid OTP code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-amber-300/70 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/25 p-5 space-y-4">
      <div className="flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h2 className="font-bold text-sm text-amber-950 dark:text-amber-100">
            {tr('creatorVerifyTitle')}
          </h2>
          <p className="text-xs text-amber-800 dark:text-amber-200/80 leading-relaxed">
            {tr('creatorVerifyDesc')}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Email Verification Box */}
        <div className="rounded-xl bg-white dark:bg-[#161616] border border-neutral-200 dark:border-neutral-800 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <Mail className="w-4 h-4 text-rose-600" />
              {tr('emailVerifiedBadge')}
            </span>
            {emailOk ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            ) : (
              <span className="text-[11px] font-bold text-amber-600">
                {lang === 'bn' ? 'বাকি' : 'Pending'}
              </span>
            )}
          </div>
          <p className="text-xs text-neutral-500 truncate">{user.email}</p>
          {!emailOk && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => void resendVerification()}
                className="h-8 px-3 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold cursor-pointer"
              >
                {tr('resendVerification')}
              </button>
              <button
                type="button"
                onClick={() => void refreshCurrentUser()}
                className="h-8 px-3 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer"
              >
                {tr('retry')}
              </button>
            </div>
          )}
        </div>

        {/* Mobile OTP Verification Box */}
        <div className="rounded-xl bg-white dark:bg-[#161616] border border-neutral-200 dark:border-neutral-800 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <Smartphone className="w-4 h-4 text-rose-600" />
              {tr('phoneVerifiedBadge')}
            </span>
            {phoneVerified ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            ) : (
              <span className="text-[11px] font-bold text-amber-600">
                {lang === 'bn' ? 'বাকি' : 'Pending'}
              </span>
            )}
          </div>

          {phoneVerified ? (
            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-mono">
              {maskedPhone || tr('verified')}
            </p>
          ) : !otpSent ? (
            <form onSubmit={handleSend} className="flex gap-2">
              <input
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                placeholder="01XXXXXXXXX"
                className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-neutral-100 dark:bg-neutral-900 text-xs font-mono outline-none focus:ring-2 focus:ring-rose-500"
              />
              <button
                type="submit"
                disabled={busy}
                className="h-9 px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold shrink-0 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {tr('sendOtp')}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerify} className="space-y-2">
              <div className="flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <KeyRound className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                    placeholder="123456"
                    className="w-full h-9 pl-8 pr-2 rounded-lg bg-neutral-100 dark:bg-neutral-900 text-xs font-mono tracking-widest outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || otp.length !== 6}
                  className="h-9 px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold shrink-0 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {tr('verifyOtp')}
                </button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-neutral-500">
                <span>{sentMask}</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setErr('');
                      setMsg('');
                      setBusy(true);
                      try {
                        const res = await sendOtp(phone, 'verify');
                        setSentMask(res.maskedPhone);
                        setMsg(
                          lang === 'bn'
                            ? `${res.maskedPhone} নাম্বারে নতুন ওটিপি পাঠানো হয়েছে।`
                            : `New OTP sent to ${res.maskedPhone}.`
                        );
                      } catch (error) {
                        setErr(error instanceof Error ? error.message : 'Could not resend OTP.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="text-rose-600 font-semibold hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {tr('resendOtp')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOtpSent(false)}
                    className="hover:underline cursor-pointer"
                  >
                    {tr('changePhone')}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>

      {err && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{err}</p>}
      {msg && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{msg}</p>}
    </div>
  );
};
