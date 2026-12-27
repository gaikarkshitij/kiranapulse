import React from 'react';
import type { User } from 'firebase/auth';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  BookOpenCheck,
  Bot,
  CheckCircle2,
  Cloud,
  ExternalLink,
  FileSpreadsheet,
  MessageSquareHeart,
  Printer,
  QrCode,
  Receipt,
  Scale,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Store,
  Users,
  Zap,
} from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import { BorderBeam } from '@/components/magicui/border-beam';
import { NumberTicker } from '@/components/magicui/number-ticker';
import { OPERATE_EASE } from '@/components/motion/MotionPrimitives';
import { getInitials } from '@/lib/avatar';
import type { KiranaStoreAccount } from '@/lib/storeAccounts';

interface HomePageProps {
  firebaseUser: User | null;
  stores: KiranaStoreAccount[];
  activeStoreName?: string;
  onEnterDemo: () => void;
  onEnterPortal: () => void;
  onOpenSignIn: (mode?: 'accounts' | 'create') => void;
  onOpenDocs: () => void;
}

const GoogleIcon: React.FC = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c6.9 0 9.1-4.8 9.1-7.3 0-.5-.1-.9-.1-1.3H12z"
    />
  </svg>
);

const FEATURES = [
  {
    icon: <ShoppingCart size={20} />,
    tone: '#D92D20',
    title: 'Sub-30s Counter POS & Loose Billing',
    desc: 'Hinglish & Hindi search ("chini", "चीनी", "sarson tel"), ₹50 loose amount billing, USB barcode burst capture, RS-232 weighing scale, multi-MRP picker, and F9 parked bills.',
  },
  {
    icon: <Receipt size={20} />,
    tone: '#175CD3',
    title: 'GST 2.0 Invoices & 58mm/80mm Receipts',
    desc: 'Instant thermal receipt preview, ESC/POS raw print export, A4 GST tax invoices, WhatsApp digital bills, and Sales Returns / Credit Notes with automatic stock reversal.',
  },
  {
    icon: <Users size={20} />,
    tone: '#039855',
    title: 'Khatabook-Style Udhaar Bahi-Khata',
    desc: 'Track household credit limits, 0-15 / 16-30 / 30+ day aging buckets, Owner PIN credit overrides, split Cash + UPI + Udhaar checkout, and one-tap UPI QR collection.',
  },
  {
    icon: <MessageSquareHeart size={20} />,
    tone: '#7A5AF8',
    title: 'Replenishment Queue & Holdout Lift Lab',
    desc: 'Predicts when regular families run low on atta, rice, sugar, or oil. Deterministic 15% SHA-256 holdout proves real incremental ₹/mo revenue lift from WhatsApp nudges.',
  },
  {
    icon: <Bot size={20} />,
    tone: '#0284C7',
    title: 'Digital Accountant AI (Cloud Gemma + Local)',
    desc: 'Ask about overdue udhaar, daily hisaab, or 14-day supplier reorders in Hinglish/Hindi. Supports zero-download Cloud Gemma API on web plus offline Gemma 4 E2B on desktop.',
  },
  {
    icon: <ShieldCheck size={20} />,
    tone: '#DC6803',
    title: 'DPDP Act Compliance & Multi-Store Accounts',
    desc: 'Sign in with Google to run isolated Kirana stores, enforce Owner vs. Helper PINs, log versioned customer consent, honor "STOP" opt-outs, and export AES-256-GCM backups.',
  },
];

const COMPARISON_ROWS = [
  {
    capability: '100% Open Source (MIT) · ₹0 Monthly SaaS Lock-in',
    kp: 'Yes — Free & MIT',
    khata: 'Freemium / Paid',
    bill: 'Paid plans for POS',
    phonepe: 'Payments-focused',
  },
  {
    capability: 'Sub-30s Loose Weight + ₹ Amount Kirana POS',
    kp: 'Built-in (F8 Scale + ₹50)',
    khata: 'Basic billing',
    bill: 'Desktop / POS tier',
    phonepe: 'POS hardware only',
  },
  {
    capability: 'Zero-Fee Dynamic UPI QR (GPay / PhonePe / Paytm)',
    kp: 'Built-in (0% fee)',
    khata: 'Built-in',
    bill: 'Built-in',
    phonepe: 'Built-in + Soundbox',
  },
  {
    capability: 'GST 2.0 Slabs (Unregistered / Comp / Regular) + Tally XML',
    kp: 'GSTR-1 + Tally XML',
    khata: 'Limited GST',
    bill: 'Full GST',
    phonepe: 'Settlements only',
  },
  {
    capability: 'Holdout-Measured WhatsApp Replenishment Engine',
    kp: '15% SHA-256 Holdout Lab',
    khata: 'Manual reminders',
    bill: 'Manual reminders',
    phonepe: 'Not included',
  },
  {
    capability: 'AI Digital Accountant (Cloud Gemma + Offline Gemma 4 E2B)',
    kp: 'Cloud + Local + WebGPU',
    khata: 'Not included',
    bill: 'Not included',
    phonepe: 'Not included',
  },
  {
    capability: 'Run in Browser Portal OR 100% Offline on Shop PC',
    kp: 'Both (Web + ./start.sh)',
    khata: 'Cloud mobile/web',
    bill: 'Cloud + Windows',
    phonepe: 'Cloud mobile/web',
  },
];

