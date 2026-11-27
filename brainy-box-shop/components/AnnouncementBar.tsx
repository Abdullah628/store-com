import { loadPageContent } from '@/lib/pageContent';
import { currentLang } from '@/lib/locale';

/**
 * Top-of-page announcement bar — an infinite horizontal ticker. Messages
 * scroll right-to-left in a seamless loop, separated by a dot, and pause
 * when the shopper hovers (so they can read). Dark band with soft fade-out
 * edges for a polished look.
 *
 * Content is merchant-editable from the portal (the `header` page's
 * `announcement.items` repeater, with separate EN / বাংলা variants). Falls
 * back to the single `announcement.text` when no ticker messages are
 * configured, so the bar never goes blank. The DEFAULT 7 messages ship in
 * both languages — the right set is picked by the active store language.
 *
 * The marquee reuses the shared `bb-marquee` keyframe (translateX 0 → -50%),
 * so we render the message set TWICE — the loop repeats seamlessly at the
 * halfway point with no visible jump.
 */

// 7 default trust/safety messages — English + Bangla. Shown until the
// merchant edits them in the portal. Same order in both so a partial edit
// still lines up.
const DEFAULT_TICKER_EN = [
  { text: '🌿 100% natural wooden toys — safe for your child' },
  { text: '🎁 Get ৳50 off your first order' },
  { text: '🚚 Fast, free delivery across Bangladesh' },
  { text: '🧬 Toxin-free · BPA-free · Child-safe certified' },
  { text: '💬 Customer support experts, here to help' },
  { text: '🪵 Handcrafted wood — durable and long-lasting' },
  { text: '👩‍⚕️ Recommended by child development experts' },
];
const DEFAULT_TICKER_BN = [
  { text: '🌿 ১০০% প্রাকৃতিক কাঠের খেলনা — শিশুর জন্য নিরাপদ' },
  { text: '🎁 প্রথম অর্ডারে ৳৫০ ছাড় নিন' },
  { text: '🚚 সারা বাংলাদেশে দ্রুত, ফ্রি ডেলিভারি' },
  { text: '🧬 বিষমুক্ত · BPA-মুক্ত · শিশু-নিরাপদ সার্টিফায়েড' },
  { text: '💬 সহায়তার জন্য প্রস্তুত আমাদের কাস্টমার সাপোর্ট টিম' },
  { text: '🪵 হাতে বানানো কাঠ — টেকসই ও দীর্ঘস্থায়ী' },
  { text: '👩‍⚕️ শিশু বিকাশ বিশেষজ্ঞদের দ্বারা সুপারিশকৃত' },
];

export default async function AnnouncementBar() {
  const lang = await currentLang();
  const defaultItems = lang === 'bn' ? DEFAULT_TICKER_BN : DEFAULT_TICKER_EN;

  const { sections } = await loadPageContent('header', {
    announcement: {
      items: defaultItems as { text?: string }[],
      text:
        lang === 'bn'
          ? 'আপনার প্রথম বক্সে ৪০% ছাড় — চেকআউটে স্বয়ংক্রিয়ভাবে প্রযোজ্য! সীমিত সময়ের অফার।'
          : "40% off your first box — automatically applied at checkout! Limited time, don't miss it.",
    },
  });

  // Build the message list: the repeater items, or the single fallback text.
  const items = (sections.announcement.items || [])
    .map((i) => String(i?.text || '').trim())
    .filter(Boolean);
  const fallback = String(sections.announcement.text || '').trim();
  const messages = items.length ? items : fallback ? [fallback] : [];
  if (messages.length === 0) return null;

  // One "set" = all messages with a dot separator between them. We render
  // the set twice for the seamless -50% loop.
  const oneSet = (keyPrefix: string) =>
    messages.map((msg, i) => (
      <span key={`${keyPrefix}-${i}`} className="flex items-center">
        <span className="px-1">{msg}</span>
        <span className="mx-5 text-[11px] text-white/35" aria-hidden>
          •
        </span>
      </span>
    ));

  return (
    <div className="relative flex h-9 items-center overflow-hidden bg-ink-900 text-white">
      {/* Soft fade-out edges. */}
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-14 bg-gradient-to-r from-ink-900 to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-14 bg-gradient-to-l from-ink-900 to-transparent" />

      <div className="w-full overflow-hidden">
        <div className="bb-marquee flex w-max items-center whitespace-nowrap text-xs">
          {/* Set 1 + Set 2 — identical, for the seamless loop. */}
          {oneSet('a')}
          {oneSet('b')}
        </div>
      </div>
    </div>
  );
}
