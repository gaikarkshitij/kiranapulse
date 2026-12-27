import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  DatabaseBackup,
  KeyRound,
  Printer,
  RotateCcw,
  Save,
  ShieldAlert,
} from 'lucide-react';
import {
  GlassActionButton,
  GlassButton,
  GlassSlideToConfirm,
} from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { OnboardingWizard } from '@/components/OnboardingWizard';
import { PhonePePartnerSettingsCard } from '@/components/PhonePePartnerSettingsCard';
import { apiFetch, apiUrl } from '@/lib/api';
import { formatBytes } from '@/lib/format';

interface SettingsCompliancePageProps {
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
  onStoreUpdated: () => void;
  isPersonalStore?: boolean;
  onSyncCloudStoreProfile?: (fields: {
    name: string;
    owner_name: string;
    phone: string;
    address: string;
    state_code?: string;
    gstin?: string;
    tax_mode: string;
    upi_vpa?: string;
    lang?: string;
    delivery_enabled: boolean;
  }) => Promise<void>;
}

export const SettingsCompliancePage: React.FC<SettingsCompliancePageProps> = ({
  onNotify,
  onStoreUpdated,
  isPersonalStore = false,
  onSyncCloudStoreProfile,
}) => {
  const [storeData, setStoreData] = useState<any | null>(null);
  const [form, setForm] = useState<any>({});
  const [backups, setBackups] = useState<any[]>([]);
  const [breaches, setBreaches] = useState<any[]>([]);
  const [passphrase, setPassphrase] = useState('ShopPass2026!');
  const [recoveryKey, setRecoveryKey] = useState('KP-7429-SHARMA-8814');
  const [breachType, setBreachType] = useState('Shop PC Stolen / Physical Access');
  const [breachSummary, setBreachSummary] = useState('Counter laptop stolen overnight; SQLCipher AES-256 disk encryption active.');
  const [wizardOpen, setWizardOpen] = useState(false);

  async function loadAll() {
    try {
      const [sRes, bRes, brRes] = await Promise.all([
        apiFetch('/api/v1/store'),
        apiFetch('/api/v1/backups'),
        apiFetch('/api/v1/compliance/breaches'),
      ]);
      setStoreData(sRes);
      setForm(sRes.store);
      setBackups(bRes.files || []);
      setBreaches(brRes.incidents || []);
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function saveStore(e: React.FormEvent) {
    e.preventDefault();
    try {
      const payload = {
        name: form.name,
        owner_name: form.owner_name,
        address: form.address,
        phone: form.phone,
        state_code: form.state_code,
        gstin: form.gstin,
        tax_mode: form.tax_mode,
        upi_vpa: form.upi_vpa,
        lang: form.lang,
        grievance_contact: form.grievance_contact,
        delivery_enabled: Boolean(form.delivery_enabled),
        lookahead_days: Number(form.lookahead_days),
        quiet_override_for_demo: Boolean(form.quiet_override_for_demo),
      };
      await apiFetch('/api/v1/store', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      if (isPersonalStore && onSyncCloudStoreProfile) {
        await onSyncCloudStoreProfile(payload);
      }
      onNotify(
        isPersonalStore ? 'Store settings saved & synced to Cloud Account' : 'Store settings saved locally',
        'success',
      );
      onStoreUpdated();
      loadAll();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }

  async function createEncryptedBackup() {
    try {
      const res = await apiFetch('/api/v1/backups/encrypted', {
        method: 'POST',
        body: JSON.stringify({ passphrase, recovery_key: recoveryKey }),
      });
      onNotify(`AES-256-GCM backup created: ${res.filename}`, 'success');
      loadAll();
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  async function logBreachIncident(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/compliance/breaches', {
        method: 'POST',
        body: JSON.stringify({
          incident_type: breachType,
          summary: breachSummary,
          affected_count: 30,
        }),
      });
      onNotify('Breach incident logged & DPDP Board / Customer notices drafted', 'info');
      loadAll();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }

  if (!storeData) return <div className="surface surface-pad">Loading Settings &amp; Compliance…</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Settings, Licensing, Backups &amp; DPDP Compliance</h1>
          <div className="page-subtitle">
            Fallback Perpetual License · Lifetime Free GST Statutory Updates · AES-256 Encrypted Local Backups
          </div>
        </div>
        <div className="row-flex gap-2">
          <GlassButton
            size="md"
            material="clear"
            icon={<KeyRound />}
            iconPosition="start"
            onClick={() => setWizardOpen(true)}
          >
            Recovery Key / Onboarding
          </GlassButton>
        </div>
      </div>

      <PhonePePartnerSettingsCard onNotify={onNotify} />

      <div className="grid-2 mb-5">
        {/* Store & Tax Settings */}
        <form className="surface surface-pad flex flex-col gap-3" onSubmit={saveStore}>
          <h3>Store Profile &amp; GST Mode</h3>
          <div className="grid-2">
            <div>
              <label className="field-label">Store Name</label>
              <input className="input" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Owner Name</label>
              <input className="input" value={form.owner_name || ''} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} />
            </div>
          </div>
          <GlassSelect
            label="GST Mode"
            className="w-full"
            value={form.tax_mode || 'regular'}
            onValueChange={(val) => val && setForm({ ...form, tax_mode: val })}
            options={[
              { value: 'regular', label: 'Regular GST (GSTR-1 & 3B)' },
              { value: 'composition', label: 'Composition (CMP-08 / GSTR-4)' },
              { value: 'unregistered', label: 'Unregistered (Cash Memo)' },
            ]}
          />
          <div className="grid-2">
            <div>
              <label className="field-label">Store GSTIN</label>
              <input className="input mono" value={form.gstin || ''} onChange={(e) => setForm({ ...form, gstin: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Merchant UPI VPA</label>
              <input className="input mono" value={form.upi_vpa || ''} onChange={(e) => setForm({ ...form, upi_vpa: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="field-label">DPDP Grievance Contact</label>
            <input className="input" value={form.grievance_contact || ''} onChange={(e) => setForm({ ...form, grievance_contact: e.target.value })} />
          </div>
          <div className="py-1">
            <Switch
              size="md"
              color="#12B76A"
              label="Home Delivery Enabled"
              description="Controls WhatsApp template wording across Morning Queue"
              checked={Boolean(form.delivery_enabled)}
              onChange={(checked) => setForm({ ...form, delivery_enabled: checked })}
            />
          </div>
          <div className="row-flex justify-end">
            <GlassButton
              type="submit"
              size="md"
              material="tinted"
              className="bg-[#175CD3] text-white"
              icon={<Save />}
              iconPosition="start"
            >
              Save Store Config
            </GlassButton>
          </div>
        </form>

        {/* Perpetual Licence & AES-256 Backups */}
        <div className="surface surface-pad flex flex-col gap-3">
          <h3>Fallback Perpetual Licence &amp; Encrypted Backups</h3>
          <div className="banner banner-green">
            <div>
              <strong>{storeData.licence.edition}</strong> · Key <span className="mono">{storeData.licence.key_id}</span>
              <div className="mt-0.5 text-xs">
                Statutory GST Updates: <strong>{storeData.licence.statutory_updates}</strong> · Transfers: {storeData.licence.transfers_used}/{storeData.licence.transfers_max} · Billing never locks out.
              </div>
            </div>
            <CheckCircle2 size={18} />
          </div>

          <div className="grid-2">
            <div>
              <label className="field-label">Backup Passphrase</label>
              <input type="password" className="input" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Verified Recovery Key</label>
              <input className="input mono" value={recoveryKey} onChange={(e) => setRecoveryKey(e.target.value)} />
            </div>
          </div>

          <div className="row-flex gap-2.5">
            <GlassActionButton
              material="tinted"
              className="bg-[#12B76A] text-white"
              pendingLabel="Encrypting…"
              successLabel="Backup Saved"
              resetAfter={2200}
              onAction={createEncryptedBackup}
              onActionError={(e: any) => onNotify(e?.message || 'Backup failed', 'error')}
            >
              Create AES-256 Backup
            </GlassActionButton>
            <GlassButton
              size="md"
              material="clear"
              icon={<DatabaseBackup />}
              iconPosition="start"
              onClick={async () => {
                const s = await apiFetch('/api/v1/backups/snapshot', { method: 'POST' });
                onNotify(`Local WAL snapshot saved: ${s.filename}`, 'success');
                loadAll();
              }}
            >
              Quick Snapshot
            </GlassButton>
          </div>

          <div className="max-h-[120px] overflow-y-auto text-xs">
            {backups.map((b) => (
              <div key={b.filename} className="row-flex justify-between border-b border-slate-200 py-1.5">
                <span className="mono">{b.filename} ({formatBytes(b.size_bytes)})</span>
                {b.kind === 'encrypted_backup' && (
                  <a href={apiUrl(`/api/v1/backups/download/${b.filename}`)} className="chip-btn">Download</a>
                )}
              </div>
            ))}
          </div>

          <div className="mt-1 border-t border-slate-200 pt-3">
            <div className="field-label text-[#D92D20]">Danger Zone · Demo Dataset Reset</div>
            <div className="max-w-sm">
              <GlassSlideToConfirm
                size="sm"
                fillClassName="bg-[#D92D20] text-white"
                icon={<RotateCcw size={15} />}
                pendingLabel="Resetting store…"
                successLabel="Demo Store Reset"
                resetAfter={2200}
                onConfirm={async () => {
                  await apiFetch('/api/v1/demo/reset', { method: 'POST' });
                  onNotify('Demo store reset to fresh Jaipur kirana dataset', 'success');
                  onStoreUpdated();
                  loadAll();
                }}
              >
                Slide to reset demo store
              </GlassSlideToConfirm>
            </div>
          </div>
        </div>
      </div>

      {/* Printable DPDP Counter Poster + Breach Workflow */}
      <div className="grid-2">
        <div className="dpdp-poster">
          <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <h3>DPDP Counter Privacy Notice (Printable Poster)</h3>
            <button type="button" className="btn btn-sm no-print" onClick={() => window.print()}>
              <Printer size={14} />
              <span>Print Poster</span>
            </button>
          </div>
          <p style={{ fontSize: 'var(--fs-md)', lineHeight: 1.6 }}>
            <strong>आपकी जानकारी, आपकी दुकान में।</strong> हम आपका नाम और मोबाइल नंबर सिर्फ बिलिंग, उधार हिसाब, और (आपकी मर्ज़ी हो तो) WhatsApp पर सामान की याद दिलाने के लिए इस दुकान के कंप्यूटर में सुरक्षित (encrypted) रखते हैं। यह किसी कंपनी या इंटरनेट सर्वर पर नहीं जाता। रिमाइंडर बंद करवाने या अपनी जानकारी हटवाने के लिए दुकान पर बताएं या WhatsApp पर <strong>&quot;STOP&quot;</strong> लिखें।
          </p>
          <p style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)', marginTop: 10 }}>
            Grievance Contact (DPDP Data Fiduciary): <strong>{form.grievance_contact}</strong>
          </p>
        </div>

        <div className="surface surface-pad">
          <div className="row-flex" style={{ marginBottom: 10 }}>
            <ShieldAlert size={18} color="var(--red)" />
            <h3>DPDP Breach Checklist &amp; Notice Generator</h3>
          </div>
          <form onSubmit={logBreachIncident} style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
            <input className="input input-sm" value={breachType} onChange={(e) => setBreachType(e.target.value)} />
            <textarea className="textarea" rows={2} value={breachSummary} onChange={(e) => setBreachSummary(e.target.value)} />
            <button type="submit" className="btn btn-sm btn-danger" style={{ alignSelf: 'flex-start' }}>
              Log Incident &amp; Draft Board / Customer Notices
            </button>
          </form>
          {breaches.slice(0, 1).map((inc) => (
            <div key={inc.id} className="surface-subtle" style={{ padding: 10, fontSize: 'var(--fs-xs)' }}>
              <strong>Draft Data Protection Board Intimation:</strong>
              <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-mono)', margin: '6px 0' }}>{inc.board_notice_draft}</pre>
              <strong>Hindi Customer Notice:</strong>
              <div style={{ marginTop: 4 }}>{inc.customer_notice_draft}</div>
            </div>
          ))}
        </div>
      </div>

      <OnboardingWizard
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        store={form}
        onUpdated={loadAll}
      />
    </div>
  );
};