export const HomePage: React.FC<HomePageProps> = ({
  firebaseUser,
  stores,
  activeStoreName,
  onEnterDemo,
  onEnterPortal,
  onOpenSignIn,
  onOpenDocs,
}) => {
  return (
    <div className="portal-root">
      {/* Top Web Portal Navigation Bar */}
      <header className="portal-navbar">
        <div className="portal-container portal-nav-inner">
          <div className="row-flex" style={{ gap: 10 }}>
            <div className="brand-mark" aria-hidden="true">
              <BookOpenCheck size={18} strokeWidth={2.4} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '1.02rem', color: '#0F1A2E', lineHeight: 1.1 }}>
                KiranaPulse
              </div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                Open-Source Kirana Web Portal · v4.0
              </div>
            </div>
            <span className="badge badge-green" style={{ marginLeft: 4 }}>
              Early Access · First 100 Stores
            </span>
          </div>

          <nav className="portal-nav-links" aria-label="Portal Navigation">
            <a href="#features" className="portal-nav-link">Features</a>
            <a href="#how-it-works" className="portal-nav-link">How It Works</a>
            <a href="#compare" className="portal-nav-link">Compare</a>
            <button type="button" className="portal-nav-link portal-nav-link-btn" onClick={onOpenDocs}>
              <BookOpen size={14} /> Docs &amp; Guide
            </button>
            <a
              href="https://github.com/gaikarkshitij/kiranapulse"
              target="_blank"
              rel="noopener noreferrer"
              className="portal-nav-link"
            >
              GitHub <ExternalLink size={12} />
            </a>
          </nav>

          {/* Top-Right Sign In & Portal Controls */}
          <div className="row-flex" style={{ gap: 8 }}>
            <GlassButton
              id="portal-btn-demo"
              size="md"
              material="clear"
              onClick={onEnterDemo}
            >
              Try Demo
            </GlassButton>

            {firebaseUser ? (
              <>
                <button
                  type="button"
                  id="portal-btn-account"
                  className="portal-user-chip"
                  onClick={() => onOpenSignIn('accounts')}
                  title="Switch store or manage Google account"
                >
                  {firebaseUser.photoURL ? (
                    <img
                      src={firebaseUser.photoURL}
                      alt={firebaseUser.displayName || 'Account'}
                      className="portal-user-avatar"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="portal-user-initials">
                      {getInitials(firebaseUser.displayName || firebaseUser.email || 'KP')}
                    </span>
                  )}
                  <span className="truncate max-w-[120px]">
                    {firebaseUser.displayName?.split(' ')[0] || 'Account'}
                  </span>
                </button>
                <GlassButton
                  id="portal-btn-open-app"
                  size="md"
                  material="tinted"
                  className="bg-[#D92D20] text-white"
                  icon={<ArrowRight />}
                  iconPosition="end"
                  onClick={onEnterPortal}
                >
                  Open Portal
                </GlassButton>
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
                  Sign In
                </span>
              </GlassButton>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="portal-hero">
        <div className="portal-container portal-hero-grid">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={OPERATE_EASE}
          >
            <div className="portal-eyebrow">
              <Sparkles size={13} />
              <span>Built for Indian Kirana Stores · Free Early Access (First 100 Stores) · MIT Open Source</span>
            </div>

            <h1 className="portal-h1">
              Sub-30s Kirana Billing,{' '}
              <span className="portal-h1-accent">Udhaar Bahi-Khata</span> &amp; AI Digital Accountant.
            </h1>

            <p className="portal-lead">
              Run your entire neighbourhood kirana counter directly from your browser at{' '}
              <strong>kiranapulse.cloud.run</strong> — or 100% offline on your shop PC. Print GST 2.0
              thermal receipts, accept zero-fee UPI QR (PhonePe / GPay / Paytm), track family Udhaar,
              send WhatsApp ration reminders, and chat with your Gemma AI Digital Accountant.
            </p>

            {firebaseUser && (
              <div className="portal-welcome-strip">
                <CheckCircle2 size={16} className="text-[#039855] shrink-0" />
                <span>
                  Signed in as <strong>{firebaseUser.displayName || firebaseUser.email}</strong>
                  {stores.length > 0
                    ? ` · ${stores.length} Kirana store${stores.length > 1 ? 's' : ''} ready (${activeStoreName || stores[0].name})`
                    : ' · Create your first Kirana store in 15 seconds'}
                </span>
              </div>
            )}

            <div className="row-flex" style={{ gap: 10, marginTop: 22 }}>
              {firebaseUser ? (
                <GlassButton
                  id="hero-btn-open-portal"
                  size="lg"
                  material="tinted"
                  className="bg-[#D92D20] text-white"
                  icon={<Store />}
                  iconPosition="start"
                  onClick={stores.length > 0 ? onEnterPortal : () => onOpenSignIn('create')}
                >
                  {stores.length > 0 ? 'Open My Kirana Store' : 'Create Your Kirana Store'}
                </GlassButton>
              ) : (
                <GlassButton
                  id="hero-btn-create-account"
                  size="lg"
                  material="tinted"
                  className="bg-[#D92D20] text-white"
                  onClick={() => onOpenSignIn('create')}
                >
                  <span className="row-flex" style={{ gap: 8 }}>
                    <GoogleIcon />
                    Create Free Kirana Store Account
                  </span>
                </GlassButton>
              )}

              <GlassButton
                id="hero-btn-live-demo"
                size="lg"
                material="clear"
                icon={<Zap />}
                iconPosition="start"
                onClick={onEnterDemo}
              >
                Launch Live Demo Store
              </GlassButton>

              <GlassButton
                id="hero-btn-docs"
                size="lg"
                material="clear"
                icon={<BookOpen />}
                iconPosition="start"
                onClick={onOpenDocs}
              >
                How It Works / Docs
              </GlassButton>
            </div>

            <div className="portal-micro-trust">
              <span><CheckCircle2 size={13} /> No credit card needed</span>
              <span><CheckCircle2 size={13} /> 46 Indian Kirana starter SKUs included</span>
              <span><CheckCircle2 size={13} /> Hinglish · हिन्दी · English</span>
            </div>
          </motion.div>

          {/* Right: Live Portal Preview Visual Card */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...OPERATE_EASE, delay: 0.06 }}
            className="portal-preview-shell relative overflow-hidden"
          >
            <BorderBeam size={130} duration={7} colorFrom="#175CD3" colorTo="#D92D20" borderWidth={2} />
            <div className="portal-preview-chrome">
              <div className="row-flex" style={{ gap: 6 }}>
                <span className="portal-dot" style={{ background: '#F04438' }} />
                <span className="portal-dot" style={{ background: '#F79009' }} />
                <span className="portal-dot" style={{ background: '#12B76A' }} />
                <span className="portal-chrome-url mono">https://kiranapulse.cloud.run</span>
              </div>
              <span className="badge badge-green">Live Portal</span>
            </div>

            <div className="portal-preview-body">
              <div className="portal-preview-kpi-row">
                <div className="portal-preview-kpi">
                  <div className="stat-label">Today&apos;s Counter Close</div>
                  <div className="portal-preview-num text-[#175CD3]">
                    <NumberTicker value={12480} prefix="₹" />
                  </div>
                  <div className="stat-sub">34 bills · Cash + UPI 0% fee</div>
                </div>
                <div className="portal-preview-kpi">
                  <div className="stat-label">Retained Lift (Holdout)</div>
                  <div className="portal-preview-num text-[#039855]">
                    +<NumberTicker value={18400} prefix="₹" />
                  </div>
                  <div className="stat-sub">/month · 15% SHA-256 holdout</div>
                </div>
              </div>

              <div className="portal-preview-receipt">
                <div className="row-flex justify-between" style={{ marginBottom: 6 }}>
                  <strong style={{ fontSize: '0.82rem', color: '#0F1A2E' }}>
                    Counter POS · 58mm Thermal Bill
                  </strong>
                  <span className="badge badge-accent">GST 2.0 READY</span>
                </div>
                <div className="portal-preview-line">
                  <span>Aashirvaad Chakki Atta 10kg × 1</span>
                  <span className="mono font-semibold">₹435.00</span>
                </div>
                <div className="portal-preview-line">
                  <span>Loose Sugar (₹50 quick-bill · 1.08 kg)</span>
                  <span className="mono font-semibold">₹50.00</span>
                </div>
                <div className="portal-preview-line">
                  <span>Fortune Kachi Ghani Mustard Oil 1L × 2</span>
                  <span className="mono font-semibold">₹304.00</span>
                </div>
                <div className="portal-preview-total">
                  <span>Total (incl. CGST + SGST)</span>
                  <span className="mono">₹789.00</span>
                </div>
              </div>

              <div className="portal-preview-ai">
                <div className="row-flex" style={{ gap: 6, marginBottom: 4 }}>
                  <Bot size={15} className="text-[#93C5FD]" />
                  <strong style={{ fontSize: '0.78rem', color: '#FFFFFF' }}>
                    Digital Accountant · Gemma AI
                  </strong>
                  <span className="portal-ai-pill">Cloud &amp; Local Ready</span>
                </div>
                <p style={{ margin: 0, fontSize: '0.78rem', color: '#E2E8F0', lineHeight: 1.45 }}>
                  &ldquo;3 families are due for 10kg Atta + Mustard Oil this week (est. ₹3,420). Sunita
                  Agarwal&apos;s ₹1,150 udhaar crossed 30 days — send polite UPI QR reminder?&rdquo;
                </p>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Hardware & UPI Compatibility Strip (inspired by PhonePe Business / Vyapar) */}
      <section className="portal-compat-strip">
        <div className="portal-container portal-compat-grid">
          <div className="portal-compat-item">
            <QrCode size={16} className="text-[#039855]" />
            <span>Works with GPay, PhonePe, Paytm &amp; BHIM (0% UPI fee)</span>
          </div>
          <div className="portal-compat-item">
            <Printer size={16} className="text-[#175CD3]" />
            <span>58mm &amp; 80mm Thermal + A4 GST Tax Invoices</span>
          </div>
          <div className="portal-compat-item">
            <Scale size={16} className="text-[#D92D20]" />
            <span>USB Barcode Scanners &amp; RS-232 Weighing Scales</span>
          </div>
          <div className="portal-compat-item">
            <FileSpreadsheet size={16} className="text-[#7A5AF8]" />
            <span>GSTR-1 JSON, CMP-08 &amp; Tally XML Ready</span>
          </div>
        </div>
      </section>

      {/* Feature Bento Grid */}
      <section id="features" className="portal-section">
        <div className="portal-container">
          <div className="portal-section-head">
            <span className="badge badge-accent">Everything a Modern Kirana Needs</span>
            <h2 className="portal-h2">Built for Counter Speed, Ledger Trust &amp; Repeat Sales</h2>
            <p className="portal-sub">
              Inspired by the clarity of Khatabook, GST power of Vyapar &amp; myBillBook, and QR speed of
              PhonePe Business — unified into one open-source portal with AI built in.
            </p>
          </div>

          <div className="portal-feature-grid">
            {FEATURES.map((f) => (
              <GlassCard key={f.title} className="rounded-2xl border border-slate-200/80 p-5" tint={0.86}>
                <div
                  className="portal-feature-icon"
                  style={{ background: `${f.tone}15`, color: f.tone }}
                >
                  {f.icon}
                </div>
                <h3 style={{ margin: '12px 0 6px', fontSize: '1rem', color: '#0F1A2E' }}>{f.title}</h3>
                <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  {f.desc}
                </p>
              </GlassCard>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works (3 Steps) */}
      <section id="how-it-works" className="portal-section portal-section-tinted">
        <div className="portal-container">
          <div className="portal-section-head">
            <span className="badge badge-green">Start Billing in Under 60 Seconds</span>
            <h2 className="portal-h2">How the KiranaPulse Web Portal Works</h2>
          </div>

          <div className="grid-3" style={{ gap: 18 }}>
            <div className="surface surface-pad">
              <div className="portal-step-num">01</div>
              <h3 style={{ margin: '8px 0 6px' }}>Sign In with Google &amp; Create Your Store</h3>
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                Click <strong>Sign In</strong> at the top right, enter your Kirana store name, GST mode,
                and UPI ID, and toggle <strong>Pre-load 46 Indian Starter SKUs</strong> (or start with an
                empty shelf). Manage multiple shops from one Google account.
              </p>
            </div>
            <div className="surface surface-pad">
              <div className="portal-step-num">02</div>
              <h3 style={{ margin: '8px 0 6px' }}>Bill Walk-In &amp; WhatsApp Orders Fast</h3>
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                Search in Hinglish or Devanagari, scan barcodes, paste WhatsApp customer lists into the AI
                Order Importer, take Cash / UPI QR / Udhaar split payments, and print 58mm receipts or
                share bills on WhatsApp.
              </p>
            </div>
            <div className="surface surface-pad">
              <div className="portal-step-num">03</div>
              <h3 style={{ margin: '8px 0 6px' }}>Track Udhaar, GST &amp; Ask Digital Accountant</h3>
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                Review overdue credit aging, export GSTR-1 JSON &amp; Tally XML, send compliant replenishment
                nudges, and ask Gemma AI for 14-day reorder plans — with Owner/Helper PIN protection at the
                counter.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Comparison Table */}
      <section id="compare" className="portal-section">
        <div className="portal-container">
          <div className="portal-section-head">
            <span className="badge badge-blue">Transparent Comparison</span>
            <h2 className="portal-h2">How KiranaPulse Compares to Popular Indian Retail Tools</h2>
          </div>

          <div className="surface" style={{ overflowX: 'auto' }}>
            <table className="table-compact" style={{ width: '100%', minWidth: 680 }}>
              <thead>
                <tr>
                  <th>Capability</th>
                  <th style={{ color: '#175CD3' }}>KiranaPulse (MIT)</th>
                  <th>Khatabook</th>
                  <th>myBillBook / Vyapar</th>
                  <th>PhonePe Business</th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.capability}>
                    <td style={{ fontWeight: 600 }}>{row.capability}</td>
                    <td style={{ color: '#039855', fontWeight: 700 }}>{row.kp}</td>
                    <td>{row.khata}</td>
                    <td>{row.bill}</td>
                    <td>{row.phonepe}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Early Access 100 Stores + Self-Host Notice */}
      <section className="portal-section portal-section-tinted">
        <div className="portal-container">
          <div className="portal-beta-card">
            <div>
              <div className="row-flex" style={{ gap: 8, marginBottom: 8 }}>
                <Cloud size={18} className="text-[#175CD3]" />
                <span className="badge badge-green">Early Access Web Portal · First 100 Kirana Stores</span>
              </div>
              <h2 style={{ margin: '0 0 8px', fontSize: '1.35rem', color: '#0F1A2E' }}>
                Free Hosted Web Portal for Early Adopters — Plus 1-Command Offline Hosting
              </h2>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.6, maxWidth: 720 }}>
                Your Google account and Kirana store profiles are safely persisted in{' '}
                <strong>Google Cloud Firestore</strong> (easily supporting our first 100+ stores on the
                free Starter Tier). For permanent shop-PC offline operation, AES-256-GCM encrypted backups,
                or local Gemma 4 E2B weights, clone the MIT repo and run <code>./start.sh</code> anytime.
              </p>
            </div>
            <div className="row-flex" style={{ gap: 10, flexShrink: 0 }}>
              <GlassButton
                size="md"
                material="tinted"
                className="bg-[#0F1A2E] text-white"
                icon={<BookOpen />}
                iconPosition="start"
                onClick={onOpenDocs}
              >
                Read Full Docs
              </GlassButton>
              <GlassButton
                size="md"
                material="tinted"
                className="bg-[#D92D20] text-white"
                icon={<Store />}
                iconPosition="start"
                onClick={() => onOpenSignIn('create')}
              >
                Create Store Account
              </GlassButton>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="portal-footer">
        <div className="portal-container portal-footer-inner">
          <div className="row-flex" style={{ gap: 8 }}>
            <BookOpenCheck size={16} className="text-[#D92D20]" />
            <strong>KiranaPulse</strong>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
              · Open-Source MIT License · Built for Indian Kirana Stores
            </span>
          </div>
          <div className="row-flex" style={{ gap: 14, fontSize: '0.82rem' }}>
            <button type="button" className="portal-footer-link" onClick={onOpenDocs}>
              Application Docs
            </button>
            <button type="button" className="portal-footer-link" onClick={onEnterDemo}>
              Live Demo Store
            </button>
            <button type="button" className="portal-footer-link" onClick={() => onOpenSignIn('accounts')}>
              Sign In with Google
            </button>
            <a
              href="https://github.com/gaikarkshitij/kiranapulse"
              target="_blank"
              rel="noopener noreferrer"
              className="portal-footer-link"
            >
              GitHub Repository
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
