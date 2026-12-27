import React, { useState } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface OnboardingWizardProps {
  open: boolean;
  onClose: () => void;
  store: any;
  onUpdated: () => void;
}

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({ open, onClose, store, onUpdated }) => {
  const [step, setStep] = useState(1);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [verifyInput, setVerifyInput] = useState('');
  const [hint, setHint] = useState(store?.encryption_passphrase_hint || '');
  const [statusMsg, setStatusMsg] = useState('');
  const [err, setErr] = useState('');

  if (!open) return null;

  async function generateKey() {
    setErr('');
    const res = await apiFetch('/api/v1/onboarding/recovery-key/generate', { method: 'POST' });
    setRecoveryKey(res.recovery_key);
    setStatusMsg('Write down or print this Recovery Key before verifying.');
  }

  async function verifyKey() {
    setErr('');
    try {
      await apiFetch('/api/v1/onboarding/recovery-key/verify', {
        method: 'POST',
        body: JSON.stringify({ recovery_key: verifyInput, passphrase_hint: hint }),
      });
      setStatusMsg('Recovery Key verified and locked into local store configuration.');
      onUpdated();
    } catch (e: any) {
      setErr(e.message || 'Verification failed');
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card wide">
        <div className="modal-header">
          <div className="row-flex">
            <ShieldCheck size={18} color="var(--green)" />
            <h3>Store Onboarding &amp; Recovery Key Setup (Step {step} / 3)</h3>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {step === 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="banner banner-green">
              <span>
                <strong>Local Data Sovereignty:</strong> All bills, households, udhaar &amp; GST records live strictly inside your shop&apos;s SQLite database.
              </span>
            </div>
            <div className="grid-2">
              <div className="stat-card">
                <div className="stat-label">Shop Profile</div>
                <div style={{ fontWeight: 700, marginTop: 4 }}>{store?.name}</div>
                <div className="stat-sub">{store?.address}</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">OS &amp; WebView2 Target</div>
                <div style={{ fontWeight: 700, marginTop: 4 }}>Windows 10 22H2 / Win 11 / macOS</div>
                <div className="stat-sub">Win7/8 excluded · Local Web server active</div>
              </div>
            </div>
            <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-primary" onClick={() => setStep(2)}>
                Next: Verify Recovery Key
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
              PRD FR-ON-5: Because encrypted backups require your passphrase + Recovery Key, onboarding requires printing and verifying a Recovery Key so a forgotten password never locks out GST records.
            </p>
            <div className="row-flex">
              <button type="button" className="btn" onClick={generateKey}>
                <KeyRound size={16} />
                <span>Generate New Recovery Key</span>
              </button>
              {recoveryKey && (
                <span className="badge badge-accent mono" style={{ fontSize: '1rem', padding: '8px 14px' }}>
                  {recoveryKey}
                </span>
              )}
            </div>
            <div className="grid-2">
              <div>
                <label className="field-label">Re-enter Recovery Key to Verify</label>
                <input
                  className="input mono"
                  placeholder="KP-XXXX-XXXX-XXXX"
                  value={verifyInput}
                  onChange={(e) => setVerifyInput(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">Passphrase Hint (Optional)</label>
                <input
                  className="input"
                  placeholder="Hint for owner"
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                />
              </div>
            </div>
            {statusMsg && <div className="banner banner-green">{statusMsg}</div>}
            {err && <div className="banner banner-red">{err}</div>}
            <div className="row-flex" style={{ justifyContent: 'space-between' }}>
              <button type="button" className="btn" onClick={() => setStep(1)}>Back</button>
              <div className="row-flex">
                <button type="button" className="btn btn-green" onClick={verifyKey} disabled={!verifyInput}>
                  <CheckCircle2 size={16} />
                  <span>Verify Recovery Key</span>
                </button>
                <button type="button" className="btn btn-primary" onClick={() => setStep(3)}>
                  Next: Catalog &amp; Queue Ready
                </button>
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="banner banner-green">
              <span>
                <strong>Ready!</strong> 53 Indian grocery SKUs (GST 2.0 loose &amp; packed rates), 22 canonical staple groups, 30 households, and the Morning Suggestion Queue are active.
              </span>
            </div>
            <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
              Demo PINs: <strong>Owner = 1234</strong> · <strong>Counter Helper = 0000</strong>.
            </p>
            <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-primary" onClick={onClose}>
                Start Billing
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
