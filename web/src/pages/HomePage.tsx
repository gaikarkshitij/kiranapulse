import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpenCheck,
  Bot,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cloud,
  Contrast,
  Download,
  ExternalLink,
  FileSpreadsheet,
  HardDrive,
  HeartHandshake,
  Laptop,
  MessageSquareHeart,
  Monitor,
  Printer,
  QrCode,
  Receipt,
  Scale,
  ShieldCheck,
  ShoppingCart,
  Store,
  Type,
  Users,
  Zap,
} from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { BorderBeam } from '@/components/magicui/border-beam';
import { NumberTicker } from '@/components/magicui/number-ticker';
import { OPERATE_EASE } from '@/components/motion/MotionPrimitives';
import { getInitials } from '@/lib/avatar';
import type { KiranaStoreAccount } from '@/lib/storeAccounts';
import {
  HOME_COPY,
  HOME_LANG_OPTIONS,
  readStoredHomeLang,
  storeHomeLang,
  type FeatureKey,
  type HomeLang,
} from '@/pages/homeCopy';

interface HomePageProps {
  firebaseUser: User | null;
  stores: KiranaStoreAccount[];
  activeStoreName?: string;
  onEnterDemo: () => void;
  onEnterPortal: () => void;
  onOpenSignIn: (mode?: 'accounts' | 'create') => void;
  onOpenDocs: () => void;
  /** Keeps the in-app language in sync with the language picked on the homepage. */
  onLanguageChange?: (lang: HomeLang) => void;
  largeFont: boolean;
  onToggleLargeFont: () => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
}

const REPO_URL = 'https://github.com/gaikarkshitij/kiranapulse';

const GoogleIcon: React.FC = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c6.9 0 9.1-4.8 9.1-7.3 0-.5-.1-.9-.1-1.3H12z"
    />
  </svg>
);

const FEATURE_ORDER: { key: FeatureKey; icon: React.ReactNode; tone: string }[] = [
  { key: 'billing', icon: <ShoppingCart size={20} />, tone: '#B42318' },
  { key: 'udhaar', icon: <Users size={20} />, tone: '#027A48' },
  { key: 'gstUpi', icon: <Receipt size={20} />, tone: '#175CD3' },
  { key: 'reminders', icon: <MessageSquareHeart size={20} />, tone: '#6941C6' },
  { key: 'accountant', icon: <Bot size={20} />, tone: '#026AA2' },
  { key: 'control', icon: <ShieldCheck size={20} />, tone: '#B54708' },
];

const STRIP_ICONS = [
  <QrCode key="qr" size={18} aria-hidden="true" />,
  <Printer key="printer" size={18} aria-hidden="true" />,
  <Scale key="scale" size={18} aria-hidden="true" />,
  <FileSpreadsheet key="gst" size={18} aria-hidden="true" />,
];

const DATA_ICONS = [
  <Cloud key="cloud" size={20} aria-hidden="true" />,
  <HardDrive key="pc" size={20} aria-hidden="true" />,
  <Download key="backup" size={20} aria-hidden="true" />,
  <HeartHandshake key="respect" size={20} aria-hidden="true" />,
];

function scrollToSection(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  target.focus({ preventScroll: true });
}

/** Renders "Yes"/"No" cells with an icon + text so meaning never depends on colour alone. */
function CompareCell({ value, highlight }: { value: string; highlight?: boolean }) {
  const lower = value.toLowerCase();
  const isYes = /^(yes|haan|हाँ)/.test(lower);
  const isNo = /^(no|nahi|नहीं)$/.test(lower);
  return (
    <td className={highlight ? 'portal-compare-kp' : undefined}>
      <span className="row-flex" style={{ gap: 6 }}>
        {isYes ? (
          <CheckCircle2 size={15} aria-hidden="true" className="shrink-0 text-[#027A48]" />
        ) : isNo ? (
          <span aria-hidden="true" className="portal-compare-dash">—</span>
        ) : null}
        <span>{value}</span>
      </span>
    </td>
  );
}

