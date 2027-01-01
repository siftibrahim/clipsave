import React, { useMemo, useState } from 'react';
import {
  X,
  Mail,
  Lock,
  Loader2,
  ArrowLeft,
  Smartphone,
  KeyRound,
  Tv,
  Eye,
  EyeOff,
  CheckCircle2,
  Circle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { sanitizeHandle } from '../lib/format';
import { evaluatePasswordStrength } from '../lib/passwordPolicy';
import { formatOtpTimer, useOtpTimer } from '../hooks/useOtpTimer';

type AuthMode = 'login' | 'register' | 'forgot';
type LoginStep = 'credentials' | 'bind-phone' | 'otp' | 'super-admin-otp';
type RegisterStep = 'form' | 'verify';

function normalizeBdPhoneClient(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) return /^8801[3-9]\d{8}$/.test(digits);
  if (digits.startsWith('01') && digits.length === 11) return /^01[3-9]\d{8}$/.test(digits);
  if (digits.startsWith('1') && digits.length === 10) return /^1[3-9]\d{8}$/.test(digits);
  return false;
}

export const AuthModal: React.FC = () => {
  const {
    authModalOpen,
    closeAuthModal,
    signInGoogle,
    startLoginWithPassword,
    sendLoginBindOtp,
    resendLoginOtp,
    completeLoginWithOtp,
    registerWithEmail,
    resetPassword,
    sendOtp,
    verifyOtp,
    tr,
    lang,
  } = useApp();

  const [mode, setMode] = useState<AuthMode>('login');

  // Login 2-step state (Mobile OR Email + Password -> Mandatory 6-digit SMS OTP)
  const [loginStep, setLoginStep] = useState<LoginStep>('credentials');
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginChallengeId, setLoginChallengeId] = useState('');
  const [loginBindPhone, setLoginBindPhone] = useState('');
  const [loginMaskedPhone, setLoginMaskedPhone] = useState('');
  const [loginOtp, setLoginOtp] = useState('');

  // Register state (Channel Name + Mobile + Email + Strong Password)
  const [registerStep, setRegisterStep] = useState<RegisterStep>('form');
  const [channelName, setChannelName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regMaskedPhone, setRegMaskedPhone] = useState('');
  const [regOtp, setRegOtp] = useState('');

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const loginOtpTimer = useOtpTimer();
  const regOtpTimer = useOtpTimer();

  const passwordStrength = useMemo(
    () =>
      evaluatePasswordStrength(regPassword, {
        email: regEmail,
        phone: regPhone,
        channelName,
      }),
    [regPassword, regEmail, regPhone, channelName]
  );

  const previewHandle = useMemo(() => {
    const clean = channelName.trim();
    if (!clean) return '';
    return sanitizeHandle(clean);
  }, [channelName]);

  if (!authModalOpen) return null;

  const resetMessages = () => {
    setError('');
    setInfo('');
  };

  const resetLoginFlow = () => {
    setLoginStep('credentials');
    setLoginChallengeId('');
    setLoginOtp('');
    setLoginMaskedPhone('');
    setLoginBindPhone('');
    loginOtpTimer.reset();
  };

  const resetRegisterFlow = () => {
    setRegisterStep('form');
    setRegOtp('');
    setRegMaskedPhone('');
    regOtpTimer.reset();
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    resetMessages();
    if (next === 'login') resetLoginFlow();
    if (next === 'register') resetRegisterFlow();
  };

  const formatAuthError = (err: unknown, fallback: string): string => {
    const msg = err instanceof Error ? err.message : fallback;
    if (msg.includes('operation-not-allowed')) {
      return lang === 'bn'
        ? 'Email/Password সাইন-ইন Firebase Console-এ চালু করা হয়নি। এখন Google দিয়ে সাইন ইন করুন।'
        : 'Email/Password sign-in is not yet enabled in Firebase Console. You can sign in with Google now.';
    }
    if (msg.includes('invalid-credential') || msg.includes('wrong-password')) {
      return lang === 'bn' ? 'মোবাইল/ইমেইল বা পাসওয়ার্ড সঠিক নয়।' : 'Invalid mobile/email or password.';
    }
    if (msg.includes('email-already-in-use')) {
      return lang === 'bn'
        ? 'এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে।'
        : 'An account with this email already exists.';
    }
    if (msg.toLowerCase().includes('bulksmsbd sms gateway is not configured')) {
      return lang === 'bn'
        ? 'লাইভ সার্ভারে SMS কী (BULKSMSBD_API_KEY ও BULKSMSBD_SENDER_ID) সেট করা নেই। ডিপ্লয়মেন্টের Secrets/Environment Variables-এ যোগ করে পুনরায় ডিপ্লয় করুন।'
        : msg;
    }
    if (msg.includes('(1032)') || msg.toLowerCase().includes('whitelisted')) {
      return lang === 'bn'
        ? 'BulkSMSBD প্যানেলে IP Whitelist চালু থাকায় সার্ভার থেকে SMS ব্লক হয়েছে। BulkSMSBD ড্যাশবোর্ডে গিয়ে IP Whitelist বন্ধ করুন।'
        : msg;
    }
    return msg.replace(/^Firebase:\s*/i, '');
  };

  // Step 1 Login: Server auto-detects Super Admin mobile number (OTP-only) OR verifies Mobile/Email + Password -> 6-digit SMS OTP
  const handleLoginStart = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    const cleanId = identifier.trim();
    if (!cleanId) {
      setError(
        lang === 'bn'
          ? 'মোবাইল নাম্বার বা জিমেইল দিন।'
          : 'Please enter your mobile number or Gmail.'
      );
      return;
    }
    const isPhoneInput = !cleanId.includes('@') && normalizeBdPhoneClient(cleanId);
    if (!isPhoneInput && !loginPassword) {
      setError(
        lang === 'bn'
          ? 'মোবাইল নাম্বার বা জিমেইল এবং পাসওয়ার্ড দিন।'
          : 'Please enter your mobile number or Gmail and password.'
      );
      return;
    }
    setBusy(true);
    try {
      const res = await startLoginWithPassword(cleanId, loginPassword);
      setLoginOtp('');
      if (res.mode === 'super_admin_otp') {
        setLoginPassword('');
        setLoginMaskedPhone(res.maskedPhone || cleanId);
        setLoginStep('super-admin-otp');
        loginOtpTimer.start(res.expiresInSec || 300, 60);
        setInfo(
          lang === 'bn'
            ? `${res.maskedPhone || cleanId} নাম্বারে ৬ সংখ্যার ওটিপি পাঠানো হয়েছে।`
            : `A 6-digit OTP was sent to ${res.maskedPhone || cleanId}.`
        );
        return;
      }
      setLoginChallengeId(res.challengeId || '');
      if (res.needsPhoneBind) {
        setLoginStep('bind-phone');
        setInfo(
          lang === 'bn'
            ? 'পাসওয়ার্ড সঠিক! নিরাপত্তার জন্য এখন আপনার মোবাইল নাম্বার দিয়ে ৬ সংখ্যার ওটিপি ভেরিফাই করুন।'
            : 'Password verified! Enter your mobile number to receive a 6-digit login OTP.'
        );
      } else {
        setLoginMaskedPhone(res.maskedPhone || '');
        setLoginStep('otp');
        loginOtpTimer.start(res.expiresInSec || 300, 60);
        setInfo(
          lang === 'bn'
            ? `${res.maskedPhone || 'আপনার'} নাম্বারে ৬ সংখ্যার ওটিপি পাঠানো হয়েছে।`
            : `A 6-digit OTP was sent to ${res.maskedPhone || 'your mobile'}.`
        );
      }
    } catch (err) {
      setError(formatAuthError(err, 'Login failed.'));
    } finally {
      setBusy(false);
    }
  };

  // Step 1b Login (legacy account without linked phone)
  const handleLoginBindOtpSend = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!normalizeBdPhoneClient(loginBindPhone)) {
      setError(
        lang === 'bn'
          ? 'সঠিক বাংলাদেশি মোবাইল নাম্বার দিন (01XXXXXXXXX)।'
          : 'Enter a valid Bangladesh mobile number (01XXXXXXXXX).'
      );
      return;
    }
    setBusy(true);
    try {
      const res = await sendLoginBindOtp(loginChallengeId, loginBindPhone);
      setLoginMaskedPhone(res.maskedPhone);
      setLoginStep('otp');
      setLoginOtp('');
      loginOtpTimer.start(res.expiresInSec || 300, 60);
      setInfo(
        lang === 'bn'
          ? `${res.maskedPhone} নাম্বারে ৬ সংখ্যার ওটিপি পাঠানো হয়েছে।`
          : `A 6-digit OTP was sent to ${res.maskedPhone}.`
      );
    } catch (err) {
      setError(formatAuthError(err, 'Could not send OTP.'));
    } finally {
      setBusy(false);
    }
  };

  // Step 2 Login: verify 6-digit OTP before signing into the main account (or Super Admin panel)
  const handleLoginVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (loginOtp.length !== 6) {
      setError(lang === 'bn' ? '৬ সংখ্যার সঠিক ওটিপি কোড লিখুন।' : 'Enter the 6-digit OTP code.');
      return;
    }
    setBusy(true);
    try {
      if (loginStep === 'super-admin-otp') {
        await verifyOtp(identifier.trim(), loginOtp, 'super_admin_login');
        resetLoginFlow();
        return;
      }
      await completeLoginWithOtp(loginChallengeId, loginOtp, loginPassword);
      setLoginPassword('');
      resetLoginFlow();
    } catch (err) {
      setError(formatAuthError(err, 'Invalid OTP code.'));
    } finally {
      setBusy(false);
    }
  };

  const handleLoginResendOtp = async () => {
    resetMessages();
    setBusy(true);
    try {
      if (loginStep === 'super-admin-otp') {
        const res = await sendOtp(identifier.trim(), 'super_admin_login');
        setLoginMaskedPhone(res.maskedPhone || loginMaskedPhone);
        loginOtpTimer.start(res.expiresInSec || 300, 60);
        setInfo(
          lang === 'bn'
            ? `${res.maskedPhone || loginMaskedPhone} নাম্বারে নতুন ওটিপি পাঠানো হয়েছে।`
            : `A new OTP was sent to ${res.maskedPhone || loginMaskedPhone}.`
        );
        return;
      }
      const res = await resendLoginOtp(loginChallengeId);
      setLoginMaskedPhone(res.maskedPhone || loginMaskedPhone);
      loginOtpTimer.start(res.expiresInSec || 300, 60);
      setInfo(
        lang === 'bn'
          ? `${res.maskedPhone || loginMaskedPhone} নাম্বারে নতুন ওটিপি পাঠানো হয়েছে।`
          : `A new OTP was sent to ${res.maskedPhone || loginMaskedPhone}.`
      );
    } catch (err) {
      setError(formatAuthError(err, 'Could not resend OTP.'));
    } finally {
      setBusy(false);
    }
  };

  // Registration submit
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (channelName.trim().length < 2) {
      setError(
        lang === 'bn' ? 'কমপক্ষে ২ অক্ষরের চ্যানেলের নাম দিন।' : 'Channel name must be at least 2 characters.'
      );
      return;
    }
    if (!normalizeBdPhoneClient(regPhone)) {
      setError(
        lang === 'bn'
          ? 'সঠিক বাংলাদেশি মোবাইল নাম্বার দিন (01XXXXXXXXX)।'
          : 'Enter a valid Bangladesh mobile number (01XXXXXXXXX).'
      );
      return;
    }
    if (!regEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) {
      setError(lang === 'bn' ? 'সঠিক ইমেইল/জিমেইল লিখুন।' : 'Enter a valid email address.');
      return;
    }
    if (!passwordStrength.strong) {
      setError(
        lang === 'bn'
          ? 'নরমাল পাসওয়ার্ড ব্যবহার করা যাবে না। নিচের সব শর্ত পূরণ করে শক্তিশালী পাসওয়ার্ড দিন।'
          : 'Weak passwords are not allowed. Please satisfy all password rules below.'
      );
      return;
    }

    setBusy(true);
    try {
      const res = await registerWithEmail(channelName, regPhone, regEmail, regPassword);
      setRegPassword('');
      setRegMaskedPhone(res.maskedPhone);
      setRegOtp('');
      if (res.otpSent) {
        setRegisterStep('verify');
        regOtpTimer.start(300, 60);
        setInfo(
          lang === 'bn'
            ? `"${channelName.trim()}" চ্যানেল তৈরি হয়েছে! ${res.maskedPhone} নাম্বারে পাঠানো ৬ সংখ্যার ওটিপি দিয়ে মোবাইল ভেরিফাই করুন।`
            : `Channel "${channelName.trim()}" created! Enter the 6-digit OTP sent to ${res.maskedPhone}.`
        );
      } else {
        setRegisterStep('verify');
        setError(
          res.otpWarning ||
            (lang === 'bn'
              ? 'চ্যানেল তৈরি হয়েছে, কিন্তু এখন ওটিপি পাঠানো যায়নি। পরে চ্যানেল পেজ থেকে ওটিপি পাঠিয়ে ভেরিফাই করুন।'
              : 'Channel created, but SMS OTP could not be sent right now. Verify later from your channel page.')
        );
      }
    } catch (err) {
      setError(formatAuthError(err, 'Registration failed.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      await verifyOtp(regPhone, regOtp, 'verify');
      resetRegisterFlow();
      closeAuthModal();
    } catch (err) {
      setError(formatAuthError(err, 'Invalid OTP code.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterResendOtp = async () => {
    resetMessages();
    setBusy(true);
    try {
      const res = await sendOtp(regPhone, 'verify');
      setRegMaskedPhone(res.maskedPhone);
      regOtpTimer.start(res.expiresInSec || 300, 60);
      setInfo(
        lang === 'bn'
          ? `${res.maskedPhone} নাম্বারে নতুন ওটিপি পাঠানো হয়েছে।`
          : `A new OTP was sent to ${res.maskedPhone}.`
      );
    } catch (err) {
      setError(formatAuthError(err, 'Could not resend OTP.'));
    } finally {
      setBusy(false);
    }
  };

  // Forgot password
  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!forgotEmail.trim()) {
      setError(lang === 'bn' ? 'ইমেইল লিখুন।' : 'Please enter your email.');
      return;
    }
    setBusy(true);
    try {
      await resetPassword(forgotEmail);
      setInfo(
        lang === 'bn' ? 'রিসেট লিংক ইমেইলে পাঠানো হয়েছে।' : 'Check your inbox for a password reset link.'
      );
    } catch (err) {
      setError(formatAuthError(err, 'Could not send reset email.'));
    } finally {
      setBusy(false);
    }
  };



  const showGoogleButton =
    (mode === 'login' && loginStep === 'credentials') ||
    (mode === 'register' && registerStep === 'form');

  const showTabs =
    mode !== 'forgot' &&
    !(mode === 'login' && loginStep !== 'credentials') &&
    !(mode === 'register' && registerStep === 'verify');

  const strengthRules = [
    {
      ok: passwordStrength.minLength,
      label: lang === 'bn' ? 'কমপক্ষে ৮ অক্ষর' : '8+ characters',
    },
    {
      ok: passwordStrength.hasUpper && passwordStrength.hasLower,
      label: lang === 'bn' ? 'বড় ও ছোট হাতের অক্ষর (A-Z, a-z)' : 'Uppercase & lowercase (A-Z, a-z)',
    },
    {
      ok: passwordStrength.hasNumber,
      label: lang === 'bn' ? 'অন্তত ১টি সংখ্যা (0-9)' : 'At least 1 number (0-9)',
    },
    {
      ok: passwordStrength.hasSymbol,
      label: lang === 'bn' ? 'বিশেষ চিহ্ন (@ # $ ! % ...)' : 'Special symbol (@ # $ ! % ...)',
    },
    {
      ok: passwordStrength.notCommon && passwordStrength.noPersonalInfo,
      label: lang === 'bn' ? 'সহজ/কমন বা ব্যক্তিগত তথ্য নয়' : 'Not common or personal info',
    },
  ];

  const strengthPct = Math.round((passwordStrength.score / 7) * 100);
  const strengthColor = passwordStrength.strong
    ? 'bg-emerald-500'
    : passwordStrength.score >= 4
      ? 'bg-amber-500'
      : 'bg-rose-500';

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={closeAuthModal}
    >
      <div
        className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#161616] border border-neutral-200 dark:border-neutral-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-white dark:bg-[#161616] border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center gap-2">
            {(mode === 'forgot' ||
              (mode === 'login' && loginStep !== 'credentials')) && (
              <button
                type="button"
                onClick={() => {
                  if (mode === 'forgot') switchMode('login');
                  else {
                    resetLoginFlow();
                    resetMessages();
                  }
                }}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                aria-label={lang === 'bn' ? 'ফিরে যান' : 'Back'}
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h2 className="text-lg font-bold tracking-tight">
              {mode === 'login'
                ? loginStep === 'credentials'
                  ? tr('loginTab')
                  : lang === 'bn'
                    ? 'ওটিপি ভেরিফিকেশন'
                    : 'OTP Verification'
                : mode === 'register'
                  ? registerStep === 'verify'
                    ? lang === 'bn'
                      ? 'মোবাইল ভেরিফাই'
                      : 'Verify mobile'
                    : tr('registerTab')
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
          {showTabs && (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-xs font-semibold">
              <button
                type="button"
                onClick={() => switchMode('login')}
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
                onClick={() => switchMode('register')}
                className={`h-9 rounded-lg transition cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white dark:bg-neutral-800 shadow-xs text-neutral-950 dark:text-white'
                    : 'text-neutral-500'
                }`}
              >
                {tr('registerTab')}
              </button>
            </div>
          )}

          {showGoogleButton && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  resetMessages();
                  setBusy(true);
                  try {
                    await signInGoogle();
                  } catch (err) {
                    setError(formatAuthError(err, 'Google sign-in failed.'));
                  } finally {
                    setBusy(false);
                  }
                }}
                className="w-full h-11 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-60 text-sm font-semibold flex items-center justify-center gap-2.5 transition cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
                    />
                  </svg>
                )}
                {tr('signInGoogle')}
              </button>

              <div className="flex items-center gap-3 text-xs text-neutral-400">
                <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
                <span>{tr('orContinueWith')}</span>
                <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
              </div>
            </>
          )}



          {/* LOGIN: Mobile OR Gmail + Password -> Mandatory 6-digit SMS OTP */}
          {mode === 'login' && loginStep === 'credentials' && (
            <form onSubmit={handleLoginStart} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-neutral-500 mb-1 block">
                  {tr('loginIdentifierLabel')}
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    required
                    className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm"
                    placeholder={tr('loginIdentifierPlaceholder')}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-neutral-500">
                    {tr('passwordLabel')}
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    {tr('forgotPassword')}
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showLoginPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="w-full h-11 pl-10 pr-10 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                    aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                  >
                    {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-neutral-500 mt-1.5 leading-relaxed">
                  {lang === 'bn'
                    ? 'সঠিক পাসওয়ার্ড দেওয়ার পর চ্যানেল মালিকের মোবাইলে ৬ সংখ্যার ওটিপি যাবে। ওটিপি ভেরিফাই না করলে অ্যাকাউন্টে প্রবেশ করা যাবে না।'
                    : 'After password verification, a 6-digit SMS OTP is sent to the owner mobile number before access is granted.'}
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
                {lang === 'bn' ? 'পরবর্তী ধাপ: ওটিপি পাঠান' : 'Continue & send OTP'}
              </button>
            </form>
          )}

          {mode === 'login' && loginStep === 'bind-phone' && (
            <form onSubmit={handleLoginBindOtpSend} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-neutral-500 mb-1 block">
                  {tr('phoneLabel')}
                </label>
                <div className="relative">
                  <Smartphone className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    inputMode="tel"
                    value={loginBindPhone}
                    onChange={(e) => setLoginBindPhone(e.target.value)}
                    required
                    placeholder={tr('phonePlaceholder')}
                    className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm font-mono"
                  />
                </div>
                <p className="text-[11px] text-neutral-500 mt-1.5 leading-relaxed">
                  {lang === 'bn'
                    ? 'আপনার পুরোনো অ্যাকাউন্টে মোবাইল নাম্বার যুক্ত করা নেই। একবার যুক্ত করলে প্রতিবার লগইনে এই নাম্বারে ওটিপি আসবে।'
                    : 'Your account has no linked mobile number yet. Once verified, login OTPs will be sent here.'}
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
          )}

          {mode === 'login' && (loginStep === 'otp' || loginStep === 'super-admin-otp') && (
            <form onSubmit={handleLoginVerifyOtp} className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-neutral-500">{tr('otpLabel')}</label>
                  <button
                    type="button"
                    onClick={() => {
                      resetLoginFlow();
                      resetMessages();
                    }}
                    className="text-xs text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    {lang === 'bn' ? 'অ্যাকাউন্ট পরিবর্তন' : 'Change account'}
                  </button>
                </div>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={loginOtp}
                    onChange={(e) => setLoginOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                    placeholder={tr('otpPlaceholder')}
                    className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-base font-mono tracking-[0.35em]"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500 mt-1.5">
                  <span className="font-mono">
                    {loginMaskedPhone}
                    {loginOtpTimer.expiryLeftSec > 0
                      ? ` · ${formatOtpTimer(loginOtpTimer.expiryLeftSec)}`
                      : lang === 'bn'
                        ? ' · মেয়াদ শেষ'
                        : ' · Expired'}
                  </span>
                  <button
                    type="button"
                    disabled={busy || loginOtpTimer.resendLeftSec > 0}
                    onClick={() => void handleLoginResendOtp()}
                    className="text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed font-mono"
                  >
                    {loginOtpTimer.resendLeftSec > 0
                      ? `${tr('resendOtp')} (${loginOtpTimer.resendLeftSec}s)`
                      : tr('resendOtp')}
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
                disabled={busy || loginOtp.length !== 6}
                className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {lang === 'bn' ? 'ভেরিফাই ও লগ ইন' : 'Verify & sign in'}
              </button>
            </form>
          )}

          {/* REGISTER: Channel Name + Mobile + Email + Strong Password */}
          {mode === 'register' && registerStep === 'form' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-neutral-500 mb-1 block">
                  {tr('channelNameLabel')}
                </label>
                <div className="relative">
                  <Tv className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={channelName}
                    onChange={(e) => setChannelName(e.target.value)}
                    required
                    minLength={2}
                    maxLength={80}
                    className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm"
                    placeholder={tr('channelNamePlaceholder')}
                  />
                </div>
                {previewHandle && (
                  <p className="text-[11px] text-neutral-500 mt-1 leading-relaxed">
                    {lang === 'bn'
                      ? `চ্যানেল হ্যান্ডেল: @${previewHandle} — দর্শকরা "${channelName.trim()}" লিখে সার্চ করেই চ্যানেল খুঁজে পাবে।`
                      : `Handle: @${previewHandle} — Viewers can find your channel by searching "${channelName.trim()}".`}
                  </p>
                )}
              </div>

              <div>
                <label className="text-xs font-medium text-neutral-500 mb-1 block">
                  {tr('phoneLabel')}
                </label>
                <div className="relative">
                  <Smartphone className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    inputMode="tel"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    required
                    className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm font-mono"
                    placeholder={tr('phonePlaceholder')}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-neutral-500 mb-1 block">
                  {tr('emailLabel')}
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    autoComplete="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    required
                    className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm"
                    placeholder="you@gmail.com"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-neutral-500 mb-1 block">
                  {tr('passwordLabel')}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showRegPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    required
                    className="w-full h-11 pl-10 pr-10 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                    aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                  >
                    {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <div className="mt-2 rounded-xl bg-neutral-50 dark:bg-neutral-900/70 border border-neutral-200/80 dark:border-neutral-800 p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span className="text-neutral-600 dark:text-neutral-300">
                      {tr('passwordStrengthTitle')}
                    </span>
                    <span
                      className={
                        passwordStrength.strong
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {passwordStrength.strong
                        ? lang === 'bn'
                          ? 'শক্তিশালী'
                          : 'Strong'
                        : lang === 'bn'
                          ? 'দুর্বল'
                          : 'Weak'}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${strengthColor}`}
                      style={{ width: `${regPassword ? Math.max(10, strengthPct) : 0}%` }}
                    />
                  </div>
                  <ul className="grid grid-cols-1 gap-1 pt-0.5">
                    {strengthRules.map((rule) => (
                      <li
                        key={rule.label}
                        className={`flex items-center gap-1.5 text-[11px] ${
                          rule.ok
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        {rule.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 shrink-0 opacity-60" />
                        )}
                        <span>{rule.label}</span>
                      </li>
                    ))}
                  </ul>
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
                disabled={busy || !passwordStrength.strong}
                className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-55 text-white text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {lang === 'bn' ? 'চ্যানেল ও অ্যাকাউন্ট তৈরি করুন' : 'Create channel & account'}
              </button>
            </form>
          )}

          {mode === 'register' && registerStep === 'verify' && (
            <form onSubmit={handleRegisterVerifyOtp} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-neutral-500 mb-1 block">
                  {tr('otpLabel')}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={regOtp}
                    onChange={(e) => setRegOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                    placeholder={tr('otpPlaceholder')}
                    className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-base font-mono tracking-[0.35em]"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500 mt-1.5">
                  <span className="font-mono">
                    {regMaskedPhone}
                    {regOtpTimer.expiryLeftSec > 0
                      ? ` · ${formatOtpTimer(regOtpTimer.expiryLeftSec)}`
                      : lang === 'bn'
                        ? ' · মেয়াদ শেষ'
                        : ' · Expired'}
                  </span>
                  <button
                    type="button"
                    disabled={busy || regOtpTimer.resendLeftSec > 0}
                    onClick={() => void handleRegisterResendOtp()}
                    className="text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed font-mono"
                  >
                    {regOtpTimer.resendLeftSec > 0
                      ? `${tr('resendOtp')} (${regOtpTimer.resendLeftSec}s)`
                      : tr('resendOtp')}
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
                disabled={busy || regOtp.length !== 6}
                className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {tr('verifyOtp')}
              </button>

              <button
                type="button"
                onClick={() => {
                  resetRegisterFlow();
                  closeAuthModal();
                }}
                className="w-full h-9 text-xs font-medium text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
              >
                {lang === 'bn' ? 'পরে ভেরিফাই করব' : 'Verify later'}
              </button>
            </form>
          )}

          {/* FORGOT PASSWORD */}
          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-neutral-500 mb-1 block">
                  {tr('emailLabel')}
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    required
                    className="w-full h-11 pl-10 pr-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:border-rose-500 focus:outline-none text-sm"
                    placeholder="you@example.com"
                  />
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
                disabled={busy}
                className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {tr('sendResetLink')}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
