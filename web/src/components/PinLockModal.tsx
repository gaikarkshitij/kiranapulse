import React, { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { MotionModal } from '@/components/motion/MotionPrimitives';
import { apiFetch } from '@/lib/api';

interface PinLockModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: { id: number; name: string; role: 'owner' | 'helper' }) => void;
}

export const PinLockModal: React.FC<PinLockModalProps> = ({ open, onClose, onAuthenticated }) => {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submitPin(val: string) {
    setBusy(true);
    setErr('');
    try {
      const res = await apiFetch<{ user: { id: number; name: string; role: 'owner' | 'helper' } }>('/api/v1/auth/pin', {
        method: 'POST',
        body: JSON.stringify({ pin: val }),
      });
      onAuthenticated(res.user);
      setPin('');
      onClose();
    } catch (e: any) {
      setErr(e.message || 'Invalid PIN');
    } finally {
      setBusy(false);
    }
  }

  return (
    <MotionModal open={open} onClose={onClose} ariaLabel="Switch Role PIN" maxWidth={420}>
      <div className="modal-header">
        <div className="row-flex">
          <Lock size={18} />
          <h3>Switch Role / Enter PIN</h3>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Close PIN modal">
          <X size={16} />
        </button>
      </div>

      <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', marginBottom: 12 }}>
        Helper role restricts access to GST reports, customer erasure, store settings, and udhaar edits (enforced on backend API).
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pin.length >= 4) submitPin(pin);
        }}
      >
        <label className="field-label" htmlFor="pin-input">4-Digit PIN</label>
        <input
          id="pin-input"
          type="password"
          inputMode="numeric"
          maxLength={8}
          className="input mono"
          placeholder="Enter PIN…"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          autoFocus
        />

        {err && <div className="banner banner-red" style={{ marginTop: 10 }}>{err}</div>}

        <div className="row-flex" style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-sm" onClick={() => submitPin('1234')} disabled={busy}>
            Demo Owner (1234)
          </button>
          <button type="button" className="btn btn-sm" onClick={() => submitPin('0000')} disabled={busy}>
            Demo Helper (0000)
          </button>
          <span className="spacer" />
          <button type="submit" className="btn btn-primary" disabled={busy || pin.length < 4}>
            Unlock
          </button>
        </div>
      </form>
    </MotionModal>
  );
};
