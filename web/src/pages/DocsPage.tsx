import React from 'react';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Bot,
  Cloud,
  ExternalLink,
  FileSpreadsheet,
  Keyboard,
  Lock,
  MessageSquareHeart,
  Receipt,
  ShieldCheck,
  ShoppingCart,
  Store,
  Terminal,
  Users,
} from 'lucide-react';
import { GlassButton, GlassCard } from '@/components/liquid-glass';
import type { NavTab } from '@/components/Layout';

interface DocsPageProps {
  standalone?: boolean;
  onBackHome?: () => void;
  onOpenAppTab: (tab: NavTab) => void;
  onOpenSignIn: (mode?: 'accounts' | 'create') => void;
}

const SHORTCUTS = [
  { key: 'F2', action: 'Focus POS Item Search (Hinglish / Devanagari / Barcode)' },
  { key: 'F8', action: 'Read Weight from Connected RS-232 / USB Weighing Scale' },
  { key: 'F9', action: 'Park Current Customer Cart & Serve Next Customer' },
  { key: '₹50 sugar', action: 'Type amount + item to auto-calculate loose gram quantity' },
  { key: 'Enter', action: 'Quick-add top matched SKU to current counter bill' },
];

export const DocsPage: React.FC<DocsPageProps> = ({
  standalone = false,
  onBackHome,
  onOpenAppTab,
  onOpenSignIn,
}) => {
  return (
    <div className={standalone ? 'portal-root' : ''}>
      {standalone && (
        <header className="portal-navbar">
          <div className="portal-container portal-nav-inner">
            <div className="row-flex" style={{ gap: 10 }}>
              <GlassButton
                size="sm"
                material="clear"
                icon={<ArrowLeft />}
                iconPosition="start"
                onClick={onBackHome}
              >
                Back to Home
              </GlassButton>
              <strong style={{ color: '#0F1A2E' }}>KiranaPulse Docs &amp; User Guide</strong>
            </div>
            <div className="row-flex" style={{ gap: 8 }}>
              <GlassButton size="sm" material="clear" onClick={() => onOpenAppTab('pos')}>
                Open Demo POS
              </GlassButton>
              <GlassButton
                size="sm"
                material="tinted"
                className="bg-[#0F1A2E] text-white"
                onClick={() => onOpenSignIn('accounts')}
              >
                Sign In / My Stores
              </GlassButton>
            </div>
          </div>
        </header>
      )}

      <div className={standalone ? 'portal-container portal-docs-wrap' : ''}>
        <div className="page-header">
          <div>
            <h1>KiranaPulse Application Guide &amp; Docs</h1>
            <div className="page-subtitle">
              Complete walkthrough for shop owners, counter staff, and open-source self-hosters.
            </div>
          </div>
          <div className="row-flex" style={{ gap: 8 }}>
            <GlassButton
              size="md"
              material="tinted"
              className="bg-[#175CD3] text-white"
              icon={<Store />}
              iconPosition="start"
              onClick={() => onOpenSignIn('create')}
            >
              Create Kirana Store
            </GlassButton>
            <a
              href="https://github.com/gaikarkshitij/kiranapulse"
              target="_blank"
              rel="noopener noreferrer"
              className="btn"
              style={{ textDecoration: 'none' }}
            >
              GitHub README <ExternalLink size={14} />
            </a>
          </div>
        </div>

        <div className="docs-layout">
          {/* Left Sticky Table of Contents */}
          <aside className="docs-toc surface surface-pad">
            <div className="field-label" style={{ marginBottom: 8 }}>On This Page</div>
            <a href="#doc-quickstart" className="docs-toc-link">1. Quick Start &amp; Accounts</a>
            <a href="#doc-pos" className="docs-toc-link">2. Counter POS &amp; Receipts</a>
            <a href="#doc-udhaar" className="docs-toc-link">3. Udhaar &amp; DPDP Compliance</a>
            <a href="#doc-growth" className="docs-toc-link">4. Morning Queue &amp; Lift Lab</a>
            <a href="#doc-gst" className="docs-toc-link">5. GST 2.0 &amp; Tally Exports</a>
            <a href="#doc-ai" className="docs-toc-link">6. Digital Accountant AI (Gemma)</a>
            <a href="#doc-data" className="docs-toc-link">7. Early Access (100 Stores) &amp; Self-Hosting</a>
          </aside>

          {/* Right Guide Sections */}
          <div className="docs-content">
            <section id="doc-quickstart" className="surface surface-pad">
              <div className="row-flex mb-2" style={{ gap: 8 }}>
                <BookOpen size={18} className="text-[#175CD3]" />
                <h2 style={{ margin: 0 }}>1. Quick Start: Sign In &amp; Create Your Kirana Store</h2>
              </div>
              <p className="docs-p">
                KiranaPulse works in two modes right out of the box:
              </p>
              <ul className="docs-list">
                <li>
                  <strong>Instant Demo Store (No Sign-In):</strong> Explore <em>Sharma Kirana &amp; General Store (Jaipur)</em> pre-loaded with 53 Indian grocery SKUs, 30 regular families, and 150 days of realistic billing &amp; holdout history.
                </li>
                <li>
                  <strong>Your Own Kirana Store Account (Sign in with Google):</strong> Click <strong>Sign In / New Store</strong> in the top-right corner (or the store switcher card in the sidebar) to sign in with Google, enter your store name, GST mode, state code, and UPI VPA, and launch your own isolated store workspace.
                </li>
                <li>
                  <strong>Starter Catalog Toggle:</strong> Turn ON <em>Pre-load 53 Indian Kirana Starter SKUs</em> when creating a new store to immediately get Atta, Rice, Sugar, Dal, Mustard Oil, Tea, Ghee, Detergents &amp; GST 2.0 HSN slabs — while starting with clean ₹0 bills and 0 demo customers.
                </li>
                <li>
                  <strong>Counter Role PINs:</strong> Each store has an <strong>Owner PIN</strong> (default <code>1234</code>, full access) and a <strong>Counter Helper PIN</strong> (default <code>0000</code>, restricted to POS billing &amp; WhatsApp Queue; backend API enforces <code>403 Forbidden</code> on GST reports, Settings, and Customer Erasure).
                </li>
              </ul>
              <div className="row-flex mt-3" style={{ gap: 8 }}>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpenSignIn('create')}>
                  <Store size={14} /> Create My Store Now
                </button>
                <button type="button" className="btn btn-sm" onClick={() => onOpenAppTab('pos')}>
                  <ShoppingCart size={14} /> Open Counter POS
                </button>
              </div>
            </section>

            <section id="doc-pos" className="surface surface-pad">
              <div className="row-flex mb-2" style={{ gap: 8 }}>
                <ShoppingCart size={18} className="text-[#D92D20]" />
                <h2 style={{ margin: 0 }}>2. Sub-30s Counter POS, Billing &amp; Receipts</h2>
              </div>
              <p className="docs-p">
                Designed for high-speed Indian kirana counters where customers ask in Hindi/Hinglish and mix packaged MRP packs with loose weighed staples.
              </p>
              <div className="grid-2" style={{ gap: 12, marginTop: 10 }}>
                <GlassCard className="rounded-xl border border-slate-200/80 p-3.5" tint={0.85}>
                  <div className="row-flex mb-1.5" style={{ gap: 6 }}>
                    <Keyboard size={15} className="text-[#175CD3]" />
                    <strong style={{ fontSize: '0.88rem' }}>Counter Speed Shortcuts</strong>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.8rem' }}>
                    {SHORTCUTS.map((s) => (
                      <div key={s.key} className="row-flex justify-between" style={{ gap: 8 }}>
                        <code className="badge mono">{s.key}</code>
                        <span style={{ color: 'var(--text-secondary)', flex: 1 }}>{s.action}</span>
                      </div>
                    ))}
                  </div>
                </GlassCard>
                <GlassCard className="rounded-xl border border-slate-200/80 p-3.5" tint={0.85}>
                  <div className="row-flex mb-1.5" style={{ gap: 6 }}>
                    <Receipt size={15} className="text-[#039855]" />
                    <strong style={{ fontSize: '0.88rem' }}>Payments, Receipts &amp; Returns</strong>
                  </div>
                  <ul className="docs-list" style={{ margin: 0, fontSize: '0.8rem' }}>
                    <li>Split payments across <strong>Cash</strong> (with instant Change Calculator), <strong>Dynamic UPI QR</strong> (zero fee, press <em>UPI Mila</em>), and <strong>Udhaar</strong>.</li>
                    <li>Switch receipt view between <strong>58mm Thermal</strong>, <strong>80mm Thermal</strong>, and <strong>A4 GST Tax Invoice</strong>, download PNG/ESC-POS, or share on WhatsApp.</li>
                    <li>Process <strong>Sales Returns / GST Credit Notes</strong> from the Bills &amp; Receipts register with automatic stock &amp; udhaar reversal.</li>
                  </ul>
                </GlassCard>
              </div>
              <div className="row-flex mt-3" style={{ gap: 8 }}>
                <button type="button" className="btn btn-sm" onClick={() => onOpenAppTab('bills')}>
                  <Receipt size={14} /> Open Bills &amp; Receipts
                </button>
                <button type="button" className="btn btn-sm" onClick={() => onOpenAppTab('inventory')}>
                  Open Inventory &amp; Batches
                </button>
              </div>
            </section>

            <section id="doc-udhaar" className="surface surface-pad">
              <div className="row-flex mb-2" style={{ gap: 8 }}>
                <Users size={18} className="text-[#039855]" />
                <h2 style={{ margin: 0 }}>3. Udhaar Bahi-Khata &amp; DPDP Act Compliance</h2>
              </div>
              <ul className="docs-list">
                <li><strong>Household Profiles:</strong> Link multiple family mobile numbers under one household khata so husband/wife/parent orders consolidate cleanly.</li>
                <li><strong>Credit Guardrails:</strong> Set per-household credit limits. Exceeding the limit requires Owner PIN override before udhaar checkout succeeds.</li>
                <li><strong>DPDP Act 2023 Built-In:</strong> Logs versioned billing &amp; WhatsApp reminder consents, supports instant <code>STOP</code> opt-out, defers erasure while udhaar &gt; ₹0, retains statutory B2B GSTIN invoices for 72 months, and anonymizes B2C records cleanly.</li>
              </ul>
              <button type="button" className="btn btn-sm mt-2" onClick={() => onOpenAppTab('households')}>
                <Users size={14} /> Open Households &amp; Udhaar
              </button>
            </section>

            <section id="doc-growth" className="surface surface-pad">
              <div className="row-flex mb-2" style={{ gap: 8 }}>
                <MessageSquareHeart size={18} className="text-[#7A5AF8]" />
                <h2 style={{ margin: 0 }}>4. Morning Replenishment Queue &amp; Holdout Lift Lab</h2>
              </div>
              <ul className="docs-list">
                <li><strong>Canonical Staple Predictions:</strong> Groups loose + branded SKUs (e.g. Aashirvaad 10kg + Loose Sharbati Atta → <code>STAPLE_ATTA</code>), merges 2-day top-ups, filters vacation gaps (&gt;2.5×), and predicts each household&apos;s refill date.</li>
                <li><strong>Compliant WhatsApp Deep-Links:</strong> Generates Hindi / Hinglish / English / Marathi / Telugu reminder drafts with quiet-hour checks (21:00–09:00), 14-day household caps, and 1-tap <code>wa.me</code> handoff (the shop owner always presses Send).</li>
                <li><strong>Scientific Lift Measurement:</strong> Deterministically holds out 15% of due cycles via SHA-256 so you can prove true incremental retained revenue (₹/month + 95% confidence interval).</li>
              </ul>
              <div className="row-flex mt-2" style={{ gap: 8 }}>
                <button type="button" className="btn btn-sm" onClick={() => onOpenAppTab('queue')}>
                  <MessageSquareHeart size={14} /> Open Morning Queue
                </button>
                <button type="button" className="btn btn-sm" onClick={() => onOpenAppTab('lift')}>
                  <BarChart3 size={14} /> Open Holdout Lift Lab
                </button>
              </div>
            </section>

            <section id="doc-gst" className="surface surface-pad">
              <div className="row-flex mb-2" style={{ gap: 8 }}>
                <FileSpreadsheet size={18} className="text-[#175CD3]" />
                <h2 style={{ margin: 0 }}>5. GST 2.0 Reports &amp; Tally XML Accounting</h2>
              </div>
              <p className="docs-p">
                Supports <strong>Unregistered</strong> (Bill of Supply), <strong>Composition</strong> (CMP-08 / GSTR-4), and <strong>Regular GST</strong> (CGST + SGST split with effective-dated GST 2.0 HSN slabs — 0% loose staples, 5% packaged staples, 18% detergents). Download <strong>GSTR-1 JSON</strong> and <strong>Tally XML</strong> vouchers in one click for your CA.
              </p>
              <button type="button" className="btn btn-sm" onClick={() => onOpenAppTab('reports')}>
                <FileSpreadsheet size={14} /> Open Reports &amp; GST
              </button>
            </section>

            <section id="doc-ai" className="surface surface-pad">
              <div className="row-flex mb-2" style={{ gap: 8 }}>
                <Bot size={18} className="text-[#0284C7]" />
                <h2 style={{ margin: 0 }}>6. Digital Accountant AI (Cloud Gemma + Local Gemma 4 E2B)</h2>
              </div>
              <p className="docs-p">
                Your Digital Accountant is grounded strictly in your active store&apos;s live SQLite numbers (never invents fake customer names or rupee totals) and supports 3 zero-lock-in execution modes:
              </p>
              <ul className="docs-list">
                <li><strong>Cloud Gemma API (Web Portal · Zero Laptop Download):</strong> Runs hosted <code>gemma-4-26b-a4b-it</code> or lightweight <code>gemma-3-4b-it</code> directly in Google Cloud when <code>GEMINI_API_KEY</code> is configured on the server — instant answers in any browser without downloading gigabytes of weights.</li>
                <li><strong>Browser WebGPU (<code>@litert-lm/core</code>):</strong> Load Gemma 4 E2B directly on your browser&apos;s GPU if you prefer client-side inference.</li>
                <li><strong>Local Desktop LiteRT-LM &amp; Offline Rule Engine:</strong> When self-hosting locally via <code>./start.sh</code>, download the 2.47 GB Apache-2.0 <code>gemma-4-E2B-it.litertlm</code> once for 100% air-gapped shop PC inference — with an instant deterministic Rule Engine fallback whenever no LLM is loaded.</li>
              </ul>
              <button type="button" className="btn btn-sm mt-2" onClick={() => onOpenAppTab('ai')}>
                <Bot size={14} /> Open Digital Accountant
              </button>
            </section>

            <section id="doc-data" className="surface surface-pad">
              <div className="row-flex mb-2" style={{ gap: 8 }}>
                <Cloud size={18} className="text-[#039855]" />
                <h2 style={{ margin: 0 }}>7. Early Access (First 100 Stores), Data Privacy &amp; Self-Hosting</h2>
              </div>
              <ul className="docs-list">
                <li><strong>Cloud Account Persistence:</strong> Google Sign-In accounts and Kirana store profiles live permanently in Google Cloud Firestore Enterprise (strictly owner-isolated via audited security rules), easily serving our first 100+ Kirana stores on the free tier.</li>
                <li><strong>Backup Tip for Cloud Run Preview:</strong> On the free serverless Cloud Run web portal, per-store SQLite workspaces run in fast ephemeral container storage and re-initialize from your Firestore store profile after idle cold starts. Use <strong>Settings → AES-256-GCM Encrypted Backup</strong> to archive bills/ledgers, or run KiranaPulse permanently on your shop PC:</li>
              </ul>
              <pre className="docs-code">
{`git clone https://github.com/gaikarkshitij/kiranapulse.git
cd kiranapulse
chmod +x start.sh
./start.sh
# Opens http://localhost:8765 with permanent local SQLite storage`}
              </pre>
              <div className="row-flex mt-3" style={{ gap: 8 }}>
                <button type="button" className="btn btn-sm" onClick={() => onOpenAppTab('settings')}>
                  <ShieldCheck size={14} /> Open Settings &amp; Encrypted Backups
                </button>
                <span className="badge mono"><Terminal size={12} /> MIT Open Source</span>
                <span className="badge"><Lock size={12} /> Firebase Auth Verified</span>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
