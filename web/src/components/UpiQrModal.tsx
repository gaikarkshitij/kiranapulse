import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Link2,
  Loader2,
  QrCode,
  RefreshCw,
  Smartphone,
  X,
  Zap,
} from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { NumberTicker } from '@/components/magicui/number-ticker';
import { MotionModal } from '@/components/motion/MotionPrimitives';
import { apiFetch } from '@/lib/api';

interface UpiQrModalProps {
  open: boolean;
  amountPaise: number;
  upiVpa: string;
  storeName: string;
  onConfirmReceived: (upiRef: string, upiUtr: string) => void;
  onCancel: () => void;
  busy?: boolean;
}

type CheckoutRail = 'direct_upi' | 'voxpayment';
type VoxPaymentSolution = 'DQR' | 'DQR_DEVICE' | 'EDC' | 'PAYLINK';

function makeUpiBillRef(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const rnd = Math.floor(100 + Math.random() * 900);
  return `KP${mm}${dd}-${hh}${mi}${ss}-${rnd}`;
}

export const UpiQrModal: React.FC<UpiQrModalProps> = ({
  open,
  amountPaise,
  upiVpa,
  storeName,
  onConfirmReceived,
  onCancel,
  busy,
}) => {
  const [rail, setRail] = useState<CheckoutRail>('direct_upi');
  const [ppConfig, setPpConfig] = useState<any | null>(null);

  // Direct UPI state
  const [qrObjectUrl, setQrObjectUrl] = useState<string | null>(null);
  const [upiRef, setUpiRef] = useState<string>('');
  const [upiUtr, setUpiUtr] = useState<string>('');

  // VoxPayment Offline Partner Suite state
  const [solution, setSolution] = useState<VoxPaymentSolution>('DQR');
  const [paylinkPhone, setPaylinkPhone] = useState('');
  const [ppTxn, setPpTxn] = useState<any | null>(null);
  const [ppQrUrl, setPpQrUrl] = useState<string | null>(null);
  const [ppBusy, setPpBusy] = useState(false);
  const [ppError, setPpError] = useState<string | null>(null);

  // Load VoxPayment config when modal opens
  useEffect(() => {
    if (!open) return;
    let active = true;
    setPpTxn(null);
    setPpError(null);
    setPaylinkPhone('');
    apiFetch('/api/v1/voxpayment/config')
      .then((res) => {
        if (!active) return;
        const c = res.config || {};
        setPpConfig(c);
        if (c.mode && c.mode !== 'direct_upi') {
          setRail('voxpayment');
        } else {
          setRail('direct_upi');
        }
      })
      .catch(() => {
        if (active) setPpConfig(null);
      });
    return () => {
      active = false;
    };
  }, [open]);

  // Direct UPI QR generation
  useEffect(() => {
    if (!open || rail !== 'direct_upi') return;
    const ref = makeUpiBillRef();
    setUpiRef(ref);
    setUpiUtr('');
    let active = true;
    let createdUrl: string | null = null;
    apiFetch<string>(
      `/api/v1/upi-preview-qr.svg?amount_paise=${amountPaise}&note=${encodeURIComponent(storeName || 'KiranaPulse')}&tr=${encodeURIComponent(ref)}`,
    )
      .then((svgText) => {
        if (!active) return;
        const blob = new Blob([svgText], { type: 'image/svg+xml' });
        createdUrl = URL.createObjectURL(blob);
        setQrObjectUrl(createdUrl);
      })
      .catch(() => {
        if (active) setQrObjectUrl(null);
      });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [open, rail, amountPaise, storeName]);

  // Initiate VoxPayment Offline payment
  async function initiateVoxPayment(sol: VoxPaymentSolution) {
    setPpBusy(true);
    setPpError(null);
    setPpTxn(null);
    if (ppQrUrl) {
      URL.revokeObjectURL(ppQrUrl);
      setPpQrUrl(null);
    }
    try {
      const res = await apiFetch('/api/v1/voxpayment/init', {
        method: 'POST',
        body: JSON.stringify({
          solution_type: sol,
          amount_paise: Math.max(100, amountPaise),
          mobile_number: paylinkPhone.trim(),
          note: `${storeName || 'KiranaPulse'} Counter Bill`,
          payment_modes: ['CARD', 'DQR'],
        }),
      });
      setPpTxn(res);
      if (res.qr_svg) {
        const blob = new Blob([res.qr_svg], { type: 'image/svg+xml' });
        setPpQrUrl(URL.createObjectURL(blob));
      }
    } catch (e: any) {
      setPpError(e.message || 'Could not initiate VoxPayment payment');
    } finally {
      setPpBusy(false);
    }
  }

  // Auto-init when switching into VoxPayment DQR / DQR_DEVICE / EDC
  useEffect(() => {
    if (!open || rail !== 'voxpayment') return;
    if (solution !== 'PAYLINK') {
      void initiateVoxPayment(solution);
    } else {
      setPpTxn(null);
      setPpError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rail, solution, amountPaise]);

  // Clean up VoxPayment QR object URL on unmount
  useEffect(() => {
    return () => {
      if (ppQrUrl) URL.revokeObjectURL(ppQrUrl);
    };
  }, [ppQrUrl]);

  // Live status polling while VoxPayment transaction is PAYMENT_PENDING
  useEffect(() => {
    if (!open || rail !== 'voxpayment' || !ppTxn || ppTxn.status !== 'PAYMENT_PENDING') return;
    const tid = ppTxn.transaction_id;
    const timer = window.setInterval(() => {
      apiFetch(`/api/v1/voxpayment/status/${encodeURIComponent(tid)}`)
        .then((st) => {
          if (st.status !== 'PAYMENT_PENDING') {
            setPpTxn((prev: any) => ({ ...(prev || {}), ...st }));
          }
        })
        .catch(() => {
          // ignore transient poll errors
        });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [open, rail, ppTxn?.transaction_id, ppTxn?.status]);

  async function simulateSandbox(outcome: 'PAYMENT_SUCCESS' | 'PAYMENT_FAILED', instrument: 'UPI' | 'CARD' = 'UPI') {
    if (!ppTxn) return;
    setPpBusy(true);
    try {
      const res = await apiFetch(`/api/v1/voxpayment/simulate/${encodeURIComponent(ppTxn.transaction_id)}`, {
        method: 'POST',
        body: JSON.stringify({ outcome, instrument }),
      });
      setPpTxn((prev: any) => ({ ...(prev || {}), ...res }));
    } catch (e: any) {
      setPpError(e.message || 'Simulation failed');
    } finally {
      setPpBusy(false);
    }
  }

  async function cancelVoxPaymentAndClose() {
    if (ppTxn && ppTxn.status === 'PAYMENT_PENDING') {
      void apiFetch(`/api/v1/voxpayment/cancel/${encodeURIComponent(ppTxn.transaction_id)}`, { method: 'POST' }).catch(() => {});
    }
    onCancel();
  }

  function sendPaylinkOnWhatsApp() {
    if (!ppTxn?.pay_link) return;
    const clean = paylinkPhone.replace(/\D/g, '').slice(-10);
    const msg = encodeURIComponent(
      `Namaste! Please pay ₹${(amountPaise / 100).toFixed(2)} for your ${storeName || 'KiranaPulse'} bill using this VoxPayment link: ${ppTxn.pay_link}`,
    );
    const url = clean.length === 10 ? `https://wa.me/91${clean}?text=${msg}` : `https://wa.me/?text=${msg}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <MotionModal
      open={open}
      onClose={busy ? undefined : cancelVoxPaymentAndClose}
      ariaLabel="UPI & VoxPayment Offline Payment"
      maxWidth={510}
      cardClassName="text-center"
    >
      <div className="modal-header">
        <div className="row-flex">
          {rail === 'voxpayment' ? <Zap size={18} className="text-[#5F259F]" /> : <QrCode size={18} />}
          <h3>{rail === 'voxpayment' ? 'VoxPayment Offline Partner Checkout' : 'Dynamic UPI QR'}</h3>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={cancelVoxPaymentAndClose} aria-label="Close payment modal">
          <X size={16} />
        </button>
      </div>

      {/* Rail Switcher: Direct UPI vs VoxPayment Offline Partner Suite */}
      <div className="mb-3 flex justify-center">
        <GlassTabs<CheckoutRail>
          aria-label="Payment Rail"
          size="sm"
          value={rail}
          onValueChange={setRail}
          options={[
            { value: 'direct_upi', label: 'Direct UPI QR' },
            {
              value: 'voxpayment',
              label:
                ppConfig?.mode === 'voxpayment_live'
                  ? 'VoxPayment Live'
                  : ppConfig?.mode === 'voxpayment_uat'
                    ? 'VoxPayment UAT'
                    : 'VoxPayment Offline Suite',
            },
          ]}
        />
      </div>

      <div className="stat-value" style={{ color: 'var(--green)', marginBottom: 4 }}>
        <NumberTicker value={amountPaise / 100} prefix="₹" decimalPlaces={2} />
      </div>

      {rail === 'direct_upi' ? (
        <>
          <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)', marginBottom: 10 }}>
            VPA: <span className="mono">{upiVpa || 'sharmakirana@okaxis'}</span> · Bill Ref:{' '}
            <span className="mono font-bold text-[#175CD3]">{upiRef}</span>
          </div>

          <div
            style={{
              display: 'inline-block',
              padding: 14,
              background: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              marginBottom: 12,
            }}
          >
            {qrObjectUrl ? (
              <img src={qrObjectUrl} alt="Dynamic UPI Payment QR" style={{ width: 200, height: 200, display: 'block' }} />
            ) : (
              <div style={{ width: 200, height: 200, display: 'grid', placeItems: 'center', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                Generating UPI QR…
              </div>
            )}
          </div>

          <div className="mb-3 text-left">
            <label className="field-label" htmlFor="upi-utr-input">
              UPI UTR / Reference No. (optional — or auto-match at day end)
            </label>
            <input
              id="upi-utr-input"
              className="input mono"
              placeholder="e.g. 636120984512 (leave blank to match via bank CSV later)"
              value={upiUtr}
              onChange={(e) => setUpiUtr(e.target.value)}
              maxLength={40}
            />
          </div>

          <div className="banner" style={{ textAlign: 'left', marginBottom: 14 }}>
            <span>
              Bill reference <span className="mono font-semibold">{upiRef}</span> is embedded in the QR (<span className="mono">tr</span>) for easy day-end bank/UPI app CSV matching.
            </span>
          </div>

          <div className="row-flex justify-center gap-2.5">
            <GlassButton size="md" material="clear" onClick={cancelVoxPaymentAndClose} disabled={busy}>
              Cancel
            </GlassButton>
            <GlassButton
              id="btn-confirm-upi"
              size="md"
              material="tinted"
              className="bg-[#12B76A] text-white"
              icon={<CheckCircle2 />}
              iconPosition="start"
              onClick={() => onConfirmReceived(upiRef, upiUtr.trim())}
              disabled={busy}
            >
              {busy ? 'Saving Bill…' : 'UPI Mila — Save & Print'}
            </GlassButton>
          </div>
        </>
      ) : (
        /* VoxPayment Offline Partner 4-Mode Checkout Suite */
        <div className="space-y-3">
          <div className="flex justify-center">
            <GlassTabs<VoxPaymentSolution>
              aria-label="VoxPayment Offline Solution"
              size="sm"
              value={solution}
              onValueChange={setSolution}
              options={[
                { value: 'DQR', label: 'Dynamic QR' },
                { value: 'DQR_DEVICE', label: 'DQR Device' },
                { value: 'EDC', label: 'EDC Card+UPI' },
                { value: 'PAYLINK', label: 'Pay Link' },
              ]}
            />
          </div>

          {solution === 'PAYLINK' && !ppTxn && (
            <div className="surface-subtle space-y-2 p-3 text-left">
              <label className="field-label">Customer 10-digit Mobile (for SMS / WhatsApp Payment Link)</label>
              <div className="flex gap-2">
                <input
                  className="input mono flex-1"
                  placeholder="10-digit customer mobile"
                  value={paylinkPhone}
                  onChange={(e) => setPaylinkPhone(e.target.value)}
                />
                <GlassButton
                  size="sm"
                  material="tinted"
                  className="bg-[#5F259F] text-white"
                  icon={<Link2 />}
                  iconPosition="start"
                  onClick={() => void initiateVoxPayment('PAYLINK')}
                  disabled={ppBusy}
                >
                  Generate Link
                </GlassButton>
              </div>
            </div>
          )}

          {ppError && (
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-left text-xs text-[#B42318]">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle size={14} /> {ppError}
              </div>
            </div>
          )}

          {ppBusy && !ppTxn && (
            <div className="surface-subtle flex items-center justify-center gap-2 p-6 text-xs text-slate-600">
              <Loader2 size={16} className="animate-spin text-[#5F259F]" />
              <span>Calling VoxPayment Offline API ({solution})…</span>
            </div>
          )}

          {ppTxn && (
            <div className="space-y-3">
              <div className="text-xs text-slate-500">
                Txn: <span className="mono font-bold text-[#5F259F]">{ppTxn.transaction_id}</span> · Env:{' '}
                <span className="badge badge-blue">{String(ppTxn.environment || 'sandbox').toUpperCase()}</span>
              </div>

              {ppTxn.status === 'PAYMENT_SUCCESS' ? (
                <div className="rounded-xl border border-[#A6F4C5] bg-[#ECFDF3] p-4 text-left">
                  <div className="flex items-center gap-2 text-sm font-extrabold text-[#039855]">
                    <CheckCircle2 size={20} />
                    <span>Payment Verified by VoxPayment!</span>
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-slate-700">
                    <div>
                      UTR: <strong className="mono text-slate-900">{ppTxn.utr || '—'}</strong>
                    </div>
                    <div>
                      VoxPayment Ref: <span className="mono">{ppTxn.provider_reference_id || '—'}</span> · Mode:{' '}
                      <strong>{ppTxn.payment_instrument || 'UPI'}</strong>
                    </div>
                    <div className="text-[#039855]">Auto-reconciled — zero fake-screenshot risk.</div>
                  </div>
                </div>
              ) : ppTxn.status === 'PAYMENT_FAILED' || ppTxn.status === 'REQUEST_EXPIRED' ? (
                <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#B42318]">
                  <div className="font-bold">Payment {ppTxn.status.replace('_', ' ')}</div>
                  <div className="mt-2">
                    <GlassButton size="sm" material="clear" icon={<RefreshCw />} iconPosition="start" onClick={() => void initiateVoxPayment(solution)}>
                      Retry Payment Request
                    </GlassButton>
                  </div>
                </div>
              ) : (
                <>
                  {solution === 'DQR' && ppQrUrl && (
                    <div className="inline-block rounded-xl border border-[#5F259F]/25 bg-white p-3">
                      <img src={ppQrUrl} alt="VoxPayment Dynamic QR" style={{ width: 190, height: 190, display: 'block' }} />
                    </div>
                  )}

                  {solution === 'DQR_DEVICE' && (
                    <div className="rounded-xl border border-[#5F259F]/25 bg-[#F5F0FF] p-4 text-xs text-slate-700">
                      <Smartphone size={26} className="mx-auto mb-1.5 text-[#5F259F]" />
                      <div className="font-bold text-[#5F259F]">Pushed to VoxPayment DQR Device / SmartPod</div>
                      <div className="mono mt-1">Terminal: {ppTxn.terminal_id} · Store: {ppTxn.store_id}</div>
                      <div className="mt-1 text-slate-500">Customer scans the glowing counter display to pay exact amount.</div>
                    </div>
                  )}

                  {solution === 'EDC' && (
                    <div className="rounded-xl border border-[#175CD3]/25 bg-[#EFF6FF] p-4 text-xs text-slate-700">
                      <CreditCard size={26} className="mx-auto mb-1.5 text-[#175CD3]" />
                      <div className="font-bold text-[#175CD3]">Sent to Integrated VoxPayment EDC Machine</div>
                      <div className="mono mt-1">EDC Terminal: {ppTxn.terminal_id} · Modes: CARD + DQR</div>
                      <div className="mt-1 text-slate-500">Customer can Tap/Swipe Debit/Credit Card or scan QR on the EDC terminal.</div>
                    </div>
                  )}

                  {solution === 'PAYLINK' && ppTxn.pay_link && (
                    <div className="rounded-xl border border-[#5F259F]/25 bg-[#F5F0FF] p-3.5 text-left text-xs">
                      <div className="font-bold text-[#5F259F]">VoxPayment Payment Link Ready</div>
                      <div className="mono mt-1 break-all text-slate-800">{ppTxn.pay_link}</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <GlassButton
                          size="sm"
                          material="tinted"
                          className="bg-[#12B76A] text-white"
                          icon={<ExternalLink />}
                          iconPosition="start"
                          onClick={sendPaylinkOnWhatsApp}
                        >
                          Send on WhatsApp
                        </GlassButton>
                        <GlassButton
                          size="sm"
                          material="clear"
                          icon={<Copy />}
                          iconPosition="start"
                          onClick={() => void navigator.clipboard?.writeText(ppTxn.pay_link)}
                        >
                          Copy Link
                        </GlassButton>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-center gap-2 text-xs text-slate-600">
                    <Loader2 size={14} className="animate-spin text-[#5F259F]" />
                    <span>Listening for VoxPayment S2S confirmation…</span>
                  </div>

                  {/* Sandbox Simulator controls (only shown in Sandbox mode) */}
                  {ppTxn.environment === 'sandbox' && (
                    <div className="rounded-xl border border-dashed border-[#5F259F]/40 bg-[#F5F0FF]/60 p-2.5 text-xs">
                      <div className="mb-1.5 font-semibold text-[#5F259F]">
                        Sandbox Simulator (triggers signed X-VERIFY S2S callback)
                      </div>
                      <div className="flex flex-wrap justify-center gap-2">
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => void simulateSandbox('PAYMENT_SUCCESS', solution === 'EDC' ? 'CARD' : 'UPI')}
                          disabled={ppBusy}
                        >
                          Simulate Paid ({solution === 'EDC' ? 'Card' : 'UPI'})
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void simulateSandbox('PAYMENT_FAILED', 'UPI')}
                          disabled={ppBusy}
                        >
                          Simulate Failed
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="row-flex justify-center gap-2.5 pt-1">
            <GlassButton size="md" material="clear" onClick={cancelVoxPaymentAndClose} disabled={busy}>
              Cancel
            </GlassButton>
            <GlassButton
              id="btn-confirm-upi"
              size="md"
              material="tinted"
              className="bg-[#12B76A] text-white"
              icon={<CheckCircle2 />}
              iconPosition="start"
              onClick={() =>
                onConfirmReceived(
                  ppTxn?.transaction_id || makeUpiBillRef(),
                  ppTxn?.utr || '',
                )
              }
              disabled={busy || !ppTxn || ppTxn.status !== 'PAYMENT_SUCCESS'}
            >
              {busy ? 'Saving Bill…' : 'Save & Print Verified Bill'}
            </GlassButton>
          </div>
        </div>
      )}
    </MotionModal>
  );
};
