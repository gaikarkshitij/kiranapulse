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
  onConfirmReceived: () => void;
  onCancel: () => void;
  busy?: boolean;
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

  useEffect(() => {
    if (!open) return;
    let active = true;
    let createdUrl: string | null = null;
    apiFetch<string>(
      `/api/v1/upi-preview-qr.svg?amount_paise=${amountPaise}&note=${encodeURIComponent(storeName || 'KiranaPulse')}`,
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
      maxWidth={440}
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

      <div className="stat-value" style={{ color: 'var(--green)', marginBottom: 6 }}>
        <NumberTicker value={amountPaise / 100} prefix="₹" decimalPlaces={2} />
      </div>
      <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)', marginBottom: 14 }}>
        Merchant VPA: <span className="mono">{upiVpa || 'sharmakirana@okaxis'}</span> · Zero gateway fee
      </div>

      <div
        style={{
          display: 'inline-block',
          padding: 14,
          background: '#FFFFFF',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
          marginBottom: 14,
        }}
      >
        {qrObjectUrl ? (
          <img src={qrObjectUrl} alt="Dynamic UPI Payment QR" style={{ width: 210, height: 210, display: 'block' }} />
        ) : (
          <div style={{ width: 210, height: 210, display: 'grid', placeItems: 'center', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
            Generating UPI QR…
          </div>
        )}
      </div>

      <div className="banner" style={{ textAlign: 'left', marginBottom: 14 }}>
        <span>
          No payment gateway required: verify incoming alert on your shop PhonePe/Paytm/Soundbox, then press <strong>UPI Mila</strong>.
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
          onClick={onConfirmReceived}
          disabled={busy}
        >
          {busy ? 'Saving Bill…' : 'UPI Mila — Save & Print'}
        </GlassButton>
      </div>
    </MotionModal>
  );
};
