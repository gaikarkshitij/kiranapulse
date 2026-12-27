import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  KeyRound,
  LogOut,
  Mail,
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
  onSignInWithEmail: (email: string, password: string) => Promise<User | null>;
  onSignUpWithEmail: (name: string, email: string, password: string) => Promise<User | null>;
  onResetPassword: (email: string) => Promise<boolean>;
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
  onSignInWithEmail,
  onSignUpWithEmail,
  onResetPassword,
  onSignOut,
  onSelectStore,
  onCreateStore,
  onDeleteStore,
}) => {
  const [mode, setMode] = useState<'accounts' | 'create'>(initialMode);

  // Email/Password Auth form state
  const [emailMode, setEmailMode] = useState<'signin' | 'signup'>('signin');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authLocalErr, setAuthLocalErr] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  // Simplified Store Create form state (5 essential fields + collapsible optional details)
  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [stateCode, setStateCode] = useState('08');
  const [taxMode, setTaxMode] = useState<StoreTaxMode>('unregistered');
  const [gstin, setGstin] = useState('');
  const [upiVpa, setUpiVpa] = useState('');
  const [lang, setLang] = useState<StoreLang>('hinglish');
  const [deliveryEnabled, setDeliveryEnabled] = useState(true);
  const [seedSampleCatalog, setSeedSampleCatalog] = useState(true);
  const [ownerPin, setOwnerPin] = useState('1234');
  const [helperPin, setHelperPin] = useState('0000');
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);

  const [formErr, setFormErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const embedded = isEmbeddedIframe();
  const standaloneUrl = getStandaloneBrowserUrl();

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setFormErr(null);
      setAuthLocalErr(null);
      setResetSent(false);
      setConfirmDeleteId(null);
      if (firebaseUser?.displayName && !ownerName) {
        setOwnerName(firebaseUser.displayName.slice(0, 80));
      }
    }
  }, [open, initialMode, firebaseUser]);

  async function handleEmailAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthLocalErr(null);
    setResetSent(false);
    const cleanEmail = authEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthLocalErr('Please enter a valid email address.');
      return;
    }
    if (authPassword.length < 6) {
      setAuthLocalErr('Password must be at least 6 characters.');
      return;
    }
    if (emailMode === 'signup') {
      if (authName.trim().length < 2) {
        setAuthLocalErr('Please enter your name (at least 2 characters).');
        return;
      }
      const user = await onSignUpWithEmail(authName.trim(), cleanEmail, authPassword);
      if (user) {
        setAuthPassword('');
        if (!ownerName) setOwnerName(authName.trim().slice(0, 80));
      }
    } else {
      const user = await onSignInWithEmail(cleanEmail, authPassword);
      if (user) {
        setAuthPassword('');
      }
    }
  }

  async function handleForgotPassword() {
    setAuthLocalErr(null);
    setResetSent(false);
    const ok = await onResetPassword(authEmail.trim());
    if (ok) setResetSent(true);
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormErr(null);

    if (!firebaseUser) {
      setFormErr('Please sign in with Email/Password or Google on the "My Shops" tab first.');
      setMode('accounts');
      return;
    }

    const payload: CreateKiranaStoreInput = {
      name: name.trim(),
      ownerName: ownerName.trim(),
      phone: phone.trim(),
      address: address.trim() || 'Main Market, India',
      stateCode: stateCode.trim() || '08',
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
      setShowOptionalDetails(true);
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
      setFormErr(err?.message || 'Could not create Kirana shop account.');
    } finally {
      setSubmitting(false);
    }
  }

  const isGoogleProvider = Boolean(
    firebaseUser?.providerData?.some((p) => p.providerId === 'google.com'),
  );

  return (
    <MotionModal open={open} onClose={onClose} ariaLabel="Sign In & Kirana Shop Accounts" maxWidth={620}>
      <div className="modal-header">
        <div className="row-flex">
          <Store size={19} className="text-[#175CD3]" />
          <div>
            <h3 style={{ margin: 0 }}>
              {mode === 'create' ? 'Create Your Kirana Shop' : 'Sign In & My Shops'}
            </h3>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Sign in with Email &amp; Password or Google to save your shop data across devices.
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
          <Building2 size={14} /> {firebaseUser ? `My Shops (${stores.length})` : 'Sign In'}
        </button>
        <button
          type="button"
          id="tab-create-store"
          className={`btn btn-sm ${mode === 'create' ? 'btn-primary' : ''}`}
          onClick={() => setMode('create')}
        >
          <Plus size={14} /> New Kirana Shop
        </button>
      </div>

      {!firebaseEnabled && (
        <div className="banner banner-amber" style={{ marginBottom: 12 }}>
          Cloud accounts are running in local-only mode (no <code>firebase-applet-config.json</code> found).
          Add your Firebase config to enable Email/Password and Google Sign-In.
        </div>
      )}

      {(embedded || showBrowserFallback) && firebaseEnabled && (
        <div className="banner banner-blue" style={{ marginBottom: 12 }}>
          <div className="row-flex" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span>
              Google Sign-In popups work best in a full browser tab (or use Email &amp; Password below!).
            </span>
            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-primary"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={13} /> Open in Browser
            </a>
          </div>
        </div>
      )}

      {(authError || authLocalErr) && (
        <div className="banner banner-red" style={{ marginBottom: 12 }}>
          {authLocalErr || authError}
        </div>
      )}

      {resetSent && (
        <div className="banner banner-green" style={{ marginBottom: 12 }}>
          Password reset link sent to <strong>{authEmail.trim()}</strong>. Check your inbox.
        </div>
      )}

      {mode === 'accounts' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Account Card: Signed-in Profile OR Email/Password + Google Sign-In */}
          <div className="account-identity-card">
            {firebaseUser ? (
              <div className="row-flex" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div className="row-flex" style={{ gap: 10 }}>
                  {firebaseUser.photoURL ? (
                    <img
                      src={firebaseUser.photoURL}
                      alt={firebaseUser.displayName || 'Shop owner'}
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
                      {firebaseUser.displayName || 'Kirana Shop Owner'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {firebaseUser.email} ·{' '}
                      <span style={{ color: '#059669', fontWeight: 600 }}>
                        {isGoogleProvider ? 'Google Account' : 'Email Account'}
                      </span>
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
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="row-flex" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                    {emailMode === 'signin' ? 'Sign In to Your Shop Account' : 'Create Free Owner Account'}
                  </div>
                  <div className="row-flex" style={{ gap: 6 }}>
                    <button
                      type="button"
                      id="btn-auth-mode-signin"
                      className={`btn btn-sm ${emailMode === 'signin' ? 'btn-primary' : ''}`}
                      onClick={() => {
                        setEmailMode('signin');
                        setAuthLocalErr(null);
                      }}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      id="btn-auth-mode-signup"
                      className={`btn btn-sm ${emailMode === 'signup' ? 'btn-primary' : ''}`}
                      onClick={() => {
                        setEmailMode('signup');
                        setAuthLocalErr(null);
                      }}
                    >
                      Register
                    </button>
                  </div>
                </div>

                {/* Email & Password Form */}
                <form onSubmit={handleEmailAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  {emailMode === 'signup' && (
                    <div>
                      <label className="field-label" htmlFor="auth-owner-name">
                        Your Name
                      </label>
                      <input
                        id="auth-owner-name"
                        type="text"
                        className="input"
                        required
                        minLength={2}
                        maxLength={80}
                        placeholder="e.g. Rajesh Gupta"
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                      />
                    </div>
                  )}
                  <div className="grid-2" style={{ gap: 9 }}>
                    <div>
                      <label className="field-label" htmlFor="auth-email">
                        Email Address
                      </label>
                      <input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        className="input"
                        required
                        placeholder="owner@myshop.com"
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="auth-password">
                        Password
                      </label>
                      <input
                        id="auth-password"
                        type="password"
                        autoComplete={emailMode === 'signin' ? 'current-password' : 'new-password'}
                        className="input"
                        required
                        minLength={6}
                        placeholder="Min 6 characters"
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="row-flex" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 2 }}>
                    {emailMode === 'signin' ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        style={{ padding: '0 4px', fontSize: '0.76rem', color: 'var(--accent)' }}
                        disabled={authLoading}
                        onClick={() => void handleForgotPassword()}
                      >
                        <KeyRound size={12} /> Forgot password?
                      </button>
                    ) : (
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                        Free for first 100 shops · No credit card
                      </span>
                    )}

                    <GlassButton
                      id="btn-email-auth-submit"
                      type="submit"
                      size="md"
                      material="tinted"
                      className="bg-[#175CD3] text-white"
                      disabled={!firebaseEnabled || authLoading}
                    >
                      <span className="row-flex" style={{ gap: 6 }}>
                        <Mail size={14} />
                        {authLoading
                          ? 'Please wait…'
                          : emailMode === 'signin'
                            ? 'Sign In with Email'
                            : 'Create Account'}
                      </span>
                    </GlassButton>
                  </div>
                </form>

                {/* Divider */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
                  <span>OR</span>
                  <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
                </div>

                {/* Google Sign-In */}
                <GlassButton
                  id="btn-modal-google-signin"
                  size="md"
                  material="tinted"
                  className="w-full bg-[#0F1A2E] text-white"
                  disabled={!firebaseEnabled || authLoading}
                  onClick={() => void onSignInWithGoogle()}
                >
                  <span className="row-flex" style={{ gap: 7, justifyContent: 'center' }}>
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
                  Your Kirana Shops ({stores.length})
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => setMode('create')}
                >
                  <Plus size={14} /> Add New Shop
                </button>
              </div>

              {stores.length === 0 ? (
                <div className="empty-store-callout">
                  <Sparkles size={18} className="text-[#175CD3]" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                      Set up your Kirana shop in 15 seconds
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                      Click <strong>Add New Shop</strong> and enter just your shop name and phone number to start billing.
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
                              <span className="badge badge-accent">{s.taxMode.toUpperCase()}</span>
                              {isActive && (
                                <span className="badge badge-green">
                                  <Check size={11} /> Active
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                              {s.ownerName} · {s.phone}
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
                              {isBusy ? 'Opening…' : 'Open Shop'}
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
                              title="Delete shop account"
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
              Demo Shop (Try Without Signing In)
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
                    {!activeStoreId && (
                      <span className="badge badge-green">
                        <Check size={11} /> Active
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    Try billing, Udhaar ledger &amp; GST reports right away with sample items.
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
                  Open Demo
                </button>
              )}
            </div>
          </div>

          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={14} className="text-[#059669]" />
            Your shop data is private to your account and secured with Firebase Auth.
          </div>
        </div>
      ) : (
        /* Simplified Quick Shop Creation Form */
        <form onSubmit={handleCreateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!firebaseUser && (
            <div className="banner banner-blue" style={{ fontSize: '0.8rem' }}>
              <div className="row-flex" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span>Sign in with Email or Google first to save your new shop.</span>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => setMode('accounts')}
                >
                  Go to Sign In
                </button>
              </div>
            </div>
          )}

          <div className="grid-2" style={{ gap: 10 }}>
            <div>
              <label className="field-label" htmlFor="new-store-name">
                Shop Name *
              </label>
              <input
                id="new-store-name"
                className="input"
                required
                minLength={2}
                maxLength={100}
                placeholder="e.g. Mahalaxmi Kirana Store"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
            </div>

            <div>
              <label className="field-label" htmlFor="new-store-owner">
                Owner Name *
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
                Mobile / WhatsApp Number *
              </label>
              <input
                id="new-store-phone"
                className="input mono"
                required
                minLength={10}
                maxLength={15}
                placeholder="10-digit shop mobile number"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="new-store-tax">
                Shop GST Type *
              </label>
              <select
                id="new-store-tax"
                className="select"
                value={taxMode}
                onChange={(e) => setTaxMode(e.target.value as StoreTaxMode)}
              >
                <option value="unregistered">Small Shop — No GST (Retail Memo)</option>
                <option value="composition">Composition GST (1% Quarterly)</option>
                <option value="regular">Regular GST (MRP Inclusive + GSTR-1)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="field-label" htmlFor="new-store-address">
              City / Market Address *
            </label>
            <input
              id="new-store-address"
              className="input"
              required
              minLength={3}
              maxLength={250}
              placeholder="e.g. Main Market, Sector 4, Jaipur"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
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
              label="Pre-load 53 common Kirana items (Atta, Dal, Sugar, Oil, FMCG)"
              description="Ready to bill immediately at MRP or discount (starts with 0 bills & 0 customers)."
              checked={seedSampleCatalog}
              onChange={(checked) => setSeedSampleCatalog(checked)}
            />
            <Switch
              size="md"
              color="#12B76A"
              label="Home Delivery Enabled"
              description="Shows delivery badge & WhatsApp delivery options."
              checked={deliveryEnabled}
              onChange={(checked) => setDeliveryEnabled(checked)}
            />
          </div>

          {/* Collapsible Optional Details (keeps signup super simple!) */}
          <div
            style={{
              borderRadius: 12,
              border: '1px solid var(--border-subtle)',
              padding: '10px 12px',
              background: '#FAFAFC',
            }}
          >
            <button
              type="button"
              className="row-flex w-full justify-between"
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-primary)' }}
              onClick={() => setShowOptionalDetails((v) => !v)}
            >
              <span>Optional: GSTIN, UPI ID, State, Language &amp; Staff PINs</span>
              {showOptionalDetails ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>

            {showOptionalDetails && (
              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="grid-2" style={{ gap: 10 }}>
                  <div>
                    <label className="field-label" htmlFor="new-store-state">
                      State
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
                  <div>
                    <label className="field-label" htmlFor="new-store-lang">
                      App Language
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
                      Shop UPI ID (Optional)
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
                    <label className="field-label" htmlFor="new-store-owner-pin">
                      Owner PIN (4–8 digits)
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
                      Staff / Helper PIN (4–8 digits)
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
              </div>
            )}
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
              {submitting
                ? 'Creating Shop…'
                : firebaseUser
                  ? 'Create My Shop'
                  : 'Sign In First to Create Shop'}
            </GlassButton>
          </div>
        </form>
      )}
    </MotionModal>
  );
};
