import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, CreditCard, ExternalLink, QrCode, Save, Smartphone, Zap } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { apiFetch } from '@/lib/api';

interface PhonePePartnerSettingsCardProps {
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
}

export const PhonePePartnerSettingsCard: React.FC<PhonePePartnerSettingsCardProps> = ({ onNotify }) => {
  const [cfg, setCfg] = useState<any | null>(null);
  const [form, setForm] = useState<any>({});
  const [saltKeyInput, setSaltKeyInput] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const res = await apiFetch('/api/v1/phonepe/config');
      const c = res.config || {};
      setCfg(c);
      setForm({
        mode: c.mode || 'direct_upi',
        merchant_id: c.merchant_id || '',
        salt_index: String(c.salt_index || 1),
        provider_id: c.provider_id || '',
        store_id: c.store_id || '',
        terminal_id: c.terminal_id || '',
        edc_terminal_id: c.edc_terminal_id || '',
        static_qr_id: c.static_qr_id || '',
        callback_url: c.callback_url || '',
        enable_dqr: Boolean(c.enable_dqr),
        enable_dqr_device: Boolean(c.enable_dqr_device),
        enable_edc: Boolean(c.enable_edc),
        enable_paylink: Boolean(c.enable_paylink),
        enable_static_qr: Boolean(c.enable_static_qr),
        qr_expiry_seconds: String(c.qr_expiry_seconds || 300),
      });
      setSaltKeyInput('');
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const defaultCallbackUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/v1/payments/phonepe/callback`
      : 'https://kiranapulse.cloud.run/api/v1/payments/phonepe/callback';

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: any = {
        mode: form.mode,
        merchant_id: form.merchant_id,
        salt_index: Number(form.salt_index) || 1,
        provider_id: form.provider_id,
        store_id: form.store_id,
        terminal_id: form.terminal_id,
        edc_terminal_id: form.edc_terminal_id,
        static_qr_id: form.static_qr_id,
        callback_url: form.callback_url,
        enable_dqr: Boolean(form.enable_dqr),
        enable_dqr_device: Boolean(form.enable_dqr_device),
        enable_edc: Boolean(form.enable_edc),
        enable_paylink: Boolean(form.enable_paylink),
        enable_static_qr: Boolean(form.enable_static_qr),
        qr_expiry_seconds: Number(form.qr_expiry_seconds) || 300,
      };
      if (saltKeyInput.trim()) {
        payload.salt_key = saltKeyInput.trim();
      }
      await apiFetch('/api/v1/phonepe/config', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onNotify('PhonePe Offline Partner payment settings saved', 'success');
      await load();
    } catch (err: any) {
      onNotify(err.message || 'Could not save PhonePe settings', 'error');
    } finally {
      setSaving(false);
    }
  }

  function copyCallback() {
    const url = form.callback_url || defaultCallbackUrl;
    navigator.clipboard?.writeText(url).then(
      () => onNotify('S2S Callback URL copied', 'success'),
      () => onNotify('Could not copy automatically', 'error'),
    );
  }

  if (!cfg) return null;

  return (
    <form className="surface surface-pad mb-5 flex flex-col gap-3" onSubmit={saveConfig}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="row-flex flex-wrap gap-2">
            <Zap size={18} className="text-[#5F259F]" />
            <h3>PhonePe Offline Partner Payment Suite</h3>
            <span className={`badge ${form.mode === 'phonepe_live' ? 'badge-green' : form.mode === 'direct_upi' ? '' : 'badge-blue'}`}>
              {form.mode === 'phonepe_live'
                ? 'Live Connected'
                : form.mode === 'phonepe_uat'
                  ? 'PhonePe UAT'
                  : form.mode === 'phonepe_sandbox'
                    ? 'Sandbox Simulator'
                    : 'Direct UPI Mode'}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            PhonePe Offline API compatible (Dynamic QR, DQR Device / SmartPod, Integrated EDC Card+UPI, Payment Links &amp; Integrated Static QR). Auto-verifies payments via SHA-256 <span className="mono">X-VERIFY</span> S2S callback &amp; status polling.
          </div>
        </div>
        <a
          href="https://www.phonepe.com/business-solutions/offline-merchant/partner-program/"
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-sm"
        >
          <span>PhonePe Partner Program</span>
          <ExternalLink size={13} />
        </a>
      </div>

      <div className="grid-2 gap-3">
        <GlassSelect
          label="In-Store UPI / Payment Mode"
          className="w-full"
          value={form.mode || 'direct_upi'}
          onValueChange={(val) => val && setForm({ ...form, mode: val })}
          options={[
            { value: 'direct_upi', label: 'Direct UPI QR (Zero Setup, Manual Confirm)' },
            { value: 'phonepe_sandbox', label: 'PhonePe Offline Sandbox (Built-in Simulator — Demo Ready)' },
            { value: 'phonepe_uat', label: 'PhonePe Offline UAT (mercury-uat.phonepe.com)' },
            { value: 'phonepe_live', label: 'PhonePe Offline Live (Production Credentials)' },
          ]}
        />
        <div>
          <label className="field-label">S2S Callback URL (register in PhonePe Partner Portal)</label>
          <div className="flex gap-1.5">
            <input
              className="input mono flex-1 text-xs"
              placeholder={defaultCallbackUrl}
              value={form.callback_url || ''}
              onChange={(e) => setForm({ ...form, callback_url: e.target.value })}
            />
            <button type="button" className="btn btn-sm" onClick={copyCallback} title="Copy callback URL">
              <Copy size={13} />
            </button>
          </div>
        </div>
      </div>

      {form.mode !== 'direct_upi' && (
        <>
          <div className="grid-4 gap-2.5">
            <div>
              <label className="field-label">Merchant ID</label>
              <input
                className="input mono"
                placeholder="MERCHANTUAT"
                value={form.merchant_id || ''}
                onChange={(e) => setForm({ ...form, merchant_id: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">
                Salt Key {cfg.salt_key_configured ? `(${cfg.salt_key_masked})` : '(server-side only)'}
              </label>
              <input
                type="password"
                className="input mono"
                placeholder={cfg.salt_key_configured ? 'Leave blank to keep saved key' : 'Enter PhonePe Salt Key'}
                value={saltKeyInput}
                onChange={(e) => setSaltKeyInput(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">Salt Index</label>
              <input
                type="number"
                min={1}
                max={99}
                className="input mono"
                value={form.salt_index || '1'}
                onChange={(e) => setForm({ ...form, salt_index: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Partner X-PROVIDER-ID</label>
              <input
                className="input mono"
                placeholder="KIRANAPULSE_POS"
                value={form.provider_id || ''}
                onChange={(e) => setForm({ ...form, provider_id: e.target.value })}
              />
            </div>
          </div>

          <div className="grid-4 gap-2.5">
            <div>
              <label className="field-label">PhonePe Store ID</label>
              <input
                className="input mono"
                placeholder="MS26033014..."
                value={form.store_id || ''}
                onChange={(e) => setForm({ ...form, store_id: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">DQR Device / SmartPod Terminal ID</label>
              <input
                className="input mono"
                placeholder="MST260330..."
                value={form.terminal_id || ''}
                onChange={(e) => setForm({ ...form, terminal_id: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Integrated EDC Terminal ID</label>
              <input
                className="input mono"
                placeholder="MST_EDC_01"
                value={form.edc_terminal_id || ''}
                onChange={(e) => setForm({ ...form, edc_terminal_id: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">QR Expiry (seconds)</label>
              <input
                type="number"
                min={60}
                max={1800}
                className="input mono"
                value={form.qr_expiry_seconds || '300'}
                onChange={(e) => setForm({ ...form, qr_expiry_seconds: e.target.value })}
              />
            </div>
          </div>
        </>
      )}

      {/* Enabled Solutions Matrix (mirrors PhonePe Offline Partner 5-solution suite) */}
      <div className="grid-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
        <Switch
          size="sm"
          color="#5F259F"
          label="Dynamic QR (Screen)"
          description="Unique per-bill QR + auto status check"
          checked={Boolean(form.enable_dqr)}
          onChange={(v) => setForm({ ...form, enable_dqr: v })}
        />
        <Switch
          size="sm"
          color="#5F259F"
          label="DQR Device / SmartPod"
          description="Push bill amount to counter display"
          checked={Boolean(form.enable_dqr_device)}
          onChange={(v) => setForm({ ...form, enable_dqr_device: v })}
        />
        <Switch
          size="sm"
          color="#5F259F"
          label="Integrated EDC (Card + UPI)"
          description="One-to-one handover to swipe machine"
          checked={Boolean(form.enable_edc)}
          onChange={(v) => setForm({ ...form, enable_edc: v })}
        />
        <Switch
          size="sm"
          color="#5F259F"
          label="Payment Links (SMS / WA)"
          description="Share link for delivery & udhaar"
          checked={Boolean(form.enable_paylink)}
          onChange={(v) => setForm({ ...form, enable_paylink: v })}
        />
        <Switch
          size="sm"
          color="#5F259F"
          label="Integrated Static QR"
          description="Tag standee payments to bills"
          checked={Boolean(form.enable_static_qr)}
          onChange={(v) => setForm({ ...form, enable_static_qr: v })}
        />
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <QrCode size={15} className="shrink-0 text-[#5F259F]" />
          <CreditCard size={15} className="shrink-0 text-[#175CD3]" />
          <Smartphone size={15} className="shrink-0 text-[#039855]" />
          <span>Auto-reconciles UTR &amp; supports Refund API</span>
        </div>
      </div>

      <div className="row-flex justify-between">
        <div className="row-flex gap-1.5 text-xs text-slate-500">
          <CheckCircle2 size={14} className="text-[#039855]" />
          <span>Zero fake-screenshot risk when PhonePe S2S verification is active</span>
        </div>
        <GlassButton
          type="submit"
          size="md"
          material="tinted"
          className="bg-[#5F259F] text-white"
          icon={<Save />}
          iconPosition="start"
          disabled={saving}
        >
          {saving ? 'Saving…' : 'Save PhonePe Settings'}
        </GlassButton>
      </div>
    </form>
  );
};
