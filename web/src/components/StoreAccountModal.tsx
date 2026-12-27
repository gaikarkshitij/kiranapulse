import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Building2,
  Check,
  ExternalLink,
  LogOut,
  Plus,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { MotionModal } from '@/components/motion/MotionPrimitives';
import { getInitials } from '@/lib/avatar';
import {
  firebaseEnabled,
  getStandaloneBrowserUrl,
  isEmbeddedIframe,
} from '@/lib/firebase';
import {
  INDIAN_STATE_CODES,
  type CreateKiranaStoreInput,
  type KiranaStoreAccount,
  type StoreLang,
  type StoreTaxMode,
  validateStoreInput,
} from '@/lib/storeAccounts';

interface StoreAccountModalProps {
  open: boolean;
  initialMode?: 'accounts' | 'create';
  onClose: () => void;
  firebaseUser: User | null;
  authLoading: boolean;
  authError: string | null;
  showBrowserFallback: boolean;
  stores: KiranaStoreAccount[];
  activeStoreId: string | null;
  switchingStoreId: string | null;
  onSignInWithGoogle: () => Promise<User | null>;
  onSignOut: () => Promise<void>;
  onSelectStore: (store: KiranaStoreAccount | null) => Promise<void>;
  onCreateStore: (
    input: CreateKiranaStoreInput,
    pins: { ownerPin: string; helperPin: string },
  ) => Promise<void>;
  onDeleteStore: (store: KiranaStoreAccount) => Promise<void>;
}

const GoogleBadgeIcon: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c6.9 0 9.1-4.8 9.1-7.3 0-.5-.1-.9-.1-1.3H12z"
    />
  </svg>
);

