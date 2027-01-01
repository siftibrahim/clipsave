import React from 'react';
import { ArrowLeft, FileText, Mail } from 'lucide-react';
import { useApp } from '../context/AppContext';

interface TermsPageProps {
  onNavigate: (to: string) => void;
}

interface TermsSection {
  id: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

const LAST_UPDATED_EN = 'January 1, 2027';
const LAST_UPDATED_BN = '১ জানুয়ারি ২০২৭';
const CONTACT_EMAIL = 'twinginfobd@gmail.com';
const SITE_DOMAIN = 'www.twingbox.com';

const SECTIONS_BN: TermsSection[] = [
  {
    id: 'acceptance',
    title: '১. শর্তাবলী গ্রহণ',
    paragraphs: [
      `TWING BOX (${SITE_DOMAIN}) ব্যবহার করার মাধ্যমে আপনি এই ব্যবহারের শর্তাবলী (Terms of Service) ও আমাদের প্রাইভেসি পলিসির সাথে সম্মত হচ্ছেন। আপনি যদি এই শর্তাবলীর কোনো অংশের সাথে একমত না হন, তবে অনুগ্রহ করে প্ল্যাটফর্মটি ব্যবহার করা থেকে বিরত থাকুন।`,
    ],
  },
  {
    id: 'accounts',
    title: '২. অ্যাকাউন্ট ও নিরাপত্তা',
    paragraphs: [
      'ভিডিও আপলোড, লাইক, কমেন্ট, সাবস্ক্রাইব বা লাইভ স্ট্রিমিং সুবিধা ব্যবহার করতে আপনার একটি অ্যাকাউন্ট থাকতে হবে।',
    ],
    bullets: [
      'একটি মোবাইল নম্বর ও একটি ইমেইল দিয়ে একটিমাত্র অ্যাকাউন্ট খোলা যাবে।',
      'আপনার পাসওয়ার্ড ও SMS OTP কোডের নিরাপত্তা বজায় রাখা আপনার নিজের দায়িত্ব।',
      'অ্যাকাউন্টে ভুল, প্রতারণামূলক বা অন্যের পরিচয় ব্যবহার করা যাবে না।',
    ],
  },
  {
    id: 'content-rules',
    title: '৩. কনটেন্ট ও কমিউনিটি নীতিমালা',
    paragraphs: [
      'TWING BOX একটি নিরাপদ ও সবার উপযোগী ভিডিও প্ল্যাটফর্ম। আপনি যেসব ভিডিও, শর্টস, থাম্বনেইল, কমেন্ট বা লাইভ স্ট্রিম প্রকাশ করবেন, সেগুলোর দায়িত্ব সম্পূর্ণ আপনার। নিম্নোক্ত ধরনের কনটেন্ট কঠোরভাবে নিষিদ্ধ:',
    ],
    bullets: [
      'বেআইনি, সহিংস, ঘৃণাত্মক, হয়রানিমূলক বা অশ্লীল কনটেন্ট।',
      'কপিরাইট লঙ্ঘনকারী বা অনুমতি ছাড়া অন্যের ভিডিও/অডিও পুনরায় আপলোড করা।',
      'স্প্যাম, প্রতারণা, ক্ষতিকর লিংক বা বিভ্রান্তিকর তথ্য ছড়ানো।',
    ],
  },
  {
    id: 'ownership',
    title: '৪. কনটেন্টের মালিকানা ও লাইসেন্স',
    paragraphs: [
      'আপনার আপলোড করা ভিডিও ও কনটেন্টের মালিকানা আপনারই থাকবে। তবে প্ল্যাটফর্মে কনটেন্ট প্রকাশ করার মাধ্যমে আপনি TWING BOX-কে সেই কনটেন্ট হোস্ট, প্রক্রিয়াকরণ (কম্প্রেশন ও থাম্বনেইল তৈরি) এবং দর্শকদের দেখানোর জন্য একটি অ-এক্সক্লুসিভ লাইসেন্স প্রদান করছেন।',
    ],
  },
  {
    id: 'moderation',
    title: '৫. মডারেশন ও অ্যাকাউন্ট স্থগিতকরণ',
    paragraphs: [
      'কমিউনিটি নীতিমালা বা এই শর্তাবলী লঙ্ঘিত হলে TWING BOX পূর্ব নোটিশ ছাড়াই যেকোনো ভিডিও/কমেন্ট অপসারণ, চ্যানেল সীমিত বা অ্যাকাউন্ট স্থগিত করার অধিকার সংরক্ষণ করে।',
    ],
  },
  {
    id: 'third-party',
    title: '৬. থার্ড-পার্টি সেবা',
    paragraphs: [
      'TWING BOX লগইন ও ডাটাবেসের জন্য Google Firebase, স্টোরেজের জন্য Cloudflare এবং OTP যাচাইয়ের জন্য BulkSMSBD-এর মতো নির্ভরযোগ্য সেবা ব্যবহার করে। এই সেবাগুলোর নিজস্ব শর্তাবলী ও প্রাইভেসি পলিসি প্রযোজ্য।',
    ],
  },
  {
    id: 'changes',
    title: '৭. শর্তাবলীর পরিবর্তন',
    paragraphs: [
      'সেবার মানোন্নয়ন বা আইনি প্রয়োজনে আমরা সময়ে সময়ে এই শর্তাবলী হালনাগাদ করতে পারি। সর্বশেষ পরিবর্তনের তারিখ এই পেজের উপরে উল্লেখ থাকবে।',
    ],
  },
  {
    id: 'contact',
    title: '৮. যোগাযোগ',
    paragraphs: [
      `এই শর্তাবলী সম্পর্কে কোনো প্রশ্ন, অভিযোগ বা কপিরাইট-সংক্রান্ত অনুরোধ থাকলে আমাদের সাথে যোগাযোগ করুন: ${CONTACT_EMAIL}`,
    ],
  },
];

const SECTIONS_EN: TermsSection[] = [
  {
    id: 'acceptance',
    title: '1. Acceptance of Terms',
    paragraphs: [
      `By accessing or using TWING BOX (${SITE_DOMAIN}), you agree to be bound by these Terms of Service and our Privacy Policy. If you do not agree with any part of these terms, please do not use the platform.`,
    ],
  },
  {
    id: 'accounts',
    title: '2. Accounts & Security',
    paragraphs: [
      'You may need an account to upload videos, like, comment, subscribe, or start live streams.',
    ],
    bullets: [
      'Each mobile number and email address may be linked to only one account.',
      'You are responsible for keeping your password and SMS OTP codes confidential.',
      'You must not impersonate others or provide misleading registration details.',
    ],
  },
  {
    id: 'content-rules',
    title: '3. Content & Community Guidelines',
    paragraphs: [
      'You are solely responsible for the videos, Shorts, thumbnails, comments, and live broadcasts you publish on TWING BOX. The following are strictly prohibited:',
    ],
    bullets: [
      'Illegal, violent, hateful, harassing, or sexually explicit content.',
      'Copyright-infringing media uploaded without the owner’s permission.',
      'Spam, scams, malicious links, or deceptive metadata.',
    ],
  },
  {
    id: 'ownership',
    title: '4. Content Ownership & License',
    paragraphs: [
      'You retain full ownership of the content you upload. By publishing on TWING BOX, you grant us a non-exclusive, worldwide license to host, optimize (including video compression and thumbnail generation), display, and stream your content to viewers on the platform.',
    ],
  },
  {
    id: 'moderation',
    title: '5. Moderation & Termination',
    paragraphs: [
      'TWING BOX reserves the right to remove content, restrict features, or suspend accounts that violate these Terms of Service or threaten platform safety.',
    ],
  },
  {
    id: 'third-party',
    title: '6. Third-Party Services',
    paragraphs: [
      'TWING BOX relies on trusted infrastructure providers including Google Firebase (Authentication and Firestore), Cloudflare (delivery and storage), and BulkSMSBD (security OTP SMS). Their respective terms and privacy policies apply.',
    ],
  },
  {
    id: 'changes',
    title: '7. Updates to These Terms',
    paragraphs: [
      'We may update these Terms of Service from time to time to reflect new features or legal requirements. The latest update date is shown at the top of this page.',
    ],
  },
  {
    id: 'contact',
    title: '8. Contact Us',
    paragraphs: [
      `For questions about these Terms of Service, moderation appeals, or copyright notices, contact us at: ${CONTACT_EMAIL}`,
    ],
  },
];

export const TermsPage: React.FC<TermsPageProps> = ({ onNavigate }) => {
  const { lang } = useApp();
  const sections = lang === 'bn' ? SECTIONS_BN : SECTIONS_EN;
  const lastUpdated = lang === 'bn' ? LAST_UPDATED_BN : LAST_UPDATED_EN;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-semibold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{lang === 'bn' ? 'হোমে ফিরে যান' : 'Back to Home'}</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/privacy')}
          className="text-xs sm:text-sm font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
        >
          {lang === 'bn' ? 'প্রাইভেসি পলিসি দেখুন' : 'View Privacy Policy'}
        </button>
      </div>

      <header className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 sm:p-8 shadow-xs space-y-3">
        <div className="inline-flex items-center gap-2 text-rose-600 dark:text-rose-400">
          <FileText className="w-5 h-5" />
          <span className="text-xs font-bold uppercase tracking-wider">TWING BOX</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-neutral-950 dark:text-white">
          {lang === 'bn' ? 'ব্যবহারের শর্তাবলী (Terms of Service)' : 'Terms of Service'}
        </h1>
        <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
          {lang === 'bn' ? `সর্বশেষ হালনাগাদ: ${lastUpdated}` : `Last updated: ${lastUpdated}`} • {SITE_DOMAIN}
        </p>
      </header>

      <div className="space-y-4">
        {sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 sm:p-6 space-y-3"
          >
            <h2 className="text-base sm:text-lg font-bold text-neutral-950 dark:text-white">
              {section.title}
            </h2>
            {section.paragraphs.map((p, idx) => (
              <p key={idx} className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                {p}
              </p>
            ))}
            {section.bullets && section.bullets.length > 0 && (
              <ul className="list-disc pl-5 space-y-1.5 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                {section.bullets.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      <footer className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-sm text-neutral-700 dark:text-neutral-300">
          <Mail className="w-4 h-4 text-rose-500 shrink-0" />
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="font-semibold text-neutral-900 dark:text-white hover:underline"
          >
            {CONTACT_EMAIL}
          </a>
        </div>
        <span className="text-xs text-neutral-500 dark:text-neutral-400">
          © {new Date().getFullYear()} TWING BOX
        </span>
      </footer>
    </div>
  );
};
