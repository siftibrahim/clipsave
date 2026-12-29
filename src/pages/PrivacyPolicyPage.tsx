import React from 'react';
import { ArrowLeft, Mail, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';

interface PrivacyPolicyPageProps {
  onNavigate: (to: string) => void;
}

interface PolicySection {
  id: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

const LAST_UPDATED_EN = 'December 29, 2026';
const LAST_UPDATED_BN = '২৯ ডিসেম্বর ২০২৬';
const CONTACT_EMAIL = 'twinginfobd@gmail.com';
const SITE_DOMAIN = 'www.twingbox.com';

const SECTIONS_BN: PolicySection[] = [
  {
    id: 'overview',
    title: '১. পরিচিতি',
    paragraphs: [
      `TWING BOX (${SITE_DOMAIN}) আপনার ব্যক্তিগত গোপনীয়তাকে সর্বোচ্চ গুরুত্ব দেয়। এই প্রাইভেসি পলিসিতে ব্যাখ্যা করা হয়েছে আপনি যখন আমাদের ভিডিও স্ট্রিমিং, শর্টস, চ্যানেল ও লাইভ প্ল্যাটফর্ম ব্যবহার করেন তখন আমরা কী তথ্য সংগ্রহ করি, কীভাবে ব্যবহার করি এবং কীভাবে সুরক্ষিত রাখি।`,
    ],
  },
  {
    id: 'data-collected',
    title: '২. আমরা কী তথ্য সংগ্রহ করি',
    paragraphs: [
      'আপনার অ্যাকাউন্ট পরিচালনা ও সেবা প্রদানের জন্য প্রয়োজন অনুযায়ী নিম্নোক্ত তথ্য সংগ্রহ করা হতে পারে:',
    ],
    bullets: [
      'অ্যাকাউন্ট তথ্য: নাম, ইমেইল ঠিকানা, প্রোফাইল ছবি, চ্যানেলের নাম ও হ্যান্ডেল এবং ভেরিফিকেশনের জন্য মাস্কড/যাচাইকৃত মোবাইল নম্বর (SMS OTP)।',
      'আপলোড করা কনটেন্ট: আপনার আপলোড করা ভিডিও, শর্টস, থাম্বনেইল, সাবটাইটেল, কমিউনিটি পোস্ট, প্লেলিস্ট এবং লাইভ স্ট্রিম চ্যাট।',
      'ব্যবহারকারীর কার্যক্রম: লাইক, ডিসলাইক, কমেন্ট, সাবস্ক্রিপশন, সেভ করা ভিডিও এবং দেখার ইতিহাস (Watch History — আপনি চাইলে এটি পজ বা মুছে ফেলতে পারেন)।',
      'প্রযুক্তিগত ও নিরাপত্তা তথ্য: ব্রাউজারের ধরন, ডিভাইসের তথ্য, আনুমানিক অবস্থান/IP লগ এবং স্প্যাম/অপব্যবহার প্রতিরোধের জন্য নিরাপত্তা লগ।',
    ],
  },
  {
    id: 'how-used',
    title: '৩. তথ্য কীভাবে ব্যবহার করা হয়',
    paragraphs: ['সংগ্রহ করা তথ্য শুধুমাত্র নিচের বৈধ উদ্দেশ্যগুলোতে ব্যবহার করা হয়:'],
    bullets: [
      'অ্যাকাউন্ট তৈরি, লগইন নিরাপত্তা (ইমেইল ও SMS OTP 2FA) এবং ক্রিয়েটর চ্যানেল ভেরিফিকেশন।',
      'ভিডিও আপলোড, স্ট্রিমিং, সার্চ রেজাল্ট, সাবস্ক্রিপশন ফিড এবং নোটিফিকেশন পরিচালনা।',
      'কমিউনিটি নিরাপত্তা, স্প্যাম/স্ক্যাম ও ক্ষতিকর কনটেন্ট প্রতিরোধ এবং আইনি বাধ্যবাধকতা পালন।',
      'প্ল্যাটফর্মের পারফরম্যান্স, গতি ও ব্যবহারকারীর অভিজ্ঞতা উন্নত করা।',
    ],
  },
  {
    id: 'cookies-storage',
    title: '৪. কুকিজ, লোকাল স্টোরেজ ও PWA',
    paragraphs: [
      'TWING BOX আপনার লগইন সেশন, ভাষা (বাংলা/English), থিম (লাইট/ডার্ক), প্লেয়ার সেটিংস এবং অফলাইন ক্যাশিংয়ের জন্য কুকিজ ও ব্রাউজার লোকাল স্টোরেজ ব্যবহার করে। আপনি চাইলে ব্রাউজার সেটিংস থেকে যেকোনো সময় কুকিজ ও লোকাল ডেটা মুছে ফেলতে পারবেন, তবে এতে কিছু সুবিধা সঠিকভাবে কাজ নাও করতে পারে।',
    ],
  },
  {
    id: 'third-party',
    title: '৫. থার্ড-পার্টি সেবা ও বিজ্ঞাপন',
    paragraphs: [
      'প্ল্যাটফর্মটি নিরাপদ ও দ্রুতভাবে চালানোর জন্য আমরা বিশ্বস্ত থার্ড-পার্টি অবকাঠামো ব্যবহার করি। প্রতিটি সেবার নিজস্ব প্রাইভেসি পলিসি প্রযোজ্য:',
    ],
    bullets: [
      'Google Firebase (Authentication ও Cloud Firestore) — নিরাপদ লগইন ও ডেটাবেস সংরক্ষণের জন্য।',
      'Cloudflare ও Cloudflare R2 — কনটেন্ট ডেলিভারি, নিরাপত্তা ও মিডিয়া ফাইল স্টোরেজের জন্য (যখন সক্রিয় থাকে)।',
      'BulkSMSBD — শুধুমাত্র অ্যাকাউন্ট ও নিরাপত্তা OTP এসএমএস পাঠানোর জন্য।',
      'বিজ্ঞাপন সেবা (যেমন Google AdSense, যখন সক্রিয় থাকে) — প্রাসঙ্গিক বিজ্ঞাপন দেখাতে কুকিজ ব্যবহার করতে পারে। আপনি Google Ads Settings থেকে পার্সোনালাইজড বিজ্ঞাপন নিয়ন্ত্রণ করতে পারেন।',
    ],
  },
  {
    id: 'public-visibility',
    title: '৬. পাবলিক ও প্রাইভেট কনটেন্ট',
    paragraphs: [
      'আপনি যেসব ভিডিও, শর্টস, প্লেলিস্ট ও ভেরিফাইড চ্যানেল “Public” হিসেবে প্রকাশ করবেন, সেগুলো যেকোনো ভিজিটর ও সার্চ ইঞ্জিনে (যেমন Google) দেখা যেতে পারে। “Unlisted” বা “Private” ভিডিও এবং আপনার ব্যক্তিগত ইমেইল/মোবাইল নম্বর কখনো জনসমক্ষে প্রকাশ বা সার্চ ইঞ্জিনে ইনডেক্স করা হয় না।',
    ],
  },
  {
    id: 'security',
    title: '৭. ডেটা নিরাপত্তা ও সংরক্ষণ',
    paragraphs: [
      'আমরা এনক্রিপ্টেড সংযোগ (HTTPS), টোকেন-ভিত্তিক অথেনটিকেশন, Firestore সিকিউরিটি রুলস এবং রোল-ভিত্তিক অ্যাক্সেস কন্ট্রোল ব্যবহার করে আপনার তথ্য সুরক্ষিত রাখি। তবে ইন্টারনেটে কোনো সিস্টেমই ১০০% ঝুঁকিমুক্ত নয় — তাই আপনার পাসওয়ার্ড ও OTP কোড কারো সাথে শেয়ার করবেন না।',
    ],
  },
  {
    id: 'your-rights',
    title: '৮. আপনার অধিকার ও ডেটা নিয়ন্ত্রণ',
    paragraphs: ['আপনার নিজের তথ্যের ওপর পূর্ণ নিয়ন্ত্রণ রয়েছে:'],
    bullets: [
      'যেকোনো সময় আপনার চ্যানেলের নাম, বিবরণ, ছবি ও ভিডিওর ভিজিবিলিটি পরিবর্তন বা ডিলিট করতে পারবেন।',
      'Library সেকশন থেকে আপনার Watch History পজ বা ক্লিয়ার করতে পারবেন।',
      'আপনার অ্যাকাউন্ট বা ব্যক্তিগত তথ্য স্থায়ীভাবে মুছে ফেলার অনুরোধ করতে নিচের ইমেইলে যোগাযোগ করুন।',
    ],
  },
  {
    id: 'children',
    title: '৯. শিশুদের গোপনীয়তা',
    paragraphs: [
      'TWING BOX ১৩ বছরের কম বয়সী শিশুদের কাছ থেকে জেনেশুনে ব্যক্তিগত তথ্য সংগ্রহ করে না। কোনো শিশুর তথ্য আমাদের কাছে জমা হয়েছে বলে মনে হলে আমাদের সাথে যোগাযোগ করলে আমরা দ্রুত তা মুছে ফেলব।',
    ],
  },
  {
    id: 'changes',
    title: '১০. পলিসি পরিবর্তন',
    paragraphs: [
      'নতুন ফিচার বা আইনি প্রয়োজনে আমরা সময়ে সময়ে এই প্রাইভেসি পলিসি আপডেট করতে পারি। পরিবর্তিত তারিখ এই পেজের উপরে উল্লেখ থাকবে।',
    ],
  },
  {
    id: 'contact',
    title: '১১. যোগাযোগ',
    paragraphs: [
      `এই প্রাইভেসি পলিসি, ডেটা মুছে ফেলা বা যেকোনো গোপনীয়তা-সংক্রান্ত প্রশ্নের জন্য আমাদের সাথে যোগাযোগ করুন: ${CONTACT_EMAIL}`,
    ],
  },
];

const SECTIONS_EN: PolicySection[] = [
  {
    id: 'overview',
    title: '1. Overview',
    paragraphs: [
      `TWING BOX (${SITE_DOMAIN}) respects your privacy. This Privacy Policy explains what information we collect when you use our video streaming, Shorts, channels, playlists, and live broadcast platform, how we use it, and how we keep it protected.`,
    ],
  },
  {
    id: 'data-collected',
    title: '2. Information We Collect',
    paragraphs: ['Depending on how you use TWING BOX, we may collect the following information:'],
    bullets: [
      'Account Information: Display name, email address, profile photo, channel name and handle, and verified mobile number (stored securely for SMS OTP security).',
      'User Content: Videos, Shorts, thumbnails, subtitles, community posts, playlists, comments, and live chat messages you choose to upload or post.',
      'Activity & Preferences: Likes, dislikes, subscriptions, saved videos, language/theme preferences, and watch history (which you can pause or clear at any time).',
      'Technical & Security Logs: Browser/device metadata, approximate location/IP logs for abuse prevention, upload audit records, and rate-limiting.',
    ],
  },
  {
    id: 'how-used',
    title: '3. How We Use Information',
    paragraphs: ['We use collected information solely to operate and improve the platform:'],
    bullets: [
      'Creating and securing user accounts (email and SMS OTP 2FA verification) and verifying creator channels.',
      'Delivering video uploads, streaming playback, search, subscriptions, playlists, and notifications.',
      'Maintaining trust & safety, preventing spam/scams/abuse, and enforcing community rules.',
      'Improving platform performance, reliability, and mobile/PWA usability.',
    ],
  },
  {
    id: 'cookies-storage',
    title: '4. Cookies, Local Storage & PWA',
    paragraphs: [
      'TWING BOX uses cookies and browser local storage to maintain your session, remember language (Bengali/English) and theme (light/dark) preferences, save playback settings, and power offline PWA caching. You can clear cookies or local storage in your browser settings at any time.',
    ],
  },
  {
    id: 'third-party',
    title: '5. Third-Party Services & Advertising',
    paragraphs: [
      'We rely on trusted infrastructure providers to operate TWING BOX reliably. Each provider processes data under its own privacy terms:',
    ],
    bullets: [
      'Google Firebase (Authentication & Cloud Firestore) for sign-in and database storage.',
      'Cloudflare & Cloudflare R2 (when enabled) for CDN delivery, security, and media file storage.',
      'BulkSMSBD for sending one-time SMS verification codes (OTP).',
      'Advertising partners (such as Google AdSense, when enabled) may use cookies to serve ads. You can manage personalized ad preferences via Google Ads Settings.',
    ],
  },
  {
    id: 'public-visibility',
    title: '6. Public vs. Private Content',
    paragraphs: [
      'Videos, Shorts, playlists, and verified channels set to “Public” may be viewed by anyone and indexed by search engines such as Google. “Unlisted” and “Private” videos, as well as your email address and verified phone number, are never publicly exposed or indexed in sitemaps.',
    ],
  },
  {
    id: 'security',
    title: '7. Data Security',
    paragraphs: [
      'We protect data using HTTPS encryption, verified authentication tokens, strict Firestore Security Rules, and role-based access controls. No internet transmission is completely risk-free — please never share your password or SMS OTP codes with anyone.',
    ],
  },
  {
    id: 'your-rights',
    title: '8. Your Rights & Controls',
    paragraphs: ['You control your data on TWING BOX:'],
    bullets: [
      'Edit or delete your channel details, videos, comments, and playlists at any time.',
      'Pause or clear your Watch History from the Library page.',
      'Request permanent deletion of your account or personal data by emailing us below.',
    ],
  },
  {
    id: 'children',
    title: '9. Children’s Privacy',
    paragraphs: [
      'TWING BOX does not knowingly collect personal information from children under 13. If you believe a child has submitted personal data, please contact us so we can promptly remove it.',
    ],
  },
  {
    id: 'changes',
    title: '10. Changes to This Policy',
    paragraphs: [
      'We may update this Privacy Policy as TWING BOX adds new features or to meet legal requirements. The latest revision date is always displayed at the top of this page.',
    ],
  },
  {
    id: 'contact',
    title: '11. Contact Us',
    paragraphs: [
      `For questions about this Privacy Policy, data deletion requests, or privacy concerns, please contact us at ${CONTACT_EMAIL}.`,
    ],
  },
];

export const PrivacyPolicyPage: React.FC<PrivacyPolicyPageProps> = ({ onNavigate }) => {
  const { lang } = useApp();
  const isBn = lang === 'bn';
  const sections = isBn ? SECTIONS_BN : SECTIONS_EN;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-8" data-allow-copy>
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 text-sm font-medium text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isBn ? 'হোমে ফিরে যান' : 'Back to Home'}</span>
        </button>

        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-900 dark:text-white">
              {isBn ? 'প্রাইভেসি পলিসি' : 'Privacy Policy'}
            </h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              {isBn
                ? `TWING BOX (${SITE_DOMAIN}) · সর্বশেষ আপডেট: ${LAST_UPDATED_BN}`
                : `TWING BOX (${SITE_DOMAIN}) · Last updated: ${LAST_UPDATED_EN}`}
            </p>
          </div>
        </div>
      </div>

      {/* Quick jump navigation */}
      <nav
        aria-label={isBn ? 'সূচিপত্র' : 'Table of contents'}
        className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#171717] p-4 sm:p-5"
      >
        <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-3">
          {isBn ? 'সূচিপত্র' : 'On this page'}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
          {sections.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              className="text-neutral-700 dark:text-neutral-300 hover:text-rose-600 dark:hover:text-rose-400 transition-colors truncate"
            >
              {s.title}
            </a>
          ))}
        </div>
      </nav>

      {/* Policy body */}
      <div className="space-y-7">
        {sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            className="scroll-mt-20 space-y-3 pb-6 border-b border-neutral-200/80 dark:border-neutral-800/80 last:border-b-0"
          >
            <h2 className="text-lg sm:text-xl font-bold text-neutral-900 dark:text-white">
              {section.title}
            </h2>
            {section.paragraphs.map((p, idx) => (
              <p
                key={idx}
                className="text-[15px] leading-relaxed text-neutral-700 dark:text-neutral-300"
              >
                {p}
              </p>
            ))}
            {section.bullets && (
              <ul className="list-disc pl-5 space-y-2 text-[15px] leading-relaxed text-neutral-700 dark:text-neutral-300">
                {section.bullets.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {/* Contact card */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#171717] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-neutral-900 dark:text-white">
            {isBn ? 'কোনো প্রশ্ন আছে?' : 'Have privacy questions?'}
          </h3>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            {isBn
              ? 'ডেটা নিরাপত্তা বা অ্যাকাউন্ট মুছে ফেলার জন্য সরাসরি ইমেইল করুন।'
              : 'Email us directly for privacy inquiries or account data deletion requests.'}
          </p>
        </div>
        <a
          href={`mailto:${CONTACT_EMAIL}`}
          className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition-colors shrink-0"
        >
          <Mail className="w-4 h-4" />
          <span>{CONTACT_EMAIL}</span>
        </a>
      </div>
    </div>
  );
};
