import React, { useEffect, useState } from 'react';
import { CheckCircle2, QrCode, X } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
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
  const [qrObjectUrl, setQrObjectUrl] = useState<string | null>(null);
  const [upiRef, setUpiRef] = useState<string>('');
  const [upiUtr, setUpiUtr] = useState<string>('');

  useEffect(() => {
    if (!open) return;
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
  }, [open, amountPaise, storeName]);

  return (
    <MotionModal
      open={open}
      onClose={busy ? undefined : onCancel}
      ariaLabel="Dynamic UPI Payment QR"
      maxWidth={460}
      cardClassName="text-center"
    >
      <div className="modal-header">
        <div className="row-flex">
          <QrCode size={18} />
          <h3>Dynamic UPI QR</h3>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel} aria-label="Close UPI modal">
          <X size={16} />
        </button>
      </div>

      <div className="stat-value" style={{ color: 'var(--green)', marginBottom: 4 }}>
        <NumberTicker value={amountPaise / 100} prefix="₹" decimalPlaces={2} />
      </div>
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
          <img src={qrObjectUrl} alt="Dynamic UPI Payment QR" style={{ width: 205, height: 205, display: 'block' }} />
        ) : (
          <div style={{ width: 205, height: 205, display: 'grid', placeItems: 'center', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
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
          Bill reference <span className="mono font-semibold">{upiRef}</span> is embedded in the QR (<span className="mono">tr</span>) for easy day-end bank/PhonePe/Paytm CSV matching.
        </span>
      </div>

      <div className="row-flex justify-center gap-2.5">
        <GlassButton size="md" material="clear" onClick={onCancel} disabled={busy}>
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
    </MotionModal>
  );
};
