import React, { useState } from 'react';
import { X, Mail, Lock, User, Loader2, ArrowLeft, Smartphone, KeyRound } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const AuthModal: React.FC = () => {
  const {
    authModalOpen,
    closeAuthModal,
    signInGoogle,
    signInWithEmail,
    registerWithEmail,
    resetPassword,
    sendOtp,
    verifyOtp,
    tr,
    lang,
  } = useApp();
  const [mode, setMode] = useState<'login' | 'register' | 'phone' | 'forgot'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Phone OTP state (unified login interface — Super Admin signs in here with 01306908115 + OTP)
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpStep, setOtpStep] = useState<'phone' | 'code'>('phone');
  const [otpMasked, setOtpMasked] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  if (!authModalOpen) return null;

  const resetMessages = () => {
    setError('');
    setInfo('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!email.trim()) {
      setError(lang === 'bn' ? 'ইমেইল লিখুন' : 'Please enter your email.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
      } else if (mode === 'register') {
        if (password.length < 6) {
          throw new Error(
            lang === 'bn' ? 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে' : 'Password must be at least 6 characters.'
          );
        }
        await registerWithEmail(name, email, password);
      } else {
        await resetPassword(email);
        setInfo(
          lang === 'bn' ? 'রিসেট লিংক ইমেইলে পাঠানো হয়েছে।' : 'Check your inbox for a password reset link.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setError(
          lang === 'bn'
            ? 'Email/Password সাইন-ইন Firebase Console-এ চালু করা হয়নি। এখন Google দিয়ে সাইন ইন করুন।'
            : 'Email/Password sign-in is not yet enabled in Firebase Console. You can sign in with Google now.'
        );
      } else if (msg.includes('invalid-credential') || msg.includes('wrong-password')) {
        setError(lang === 'bn' ? 'ইমেইল বা পাসওয়ার্ড সঠিক নয়।' : 'Invalid email or password.');
      } else if (msg.includes('email-already-in-use')) {
        setError(
          lang === 'bn' ? 'এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে।' : 'An account with this email already exists.'
        );
      } else {
        setError(msg.replace(/^Firebase:\s*/i, ''));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      const res = await sendOtp(phone, 'super_admin_login');
      setOtpMasked(res.maskedPhone);
      setOtpStep('code');
      setOtp('');
      setInfo(
        lang === 'bn'
          ? `${res.maskedPhone} নাম্বারে ৬ সংখ্যার ওটিপি পাঠানো হয়েছে।`
          : `A 6-digit OTP was sent to ${res.maskedPhone}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      await verifyOtp(phone, otp, 'super_admin_login');
      setOtp('');
      setOtpStep('phone');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid OTP code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={closeAuthModal}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#161616] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center gap-2">
            {mode === 'forgot' && (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  resetMessages();
                }}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h2 className="text-lg font-bold tracking-tight">
              {mode === 'login'
                ? tr('loginTab')
                : mode === 'register'
                  ? tr('registerTab')
                  : mode === 'phone'
                    ? tr('phoneOtpTab')
                    : tr('forgotPassword')}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            aria-label={tr('close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <button
            type="button"
            onClick={() => void signInGoogle()}
            className="w-full h-11 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-sm font-semibold flex items-center justify-center gap-2.5 transition cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
              />
            </svg>
            {tr('signInGoogle')}
          </button>

          <div className="flex items-center gap-3 text-xs text-neutral-400">
            <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
            <span>{tr('orContinueWith')}</span>
            <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
          </div>

          {mode !== 'forgot' && (
            <div className="grid grid-cols-3 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  resetMessages();
                }}
                className={`h-9 rounded-lg transition cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white dark:bg-neutral-800 shadow-xs text-neutral-950 dark:text-white'
                    : 'text-neutral-500'
                }`}
              >
                {tr('loginTab')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  resetMessages();
                }}
                className={`h-9 rounded-lg transition cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white dark:bg-neutral-800 shadow-xs text-neutral-950 dark:text-white'
                    : 'text-neutral-500'
                }`}
              >
                {tr('registerTab')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('phone');
                  setOtpStep('phone');
                  resetMessages();
                }}
                className={`h-9 rounded-lg transition cursor-pointer ${
                  mode === 'phone'
                    ? 'bg-white dark:bg-neutral-800 shadow-xs text-neutral-950 dark:text-white'
                    : 'text-neutral-500'
                }`}
              >
                {tr('phoneOtpTab')}
              </button>
            </div>
          )}

          {mode === 'phone' ? (
            otpStep === 'phone' ? (
              <form onSubmit={handleSendOtp} className="space-y-3">
                <div>
                  <label className="text-xs font-medium text-neutral-500 mb-1 block">
                    {tr('phoneLabel')}
                  </label>
                  <div className="relative">
                    <Smartphone className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      inputMode="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      required
                      placeholder={tr('phonePlaceholder')}
                      className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm font-mono"
                    />
                  </div>
                  <p className="text-[11px] text-neutral-500 mt-1.5 leading-relaxed">
                    {lang === 'bn'
                      ? 'BulkSMSBD এর মাধ্যমে আপনার মোবাইলে ওটিপি পাঠানো হবে। নতুন চ্যানেল ভেরিফিকেশনের জন্য আগে Google বা Email দিয়ে সাইন ইন করুন।'
                      : 'An OTP will be sent via BulkSMSBD. For creator channel verification, sign in with Google or Email first.'}
                  </p>
                </div>

                {error && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 rounded-lg px-3 py-2">
                    {error}
                  </p>
                )}
                {info && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 rounded-lg px-3 py-2">
                    {info}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {tr('sendOtp')}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-neutral-500">{tr('otpLabel')}</label>
                    <button
                      type="button"
                      onClick={() => {
                        setOtpStep('phone');
                        resetMessages();
                      }}
                      className="text-xs text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      {tr('changePhone')}
                    </button>
                  </div>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                      placeholder={tr('otpPlaceholder')}
                      className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-base font-mono tracking-[0.35em]"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-neutral-500 mt-1.5">
                    <span>{otpMasked}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        resetMessages();
                        setBusy(true);
                        try {
                          const res = await sendOtp(phone, 'super_admin_login');
                          setOtpMasked(res.maskedPhone);
                          setInfo(
                            lang === 'bn'
                              ? `${res.maskedPhone} নাম্বারে নতুন ওটিপি পাঠানো হয়েছে।`
                              : `A new OTP was sent to ${res.maskedPhone}.`
                          );
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Could not resend OTP.');
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {tr('resendOtp')}
                    </button>
                  </div>
                </div>

                {error && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 rounded-lg px-3 py-2">
                    {error}
                  </p>
                )}
                {info && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 rounded-lg px-3 py-2">
                    {info}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy || otp.length !== 6}
                  className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {tr('verifyOtp')}
                </button>
              </form>
            )
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === 'register' && (
                <div>
                  <label className="text-xs font-medium text-neutral-500 mb-1 block">
                    {tr('nameLabel')}
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm"
                      placeholder="Sift Ibrahim"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-medium text-neutral-500 mb-1 block">
                  {tr('emailLabel')}
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm"
                    placeholder="you@example.com"
                  />
                </div>
              </div>

              {mode !== 'forgot' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-neutral-500">
                      {tr('passwordLabel')}
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          resetMessages();
                        }}
                        className="text-xs text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                      >
                        {tr('forgotPassword')}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={6}
                      className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm"
                      placeholder="••••••••"
                    />
                  </div>
                </div>
              )}

              {error && (
                <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}
              {info && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 rounded-lg px-3 py-2">
                  {info}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {mode === 'login'
                  ? tr('loginTab')
                  : mode === 'register'
                    ? tr('registerTab')
                    : tr('sendResetLink')}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