export const HomePage: React.FC<HomePageProps> = ({
  firebaseUser,
  stores,
  activeStoreName,
  onEnterDemo,
  onEnterPortal,
  onOpenSignIn,
  onOpenDocs,
  onLanguageChange,
  largeFont,
  onToggleLargeFont,
  highContrast,
  onToggleHighContrast,
}) => {
  const [lang, setLang] = useState<HomeLang>(readStoredHomeLang);
  const c = HOME_COPY[lang];

  useEffect(() => {
    const htmlLang = HOME_LANG_OPTIONS.find((o) => o.value === lang)?.htmlLang || 'en';
    document.documentElement.lang = htmlLang;
  }, [lang]);

  // FAQ structured data built from the exact FAQ text shown on the page.
  useEffect(() => {
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.id = 'kp-faq-jsonld';
    script.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: c.faq.items.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
    });
    document.getElementById('kp-faq-jsonld')?.remove();
    document.head.appendChild(script);
    return () => script.remove();
  }, [c]);

  const changeLang = (next: HomeLang) => {
    setLang(next);
    storeHomeLang(next);
    onLanguageChange?.(next);
  };

  const hasStores = stores.length > 0;
  const secondaryLabel = firebaseUser
    ? hasStores
      ? c.hero.secondaryCtaSignedIn
      : c.hero.secondaryCtaSignedInNoStore
    : c.hero.secondaryCta;
  const onSecondary = firebaseUser && hasStores ? onEnterPortal : () => onOpenSignIn('create');

  const navLinks: { id: string; label: string }[] = [
    { id: 'features', label: c.nav.features },
    { id: 'pricing', label: c.nav.pricing },
    { id: 'faq', label: c.nav.faq },
  ];

  return (
    <div className="portal-root">
      <a href="#main-content" className="skip-link" onClick={(e) => scrollToSection(e, 'main-content')}>
        {c.skipToContent}
      </a>

      {/* Top navigation */}
      <header className="portal-navbar">
        <div className="portal-container portal-nav-inner">
          <a
            href="#main-content"
            className="row-flex portal-brand-link"
            style={{ gap: 10 }}
            onClick={(e) => scrollToSection(e, 'main-content')}
            aria-label="KiranaPulse home"
          >
            <span className="brand-mark" aria-hidden="true">
              <BookOpenCheck size={18} strokeWidth={2.4} />
            </span>
            <span>
              <span className="portal-brand-name">KiranaPulse</span>
              <span className="portal-brand-tagline">{c.tagline}</span>
            </span>
          </a>

          <nav className="portal-nav-links" aria-label="Main">
            {navLinks.map((l) => (
              <a key={l.id} href={`#${l.id}`} className="portal-nav-link" onClick={(e) => scrollToSection(e, l.id)}>
                {l.label}
              </a>
            ))}
            <button type="button" className="portal-nav-link portal-nav-link-btn" onClick={onOpenDocs}>
              {c.nav.help}
            </button>
          </nav>

          <div className="row-flex portal-nav-controls" style={{ gap: 8, flexWrap: 'wrap' }}>
            <div className="row-flex portal-pref-slot" style={{ gap: 8 }}>
            <div className="portal-lang-switch" role="group" aria-label={c.a11y.language}>
              {HOME_LANG_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  lang={o.htmlLang}
                  className="portal-lang-btn"
                  aria-pressed={lang === o.value}
                  onClick={() => changeLang(o.value)}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="portal-a11y-btn"
              aria-pressed={largeFont}
              onClick={onToggleLargeFont}
              title={c.a11y.largeText}
            >
              <Type size={15} aria-hidden="true" />
              <span className="sr-only">{c.a11y.largeText}</span>
              <span aria-hidden="true">A+</span>
            </button>
            <button
              type="button"
              className="portal-a11y-btn"
              aria-pressed={highContrast}
              onClick={onToggleHighContrast}
              title={c.a11y.highContrast}
            >
              <Contrast size={15} aria-hidden="true" />
              <span className="sr-only">{c.a11y.highContrast}</span>
            </button>
            </div>

            <div className="row-flex portal-account-slot" style={{ gap: 8 }}>
            {firebaseUser ? (
              <>
                <button
                  type="button"
                  id="portal-btn-account"
                  className="portal-user-chip"
                  onClick={() => onOpenSignIn('accounts')}
                  title="Switch shop or manage Google account"
                >
                  {firebaseUser.photoURL ? (
                    <img
                      src={firebaseUser.photoURL}
                      alt=""
                      className="portal-user-avatar"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="portal-user-initials" aria-hidden="true">
                      {getInitials(firebaseUser.displayName || firebaseUser.email || 'KP')}
                    </span>
                  )}
                  <span className="truncate max-w-[120px]">
                    {firebaseUser.displayName?.split(' ')[0] || 'Account'}
                  </span>
                </button>
                {hasStores && (
                  <GlassButton
                    id="portal-btn-open-app"
                    size="md"
                    material="tinted"
                    className="bg-[#B42318] text-white"
                    icon={<ArrowRight />}
                    iconPosition="end"
                    onClick={onEnterPortal}
                  >
                    {c.nav.openMyShop}
                  </GlassButton>
                )}
              </>
            ) : (
              <GlassButton
                id="portal-btn-google-signin"
                size="md"
                material="tinted"
                className="bg-[#0F1A2E] text-white"
                onClick={() => onOpenSignIn('accounts')}
              >
                <span className="row-flex" style={{ gap: 7 }}>
                  <GoogleIcon />
                  {c.nav.signIn}
                </span>
              </GlassButton>
            )}
            </div>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} lang={HOME_LANG_OPTIONS.find((o) => o.value === lang)?.htmlLang}>
        {/* Hero */}
        <section className="portal-hero" aria-labelledby="hero-title">
          <div className="portal-container portal-hero-grid">
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={OPERATE_EASE}>
              <p className="portal-eyebrow">
                <Store size={14} aria-hidden="true" />
                <span>{c.hero.eyebrow}</span>
              </p>

              <h1 id="hero-title" className="portal-h1">
                {c.hero.h1Lead} <span className="portal-h1-accent">{c.hero.h1Accent}</span>
              </h1>

              <p className="portal-lead">{c.hero.lead}</p>

              {firebaseUser && (
                <p className="portal-welcome-strip">
                  <CheckCircle2 size={16} className="text-[#027A48] shrink-0" aria-hidden="true" />
                  <span>
                    {c.hero.signedInAs} <strong>{firebaseUser.displayName || firebaseUser.email}</strong>
                    {' · '}
                    {hasStores
                      ? c.hero.storesReady(stores.length, activeStoreName || stores[0].name)
                      : c.hero.noStoreYet}
                  </span>
                </p>
              )}

              <div className="row-flex" style={{ gap: 12, marginTop: 24, flexWrap: 'wrap' }}>
                <GlassButton
                  id="hero-btn-live-demo"
                  size="lg"
                  material="tinted"
                  className="bg-[#B42318] text-white"
                  icon={<Zap />}
                  iconPosition="start"
                  onClick={onEnterDemo}
                >
                  {c.hero.primaryCta}
                </GlassButton>

                <GlassButton
                  id="hero-btn-create-account"
                  size="lg"
                  material="clear"
                  onClick={onSecondary}
                >
                  <span className="row-flex" style={{ gap: 8 }}>
                    {firebaseUser ? <Store size={16} aria-hidden="true" /> : <GoogleIcon />}
                    {secondaryLabel}
                  </span>
                </GlassButton>
              </div>

              <button type="button" className="portal-text-link" onClick={onOpenDocs} id="hero-link-docs">
                {c.hero.helpLink} <ArrowRight size={15} aria-hidden="true" />
              </button>

              <ul className="portal-micro-trust">
                {c.hero.trust.map((item) => (
                  <li key={item}>
                    <CheckCircle2 size={15} aria-hidden="true" /> {item}
                  </li>
                ))}
              </ul>
            </motion.div>

            {/* Sample shop preview — clearly labelled as example data */}
            <motion.figure
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...OPERATE_EASE, delay: 0.06 }}
              className="portal-preview-shell relative overflow-hidden"
              aria-label={c.preview.sampleNote}
            >
              <BorderBeam size={130} duration={7} colorFrom="#175CD3" colorTo="#D92D20" borderWidth={2} />
              <div className="portal-preview-chrome">
                <div className="row-flex" style={{ gap: 6 }}>
                  <span className="portal-dot" style={{ background: '#F04438' }} aria-hidden="true" />
                  <span className="portal-dot" style={{ background: '#F79009' }} aria-hidden="true" />
                  <span className="portal-dot" style={{ background: '#12B76A' }} aria-hidden="true" />
                  <span className="portal-chrome-url mono">kiranapulse.cloud.run</span>
                </div>
                <span className="badge badge-amber">{c.preview.sampleBadge}</span>
              </div>

              <div className="portal-preview-body">
                <div className="portal-preview-kpi-row">
                  <div className="portal-preview-kpi">
                    <div className="stat-label">{c.preview.todaySales}</div>
                    <div className="portal-preview-num text-[#175CD3]">
                      <NumberTicker value={12480} prefix="₹" />
                    </div>
                    <div className="stat-sub">{c.preview.todaySalesSub}</div>
                  </div>
                  <div className="portal-preview-kpi">
                    <div className="stat-label">{c.preview.udhaarDue}</div>
                    <div className="portal-preview-num text-[#B42318]">
                      <NumberTicker value={18400} prefix="₹" />
                    </div>
                    <div className="stat-sub">{c.preview.udhaarDueSub}</div>
                  </div>
                </div>

                <div className="portal-preview-receipt">
                  <div className="row-flex justify-between" style={{ marginBottom: 6 }}>
                    <strong style={{ color: '#0F1A2E' }}>{c.preview.billTitle}</strong>
                    <span className="badge badge-accent">{c.preview.billBadge}</span>
                  </div>
                  {c.preview.lines.map((line) => (
                    <div key={line.name} className="portal-preview-line">
                      <span>{line.name}</span>
                      <span className="mono font-semibold">{line.amount}</span>
                    </div>
                  ))}
                  <div className="portal-preview-total">
                    <span>{c.preview.total}</span>
                    <span className="mono">₹789.00</span>
                  </div>
                </div>

                <div className="portal-preview-ai">
                  <div className="row-flex" style={{ gap: 6, marginBottom: 6 }}>
                    <Bot size={16} className="text-[#93C5FD]" aria-hidden="true" />
                    <strong style={{ color: '#FFFFFF' }}>{c.preview.askTitle}</strong>
                  </div>
                  <p className="portal-preview-ai-q">{c.preview.askQuestion}</p>
                  <p className="portal-preview-ai-a">{c.preview.askAnswer}</p>
                </div>
              </div>
              <figcaption className="portal-preview-caption">{c.preview.sampleNote}</figcaption>
            </motion.figure>
          </div>
        </section>

        {/* What works with what */}
        <section className="portal-compat-strip" aria-label="Works with">
          <ul className="portal-container portal-compat-grid">
            {c.strip.map((text, i) => (
              <li key={text} className="portal-compat-item">
                {STRIP_ICONS[i]}
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Windows & Mac app — coming soon (no date promised) */}
        <section className="portal-desktop-soon" aria-labelledby="desktop-soon-title">
          <div className="portal-container">
            <div className="surface surface-pad portal-desktop-card">
              <div className="portal-desktop-icon" aria-hidden="true">
                <Laptop size={26} />
              </div>
              <div className="portal-desktop-body">
                <span className="badge badge-blue">
                  <Clock size={13} aria-hidden="true" /> {c.desktop.badge}
                </span>
                <h2 id="desktop-soon-title" className="portal-h3 portal-desktop-title">
                  {c.desktop.title}
                </h2>
                <p className="portal-body">{c.desktop.desc}</p>
                <ul className="portal-desktop-platforms">
                  {c.desktop.platforms.map((pf) => (
                    <li key={pf}>
                      <Monitor size={14} aria-hidden="true" />
                      <span>{pf}</span>
                    </li>
                  ))}
                </ul>
                <p className="portal-note" style={{ marginTop: 8 }}>{c.desktop.note}</p>
              </div>
              <a
                className="portal-desktop-link"
                href={`${REPO_URL}/releases`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {c.desktop.cta} <ExternalLink size={14} aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" tabIndex={-1} className="portal-section" aria-labelledby="features-title">
          <div className="portal-container">
            <div className="portal-section-head">
              <span className="badge badge-accent">{c.features.badge}</span>
              <h2 id="features-title" className="portal-h2">{c.features.h2}</h2>
              <p className="portal-sub">{c.features.sub}</p>
            </div>

            <div className="portal-feature-grid">
              {FEATURE_ORDER.map((f) => {
                const item = c.features.items[f.key];
                return (
                  <GlassCard key={f.key} className="rounded-2xl border border-slate-200/80 p-5" tint={0.86}>
                    <div className="portal-feature-icon" style={{ background: `${f.tone}14`, color: f.tone }} aria-hidden="true">
                      {f.icon}
                    </div>
                    <h3 className="portal-h3">{item.title}</h3>
                    <p className="portal-body">{item.desc}</p>
                  </GlassCard>
                );
              })}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" tabIndex={-1} className="portal-section portal-section-tinted" aria-labelledby="how-title">
          <div className="portal-container">
            <div className="portal-section-head">
              <span className="badge badge-green">{c.how.badge}</span>
              <h2 id="how-title" className="portal-h2">{c.how.h2}</h2>
            </div>
            <ol className="grid-3 portal-steps" style={{ gap: 18 }}>
              {c.how.steps.map((step, i) => (
                <li key={step.title} className="surface surface-pad">
                  <div className="portal-step-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</div>
                  <h3 className="portal-h3">{step.title}</h3>
                  <p className="portal-body">{step.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Where your data is kept */}
        <section id="your-data" tabIndex={-1} className="portal-section" aria-labelledby="data-title">
          <div className="portal-container">
            <div className="portal-section-head">
              <span className="badge badge-blue">{c.data.badge}</span>
              <h2 id="data-title" className="portal-h2">{c.data.h2}</h2>
              <p className="portal-sub">{c.data.sub}</p>
            </div>
            <div className="portal-data-grid">
              {c.data.points.map((point, i) => (
                <div key={point.title} className="surface surface-pad portal-data-card">
                  <div className="portal-data-icon">{DATA_ICONS[i]}</div>
                  <div>
                    <h3 className="portal-h3" style={{ marginTop: 0 }}>{point.title}</h3>
                    <p className="portal-body">{point.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" tabIndex={-1} className="portal-section portal-section-tinted" aria-labelledby="pricing-title">
          <div className="portal-container">
            <div className="portal-section-head">
              <span className="badge badge-green">{c.pricing.badge}</span>
              <h2 id="pricing-title" className="portal-h2">{c.pricing.h2}</h2>
              <p className="portal-sub">{c.pricing.sub}</p>
            </div>
            <div className="grid-3" style={{ gap: 18 }}>
              {c.pricing.plans.map((plan, i) => {
                const onClick = i === 0 ? onEnterDemo : i === 1 ? onSecondary : onOpenDocs;
                return (
                  <div key={plan.name} className={`surface surface-pad portal-plan${i === 1 ? ' portal-plan-featured' : ''}`}>
                    <h3 className="portal-h3" style={{ marginTop: 0 }}>{plan.name}</h3>
                    <p className="portal-plan-price">{plan.price}</p>
                    <p className="portal-body" style={{ fontWeight: 600 }}>{plan.who}</p>
                    <ul className="portal-plan-list">
                      {plan.points.map((pt) => (
                        <li key={pt}>
                          {pt.includes('Mac') ? (
                            <Clock size={15} aria-hidden="true" className="shrink-0 text-[#1D4ED8]" />
                          ) : (
                            <CheckCircle2 size={15} aria-hidden="true" className="shrink-0 text-[#027A48]" />
                          )}
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                    <GlassButton
                      size="md"
                      material={i === 1 ? 'tinted' : 'clear'}
                      className={i === 1 ? 'bg-[#0F1A2E] text-white' : undefined}
                      onClick={onClick}
                    >
                      {plan.cta}
                    </GlassButton>
                  </div>
                );
              })}
            </div>
            <p className="portal-note">{c.pricing.note}</p>
          </div>
        </section>

        {/* Comparison */}
        <section id="compare" tabIndex={-1} className="portal-section" aria-labelledby="compare-title">
          <div className="portal-container">
            <div className="portal-section-head">
              <span className="badge badge-blue">{c.compare.badge}</span>
              <h2 id="compare-title" className="portal-h2">{c.compare.h2}</h2>
            </div>
            <div className="surface" style={{ overflowX: 'auto' }}>
              <table className="table-compact portal-compare-table">
                <caption className="sr-only">{c.compare.h2}</caption>
                <thead>
                  <tr>
                    {c.compare.headers.map((h, i) => (
                      <th key={`${h}-${i}`} scope="col" className={i === 1 ? 'portal-compare-kp' : undefined}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {c.compare.rows.map((row) => (
                    <tr key={row[0]}>
                      <th scope="row">{row[0]}</th>
                      <CompareCell value={row[1]} highlight />
                      <CompareCell value={row[2]} />
                      <CompareCell value={row[3]} />
                      <CompareCell value={row[4]} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="portal-note">{c.compare.note}</p>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" tabIndex={-1} className="portal-section portal-section-tinted" aria-labelledby="faq-title">
          <div className="portal-container">
            <div className="portal-section-head">
              <span className="badge badge-accent">{c.faq.badge}</span>
              <h2 id="faq-title" className="portal-h2">{c.faq.h2}</h2>
            </div>
            <div className="portal-faq-list">
              {c.faq.items.map((item) => (
                <details key={item.q} className="portal-faq-item">
                  <summary>
                    <span>{item.q}</span>
                    <ChevronDown size={18} aria-hidden="true" className="portal-faq-chevron" />
                  </summary>
                  <p className="portal-body">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Final call to action */}
        <section className="portal-section" aria-labelledby="final-cta-title">
          <div className="portal-container">
            <div className="portal-beta-card">
              <div>
                <h2 id="final-cta-title" className="portal-h2" style={{ marginTop: 0 }}>{c.finalCta.h2}</h2>
                <p className="portal-sub">{c.finalCta.sub}</p>
              </div>
              <div className="row-flex" style={{ gap: 10, flexShrink: 0, flexWrap: 'wrap' }}>
                <GlassButton
                  size="lg"
                  material="tinted"
                  className="bg-[#B42318] text-white"
                  icon={<Zap />}
                  iconPosition="start"
                  onClick={onEnterDemo}
                >
                  {c.hero.primaryCta}
                </GlassButton>
                <GlassButton size="lg" material="clear" onClick={onSecondary}>
                  {secondaryLabel}
                </GlassButton>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="portal-footer">
        <div className="portal-container portal-footer-grid">
          <div className="portal-footer-about">
            <div className="row-flex" style={{ gap: 8, marginBottom: 8 }}>
              <BookOpenCheck size={18} className="text-[#B42318]" aria-hidden="true" />
              <strong>KiranaPulse</strong>
            </div>
            <p className="portal-body">{c.footer.about}</p>
          </div>

          <nav aria-label={c.footer.product}>
            <h2 className="portal-footer-head">{c.footer.product}</h2>
            <ul className="portal-footer-list">
              <li><button type="button" className="portal-footer-link" onClick={onEnterDemo}>{c.footer.links.demo}</button></li>
              <li><a className="portal-footer-link" href="#features" onClick={(e) => scrollToSection(e, 'features')}>{c.footer.links.features}</a></li>
              <li><a className="portal-footer-link" href="#pricing" onClick={(e) => scrollToSection(e, 'pricing')}>{c.footer.links.pricing}</a></li>
              <li><a className="portal-footer-link" href="#faq" onClick={(e) => scrollToSection(e, 'faq')}>{c.footer.links.faq}</a></li>
            </ul>
          </nav>

          <nav aria-label={c.footer.help}>
            <h2 className="portal-footer-head">{c.footer.help}</h2>
            <ul className="portal-footer-list">
              <li><button type="button" className="portal-footer-link" onClick={onOpenDocs}>{c.footer.links.guide}</button></li>
              <li>
                <a className="portal-footer-link" href={`${REPO_URL}/issues`} target="_blank" rel="noopener noreferrer">
                  {c.footer.links.support} <ExternalLink size={12} aria-hidden="true" />
                </a>
              </li>
              <li>
                <a className="portal-footer-link" href={`${REPO_URL}/commits/main`} target="_blank" rel="noopener noreferrer">
                  {c.footer.links.changelog} <ExternalLink size={12} aria-hidden="true" />
                </a>
              </li>
            </ul>
          </nav>

          <nav aria-label={c.footer.trust}>
            <h2 className="portal-footer-head">{c.footer.trust}</h2>
            <ul className="portal-footer-list">
              <li><a className="portal-footer-link" href="#your-data" onClick={(e) => scrollToSection(e, 'your-data')}>{c.footer.links.yourData}</a></li>
              <li>
                <a className="portal-footer-link" href={`${REPO_URL}/blob/main/LICENSE`} target="_blank" rel="noopener noreferrer">
                  {c.footer.links.license} <ExternalLink size={12} aria-hidden="true" />
                </a>
              </li>
              <li>
                <a className="portal-footer-link" href={REPO_URL} target="_blank" rel="noopener noreferrer">
                  {c.footer.links.sourceCode} <ExternalLink size={12} aria-hidden="true" />
                </a>
              </li>
            </ul>
          </nav>
        </div>
        <div className="portal-container portal-footer-bottom">
          <span>© 2026 KiranaPulse · {c.footer.madeFor}</span>
          <span>MIT</span>
        </div>
      </footer>
    </div>
  );
};