export const StoreAccountModal: React.FC<StoreAccountModalProps> = ({
  open,
  initialMode = 'accounts',
  onClose,
  firebaseUser,
  authLoading,
  authError,
  showBrowserFallback,
  stores,
  activeStoreId,
  switchingStoreId,
  onSignInWithGoogle,
  onSignOut,
  onSelectStore,
  onCreateStore,
  onDeleteStore,
}) => {
  const [mode, setMode] = useState<'accounts' | 'create'>(initialMode);
  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [stateCode, setStateCode] = useState('08');
  const [taxMode, setTaxMode] = useState<StoreTaxMode>('regular');
  const [gstin, setGstin] = useState('');
  const [upiVpa, setUpiVpa] = useState('');
  const [lang, setLang] = useState<StoreLang>('hinglish');
  const [deliveryEnabled, setDeliveryEnabled] = useState(true);
  const [seedSampleCatalog, setSeedSampleCatalog] = useState(true);
  const [ownerPin, setOwnerPin] = useState('1234');
  const [helperPin, setHelperPin] = useState('0000');
  const [formErr, setFormErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const embedded = isEmbeddedIframe();
  const standaloneUrl = getStandaloneBrowserUrl();

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setFormErr(null);
      setConfirmDeleteId(null);
      if (firebaseUser?.displayName && !ownerName) {
        setOwnerName(firebaseUser.displayName.slice(0, 80));
      }
    }
  }, [open, initialMode, firebaseUser]);

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormErr(null);

    const payload: CreateKiranaStoreInput = {
      name: name.trim(),
      ownerName: ownerName.trim(),
      phone: phone.trim(),
      address: address.trim(),
      stateCode: stateCode.trim(),
      gstin: gstin.trim().toUpperCase(),
      taxMode,
      upiVpa: upiVpa.trim(),
      lang,
      deliveryEnabled,
      seedSampleCatalog,
    };

    const validationError = validateStoreInput(payload);
    if (validationError) {
      setFormErr(validationError);
      return;
    }
    if (ownerPin.length < 4 || ownerPin.length > 8 || helperPin.length < 4 || helperPin.length > 8) {
      setFormErr('Owner PIN and Helper PIN must each be 4–8 digits.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateStore(payload, { ownerPin, helperPin });
      setName('');
      setPhone('');
      setAddress('');
      setGstin('');
      setUpiVpa('');
      setMode('accounts');
      onClose();
    } catch (err: any) {
      setFormErr(err?.message || 'Could not create Kirana store account.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <MotionModal open={open} onClose={onClose} ariaLabel="Kirana Store Accounts & Google Sign-In" maxWidth={660}>
      <div className="modal-header">
        <div className="row-flex">
          <Store size={19} className="text-[#175CD3]" />
          <div>
            <h3 style={{ margin: 0 }}>
              {mode === 'create' ? 'Create New Kirana Store Account' : 'Kirana Store Accounts'}
            </h3>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Sign in with Google to create &amp; manage isolated Kirana stores across devices.
            </div>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={onClose}
          aria-label="Close store accounts modal"
        >
          <X size={16} />
        </button>
      </div>

      {/* Mode Switcher Tabs */}
      <div className="row-flex" style={{ gap: 8, marginBottom: 14 }}>
        <button
          type="button"
          id="tab-my-stores"
          className={`btn btn-sm ${mode === 'accounts' ? 'btn-primary' : ''}`}
          onClick={() => setMode('accounts')}
        >
          <Building2 size={14} /> My Stores ({stores.length})
        </button>
        <button
          type="button"
          id="tab-create-store"
          className={`btn btn-sm ${mode === 'create' ? 'btn-primary' : ''}`}
          onClick={() => setMode('create')}
        >
          <Plus size={14} /> Create New Kirana Store
        </button>
      </div>

      {!firebaseEnabled && (
        <div className="banner banner-amber" style={{ marginBottom: 12 }}>
          Cloud accounts are running in local-only mode (no <code>firebase-applet-config.json</code> found).
          Add your Firebase config to enable Google Sign-In and multi-store cloud accounts.
        </div>
      )}

      {(embedded || showBrowserFallback) && firebaseEnabled && (
        <div className="banner banner-blue" style={{ marginBottom: 12 }}>
          <div className="row-flex" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span>
              Google Sign-In popups work best in a full browser tab (outside embedded preview frames).
            </span>
            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-primary"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={13} /> Open in Browser to Sign In
            </a>
          </div>
        </div>
      )}

      {authError && (
        <div className="banner banner-red" style={{ marginBottom: 12 }}>
          {authError}
        </div>
      )}

      {mode === 'accounts' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Google Account Card */}
          <div className="account-identity-card">
            {firebaseUser ? (
              <div className="row-flex" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div className="row-flex" style={{ gap: 10 }}>
                  {firebaseUser.photoURL ? (
                    <img
                      src={firebaseUser.photoURL}
                      alt={firebaseUser.displayName || 'Google user'}
                      className="account-avatar-img"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="account-avatar-fallback">
                      {getInitials(firebaseUser.displayName || firebaseUser.email || 'KP')}
                    </div>
                  )}
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                      {firebaseUser.displayName || 'Kirana Store Owner'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {firebaseUser.email} · <span style={{ color: '#059669', fontWeight: 600 }}>Google Verified</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  id="btn-google-signout"
                  className="btn btn-sm"
                  onClick={() => void onSignOut()}
                >
                  <LogOut size={14} /> Sign Out
                </button>
              </div>
            ) : (
              <div className="row-flex" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>
                    Create Your Own Kirana Store Account
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    Sign in with Google to save your store profile in Cloud Firestore and get your own isolated POS &amp; Udhaar workspace.
                  </div>
                </div>
                <GlassButton
                  id="btn-modal-google-signin"
                  size="md"
                  material="tinted"
                  className="bg-[#0F1A2E] text-white"
                  disabled={!firebaseEnabled || authLoading}
                  onClick={() => void onSignInWithGoogle()}
                >
                  <span className="row-flex" style={{ gap: 7 }}>
                    <GoogleBadgeIcon />
                    {authLoading ? 'Signing in…' : 'Continue with Google'}
                  </span>
                </GlassButton>
              </div>
            )}
          </div>

          {/* Signed-in Owner's Kirana Stores */}
          {firebaseUser && (
            <div>
              <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <span className="field-label" style={{ margin: 0 }}>
                  Your Kirana Stores ({stores.length})
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => setMode('create')}
                >
                  <Plus size={14} /> New Kirana Store
                </button>
              </div>

              {stores.length === 0 ? (
                <div className="empty-store-callout">
                  <Sparkles size={18} className="text-[#175CD3]" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                      No Kirana store created yet
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                      Click <strong>New Kirana Store</strong> to set up your shop name, GST mode, UPI QR, and counter catalog in seconds.
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {stores.map((s) => {
                    const isActive = activeStoreId === s.storeId;
                    const isBusy = switchingStoreId === s.storeId;
                    return (
                      <div
                        key={s.storeId}
                        className={`store-list-row ${isActive ? 'active' : ''}`}
                      >
                        <div className="row-flex" style={{ gap: 10, minWidth: 0, flex: 1 }}>
                          <div className="nav-business-avatar">{getInitials(s.name)}</div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="row-flex" style={{ gap: 6, flexWrap: 'wrap' }}>
                              <strong className="truncate">{s.name}</strong>
                              <span className="badge badge-accent">{s.taxMode.toUpperCase()} GST</span>
                              {isActive && (
                                <span className="badge badge-green">
                                  <Check size={11} /> Active
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                              {s.ownerName} · {s.phone} · State {s.stateCode}
                              {s.gstin ? ` · GSTIN ${s.gstin}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="row-flex" style={{ gap: 6 }}>
                          {!isActive && (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={Boolean(switchingStoreId)}
                              onClick={async () => {
                                await onSelectStore(s);
                                onClose();
                              }}
                            >
                              {isBusy ? 'Opening…' : 'Open Store'}
                            </button>
                          )}
                          {confirmDeleteId === s.storeId ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              disabled={Boolean(switchingStoreId)}
                              onClick={async () => {
                                await onDeleteStore(s);
                                setConfirmDeleteId(null);
                              }}
                            >
                              Confirm Delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              title="Delete Kirana store account"
                              aria-label={`Delete ${s.name}`}
                              onClick={() => setConfirmDeleteId(s.storeId)}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Built-in Public Demo Store Option */}
          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              Sandbox / Demo Store
            </div>
            <div className={`store-list-row ${!activeStoreId ? 'active' : ''}`}>
              <div className="row-flex" style={{ gap: 10, minWidth: 0, flex: 1 }}>
                <div
                  className="nav-business-avatar"
                  style={{ background: 'linear-gradient(135deg, #2563EB 0%, #0F1A2E 100%)' }}
                >
                  SK
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="row-flex" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <strong>Sharma Kirana &amp; General Store (Demo)</strong>
                    <span className="badge">53 SKUs · 30 Households · 150-Day Holdout Lab</span>
                    {!activeStoreId && (
                      <span className="badge badge-green">
                        <Check size={11} /> Active
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    Explore billing, Udhaar ledger, GST exports &amp; Digital Accountant without sign-in.
                  </div>
                </div>
              </div>
              {activeStoreId && (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={Boolean(switchingStoreId)}
                  onClick={async () => {
                    await onSelectStore(null);
                    onClose();
                  }}
                >
                  Switch to Demo
                </button>
              )}
            </div>
          </div>

          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={14} className="text-[#059669]" />
            Store accounts are owner-isolated in Cloud Firestore &amp; verified via Firebase Auth ID tokens on every store API call.
          </div>
        </div>
      ) : (
        <form onSubmit={handleCreateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="grid-2" style={{ gap: 10 }}>
            <div>
              <label className="field-label" htmlFor="new-store-name">
                Kirana Store Name *
              </label>
              <input
                id="new-store-name"
                className="input"
                required
                minLength={2}
                maxLength={100}
                placeholder="e.g. Mahalaxmi Kirana & General Store"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
            </div>

            <div>
              <label className="field-label" htmlFor="new-store-owner">
                Owner / Proprietor Name *
              </label>
              <input
                id="new-store-owner"
                className="input"
                required
                minLength={2}
                maxLength={80}
                placeholder="e.g. Rajesh Gupta"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="new-store-phone">
                Shop Mobile / WhatsApp *
              </label>
              <input
                id="new-store-phone"
                className="input mono"
                required
                minLength={10}
                maxLength={15}
                placeholder="9829011223"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="new-store-state">
                GST State Code *
              </label>
              <select
                id="new-store-state"
                className="select"
                value={stateCode}
                onChange={(e) => setStateCode(e.target.value)}
              >
                {INDIAN_STATE_CODES.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="field-label" htmlFor="new-store-address">
              Shop Address &amp; City *
            </label>
            <input
              id="new-store-address"
              className="input"
              required
              minLength={3}
              maxLength={250}
              placeholder="Shop 12, Main Market, Sector 4, Jaipur 302017"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>

          <div className="grid-2" style={{ gap: 10 }}>
            <div>
              <label className="field-label" htmlFor="new-store-tax">
                GST Mode *
              </label>
              <select
                id="new-store-tax"
                className="select"
                value={taxMode}
                onChange={(e) => setTaxMode(e.target.value as StoreTaxMode)}
              >
                <option value="unregistered">Unregistered (Bill of Supply / Non-GST)</option>
                <option value="composition">Composition Scheme (Flat 1%)</option>
                <option value="regular">Regular GST (CGST + SGST + GSTR-1)</option>
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="new-store-gstin">
                GSTIN (Optional — 15 chars)
              </label>
              <input
                id="new-store-gstin"
                className="input mono"
                maxLength={15}
                placeholder="08AABCS1429B1Z5"
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="new-store-upi">
                Store UPI ID / VPA (Optional)
              </label>
              <input
                id="new-store-upi"
                className="input mono"
                maxLength={80}
                placeholder="mykirana@okaxis"
                value={upiVpa}
                onChange={(e) => setUpiVpa(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="new-store-lang">
                Default Language
              </label>
              <select
                id="new-store-lang"
                className="select"
                value={lang}
                onChange={(e) => setLang(e.target.value as StoreLang)}
              >
                <option value="hinglish">Hinglish (English + Hindi)</option>
                <option value="hindi">हिन्दी (Hindi)</option>
                <option value="english">English</option>
              </select>
            </div>
          </div>

          <div className="grid-2" style={{ gap: 10 }}>
            <div>
              <label className="field-label" htmlFor="new-store-owner-pin">
                Counter Owner PIN (4–8 digits)
              </label>
              <input
                id="new-store-owner-pin"
                type="password"
                inputMode="numeric"
                className="input mono"
                minLength={4}
                maxLength={8}
                value={ownerPin}
                onChange={(e) => setOwnerPin(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="new-store-helper-pin">
                Counter Helper PIN (4–8 digits)
              </label>
              <input
                id="new-store-helper-pin"
                type="password"
                inputMode="numeric"
                className="input mono"
                minLength={4}
                maxLength={8}
                value={helperPin}
                onChange={(e) => setHelperPin(e.target.value)}
              />
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: '12px 14px',
              borderRadius: 12,
              background: 'rgba(15, 26, 46, 0.04)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <Switch
              size="md"
              color="#175CD3"
              label="Pre-load 53 Indian Kirana Starter SKUs (loose 0% & packed 5%/18%/40%)"
              description="Adds common Atta, Sugar, Dal, Rice, Oil & FMCG items with GST 2.0 HSN slabs (starts with 0 bills & 0 customers)."
              checked={seedSampleCatalog}
              onChange={(checked) => setSeedSampleCatalog(checked)}
            />
            <Switch
              size="md"
              color="#12B76A"
              label="Home Delivery Enabled"
              description="Shows delivery badge & WhatsApp delivery slot templates."
              checked={deliveryEnabled}
              onChange={(checked) => setDeliveryEnabled(checked)}
            />
          </div>

          {formErr && <div className="banner banner-red">{formErr}</div>}

          <div className="row-flex" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn" onClick={() => setMode('accounts')} disabled={submitting}>
              Cancel
            </button>
            <GlassButton
              id="btn-submit-create-store"
              type="submit"
              size="md"
              material="tinted"
              className="bg-[#175CD3] text-white"
              disabled={!firebaseEnabled || submitting || authLoading}
            >
              <span className="row-flex" style={{ gap: 7 }}>
                {!firebaseUser && <GoogleBadgeIcon />}
                {submitting
                  ? 'Creating Store…'
                  : firebaseUser
                    ? 'Create Kirana Store'
                    : 'Sign in with Google & Create Store'}
              </span>
            </GlassButton>
          </div>
        </form>
      )}
    </MotionModal>
  );
};
