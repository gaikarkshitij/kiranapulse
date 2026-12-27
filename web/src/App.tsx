import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Layout, type NavTab } from '@/components/Layout';
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast';
import { OPERATE_EASE } from '@/components/motion/MotionPrimitives';
import { PinLockModal } from '@/components/PinLockModal';
import { StoreAccountModal } from '@/components/StoreAccountModal';
import { type UiLang } from '@/i18n/translations';
import {
  apiFetch,
  setActiveStoreContext,
  setActiveUserId,
  setAuthTokenProvider,
  setTenantResyncHandler,
} from '@/lib/api';
import {
  auth,
  createGoogleProvider,
  firebaseEnabled,
  normalizeLocalhostBeforePopup,
} from '@/lib/firebase';
import {
  createKiranaStoreAccount,
  deleteKiranaStoreAccount,
  setUserActiveStoreId,
  subscribeOwnerStores,
  syncUserProfileDocs,
  updateKiranaStoreProfile,
  type CreateKiranaStoreInput,
  type KiranaStoreAccount,
  type StoreLang,
  type StoreTaxMode,
} from '@/lib/storeAccounts';
import { AiMunimPage } from '@/pages/AiMunimPage';
import { BillsReceiptsPage } from '@/pages/BillsReceiptsPage';
import { CounterPosPage } from '@/pages/CounterPosPage';
import { DocsPage } from '@/pages/DocsPage';
import { HomePage } from '@/pages/HomePage';
import { HouseholdsPage } from '@/pages/HouseholdsPage';
import { InventoryPage } from '@/pages/InventoryPage';
import { LiftLabPage } from '@/pages/LiftLabPage';
import { QueuePage } from '@/pages/QueuePage';
import { ReportsGstPage } from '@/pages/ReportsGstPage';
import { SettingsCompliancePage } from '@/pages/SettingsCompliancePage';

type PortalView = 'home' | 'docs' | 'app';

function readInitialPortalView(): PortalView {
  if (typeof window === 'undefined') return 'home';
  const hash = window.location.hash.toLowerCase();
  if (hash === '#app' || hash.startsWith('#app/')) return 'app';
  if (hash === '#docs') return 'docs';
  return 'home';
}

const POPUP_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/unauthorized-domain',
]);

export function App() {
  const [portalView, setPortalView] = useState<PortalView>(readInitialPortalView);
  const [activeTab, setActiveTab] = useState<NavTab>('pos');
  const [store, setStore] = useState<any>(null);
  const [activeUser, setActiveUser] = useState<{ id: number; name: string; role: 'owner' | 'helper' }>({
    id: 1,
    name: 'Ramesh Sharma',
    role: 'owner',
  });
  const [uiLang, setUiLang] = useState<UiLang>('hinglish');
  const [highContrast, setHighContrast] = useState(false);
  const [largeFont, setLargeFont] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [storeModalInitialMode, setStoreModalInitialMode] = useState<'accounts' | 'create'>('accounts');
  const [queueCount, setQueueCount] = useState(0);
  const [aiBadge, setAiBadge] = useState('Gemma AI Ready');
  const [pendingOrderToLoad, setPendingOrderToLoad] = useState<{ order: any; household: any } | null>(null);
  const [repeatBillToLoad, setRepeatBillToLoad] = useState<any | null>(null);

  // Firebase Google Sign-In & Multi-Store state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showBrowserFallback, setShowBrowserFallback] = useState(false);
  const [userStores, setUserStores] = useState<KiranaStoreAccount[]>([]);
  const [activeStoreId, setActiveStoreId] = useState<string | null>(null);
  const [switchingStoreId, setSwitchingStoreId] = useState<string | null>(null);
  const [storeSessionNonce, setStoreSessionNonce] = useState(0);

  const activeStoreAccountRef = useRef<KiranaStoreAccount | null>(null);
  const preferredStoreIdRef = useRef<string>('');
  const hasAutoActivatedStoreRef = useRef<boolean>(false);

  const navigatePortal = useCallback((view: PortalView, tab?: NavTab) => {
    setPortalView(view);
    if (tab) setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const nextHash = view === 'home' ? '#home' : view === 'docs' ? '#docs' : '#app';
      if (window.location.hash !== nextHash) {
        window.history.pushState(null, '', nextHash);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      setPortalView(readInitialPortalView());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const notify = useCallback((msg: string, kind: 'info' | 'success' | 'error' = 'info') => {
    if (kind === 'success') {
      toast.success(msg);
    } else if (kind === 'error') {
      toast.error(msg);
    } else {
      toast.info(msg);
    }
  }, []);

  const refreshGlobal = useCallback(async () => {
    try {
      const [sRes, qRes, aiRes] = await Promise.all([
        apiFetch('/api/v1/store'),
        apiFetch('/api/v1/replenishment/queue'),
        apiFetch('/api/v1/ai/status'),
      ]);
      setStore(sRes.store);
      if (sRes.active_user) {
        setActiveUser({
          id: sRes.active_user.id,
          name: sRes.active_user.name,
          role: sRes.active_user.role,
        });
      }
      setQueueCount((qRes.queue || []).length);
      setAiBadge(
        aiRes.effective_backend === 'cloud_gemma_api'
          ? `Cloud Gemma (${aiRes.cloud_gemma_model || 'gemma-4'})`
          : aiRes.effective_backend === 'local_deterministic'
            ? 'Gemma Ready (Rule Fallback)'
            : `Gemma 4 (${aiRes.effective_backend})`,
      );
    } catch {
      // silent during initial boot or store switch
    }
  }, []);

  const syncStoreToBackend = useCallback(
    async (
      account: KiranaStoreAccount,
      pins?: { ownerPin: string; helperPin: string },
    ): Promise<boolean> => {
      try {
        const res = await apiFetch(
          '/api/v1/tenant/sync',
          {
            method: 'POST',
            body: JSON.stringify({
              store_id: account.storeId,
              name: account.name,
              owner_name: account.ownerName,
              phone: account.phone,
              address: account.address,
              state_code: account.stateCode,
              gstin: account.gstin,
              tax_mode: account.taxMode,
              upi_vpa: account.upiVpa,
              lang: account.lang,
              delivery_enabled: account.deliveryEnabled,
              seed_sample_catalog: account.seedSampleCatalog,
              owner_pin: pins?.ownerPin || '1234',
              helper_pin: pins?.helperPin || '0000',
            }),
          },
          { skipStoreHeader: true, retryOnResync: false },
        );
        if (res?.active_user) {
          setActiveUserId(res.active_user.id);
          setActiveUser({
            id: res.active_user.id,
            name: res.active_user.name,
            role: res.active_user.role,
          });
        }
        return true;
      } catch (err: any) {
        notify(err?.message || 'Could not synchronize Kirana store workspace.', 'error');
        return false;
      }
    },
    [notify],
  );

  const activateStoreAccount = useCallback(
    async (
      account: KiranaStoreAccount | null,
      options: { persistSelection?: boolean; pins?: { ownerPin: string; helperPin: string }; silent?: boolean } = {},
    ) => {
      const targetId = account ? account.storeId : 'demo';
      setSwitchingStoreId(targetId);
      try {
        if (!account) {
          activeStoreAccountRef.current = null;
          setActiveStoreContext(null);
          setActiveStoreId(null);
          setActiveUserId(1);
          setPendingOrderToLoad(null);
          setRepeatBillToLoad(null);
          if (options.persistSelection && auth?.currentUser) {
            await setUserActiveStoreId(auth.currentUser.uid, '');
          }
          setStoreSessionNonce((n) => n + 1);
          await refreshGlobal();
          if (!options.silent) {
            notify('Switched to Demo Store (Sharma Kirana, Jaipur)', 'info');
          }
          return;
        }

        const synced = await syncStoreToBackend(account, options.pins);
        if (!synced) return;

        activeStoreAccountRef.current = account;
        setActiveStoreContext(account.storeId);
        setActiveStoreId(account.storeId);
        setActiveUserId(1);
        setPendingOrderToLoad(null);
        setRepeatBillToLoad(null);
        if (account.lang === 'hinglish' || account.lang === 'hindi' || account.lang === 'english') {
          setUiLang(account.lang);
        }
        if (options.persistSelection && auth?.currentUser) {
          await setUserActiveStoreId(auth.currentUser.uid, account.storeId);
        }
        setStoreSessionNonce((n) => n + 1);
        await refreshGlobal();
        if (!options.silent) {
          notify(`Active Kirana Store: ${account.name}`, 'success');
        }
      } finally {
        setSwitchingStoreId(null);
      }
    },
    [notify, refreshGlobal, syncStoreToBackend],
  );

  // Register Firebase ID token provider & Cloud Run cold-start auto-resync callback on api.ts
  useEffect(() => {
    setAuthTokenProvider(async () => {
      if (!auth?.currentUser) return null;
      try {
        return await auth.currentUser.getIdToken();
      } catch {
        return null;
      }
    });
    setTenantResyncHandler(async () => {
      const current = activeStoreAccountRef.current;
      if (!current || !auth?.currentUser) return false;
      return syncStoreToBackend(current);
    });
    return () => {
      setAuthTokenProvider(null);
      setTenantResyncHandler(null);
    };
  }, [syncStoreToBackend]);

  // Firebase Auth state + scoped Firestore stores subscription
  useEffect(() => {
    if (!firebaseEnabled || !auth) return;

    let unsubStores: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      unsubStores?.();
      unsubStores = null;
      hasAutoActivatedStoreRef.current = false;
      preferredStoreIdRef.current = '';
      setFirebaseUser(user);
      setAuthError(null);

      if (!user) {
        setUserStores([]);
        if (activeStoreAccountRef.current) {
          activeStoreAccountRef.current = null;
          setActiveStoreContext(null);
          setActiveStoreId(null);
          setActiveUserId(1);
          setStoreSessionNonce((n) => n + 1);
          await refreshGlobal();
        }
        return;
      }

      try {
        const persistedStoreId = await syncUserProfileDocs(user);
        preferredStoreIdRef.current = persistedStoreId;
      } catch (err: any) {
        setAuthError(err?.message || 'Could not load your Cloud Firestore profile.');
      }

      unsubStores = subscribeOwnerStores(
        user.uid,
        (stores) => {
          setUserStores(stores);
          // Keep current activeStoreAccountRef fresh if store details changed
          if (activeStoreAccountRef.current) {
            const refreshed = stores.find((s) => s.storeId === activeStoreAccountRef.current?.storeId);
            if (refreshed) {
              activeStoreAccountRef.current = refreshed;
            }
          }
          // Auto-open the owner's last active Kirana store on sign-in
          if (!hasAutoActivatedStoreRef.current) {
            hasAutoActivatedStoreRef.current = true;
            const preferred = preferredStoreIdRef.current;
            const match = preferred
              ? stores.find((s) => s.storeId === preferred)
              : stores[0];
            if (match && activeStoreAccountRef.current?.storeId !== match.storeId) {
              void activateStoreAccount(match, { persistSelection: false, silent: true });
            }
          }
        },
        (err) => {
          setAuthError(err.message);
        },
      );
    });

    return () => {
      unsubStores?.();
      unsubAuth();
    };
  }, [activateStoreAccount, refreshGlobal]);

  useEffect(() => {
    void refreshGlobal();
  }, [refreshGlobal]);

  useEffect(() => {
    document.documentElement.setAttribute('data-contrast', highContrast ? 'high' : 'normal');
  }, [highContrast]);

  useEffect(() => {
    document.documentElement.setAttribute('data-scale', largeFont ? 'large' : 'normal');
  }, [largeFont]);

  function friendlyAuthError(err: any, fallback: string): string {
    const code = String(err?.code || '');
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Incorrect email or password. Please check and try again.';
    }
    if (code === 'auth/email-already-in-use') {
      return 'An account already exists with this email. Switch to Sign In instead.';
    }
    if (code === 'auth/weak-password') {
      return 'Password must be at least 6 characters long.';
    }
    if (code === 'auth/invalid-email') {
      return 'Please enter a valid email address.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Too many attempts. Please wait a minute and try again.';
    }
    if (code === 'auth/unauthorized-domain') {
      return 'This domain is still propagating in Firebase Auth (~60s). Reload shortly or open the live Cloud Run URL.';
    }
    return err?.message || fallback;
  }

  async function handleSignInWithGoogle(): Promise<User | null> {
    if (!firebaseEnabled || !auth) {
      setAuthError('Firebase Auth is not configured in this local build.');
      return null;
    }
    if (normalizeLocalhostBeforePopup()) {
      return null;
    }
    setAuthLoading(true);
    setAuthError(null);
    setShowBrowserFallback(false);
    try {
      const result = await signInWithPopup(auth, createGoogleProvider());
      notify(`Signed in as ${result.user.displayName || result.user.email}`, 'success');
      return result.user;
    } catch (err: any) {
      const code = String(err?.code || '');
      if (POPUP_FALLBACK_CODES.has(code)) {
        setShowBrowserFallback(true);
      }
      setAuthError(friendlyAuthError(err, 'Google Sign-In failed.'));
      return null;
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignInWithEmail(email: string, password: string): Promise<User | null> {
    if (!firebaseEnabled || !auth) {
      setAuthError('Firebase Auth is not configured in this local build.');
      return null;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      const result = await signInWithEmailAndPassword(auth, email.trim(), password);
      notify(`Signed in as ${result.user.displayName || result.user.email}`, 'success');
      return result.user;
    } catch (err: any) {
      setAuthError(friendlyAuthError(err, 'Email Sign-In failed.'));
      return null;
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignUpWithEmail(name: string, email: string, password: string): Promise<User | null> {
    if (!firebaseEnabled || !auth) {
      setAuthError('Firebase Auth is not configured in this local build.');
      return null;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const cleanName = name.trim().slice(0, 80);
      if (cleanName) {
        await updateProfile(result.user, { displayName: cleanName });
        await syncUserProfileDocs(result.user);
      }
      notify(`Account created for ${cleanName || result.user.email}`, 'success');
      return result.user;
    } catch (err: any) {
      setAuthError(friendlyAuthError(err, 'Could not create account.'));
      return null;
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleResetPassword(email: string): Promise<boolean> {
    if (!firebaseEnabled || !auth) {
      setAuthError('Firebase Auth is not configured in this local build.');
      return false;
    }
    if (!email.trim()) {
      setAuthError('Enter your email address first to receive a password reset link.');
      return false;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      notify(`Password reset link sent to ${email.trim()}`, 'success');
      return true;
    } catch (err: any) {
      setAuthError(friendlyAuthError(err, 'Could not send password reset email.'));
      return false;
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignOut() {
    if (!auth) return;
    await signOut(auth);
    await activateStoreAccount(null, { persistSelection: false, silent: true });
    notify('Signed out. Switched back to Demo Shop.', 'info');
  }

  async function handleCreateStore(
    input: CreateKiranaStoreInput,
    pins: { ownerPin: string; helperPin: string },
  ) {
    let user = auth?.currentUser ?? firebaseUser;
    if (!user) {
      user = await handleSignInWithGoogle();
      if (!user) {
        throw new Error('Please sign in with Email or Google first to create your Kirana shop.');
      }
    }
    hasAutoActivatedStoreRef.current = true;
    const created = await createKiranaStoreAccount(user, input);
    await activateStoreAccount(created, { persistSelection: false, pins });
    navigatePortal('app', 'pos');
  }

  async function handleDeleteStore(target: KiranaStoreAccount) {
    if (!auth?.currentUser) return;
    try {
      await deleteKiranaStoreAccount(auth.currentUser, target.storeId);
      await apiFetch(
        `/api/v1/tenant/${encodeURIComponent(target.storeId)}`,
        { method: 'DELETE' },
        { skipStoreHeader: true, retryOnResync: false },
      );
      if (activeStoreId === target.storeId) {
        await activateStoreAccount(null, { persistSelection: false, silent: true });
      }
      notify(`Deleted Kirana store "${target.name}"`, 'info');
    } catch (err: any) {
      notify(err?.message || 'Failed to delete store account.', 'error');
    }
  }

  async function handleSyncSettingsToCloud(updatedFields: {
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
  }) {
    const activeAccount = activeStoreAccountRef.current;
    if (!activeAccount || !auth?.currentUser) return;
    try {
      await updateKiranaStoreProfile(activeAccount.storeId, {
        name: updatedFields.name,
        ownerName: updatedFields.owner_name,
        phone: updatedFields.phone,
        address: updatedFields.address,
        stateCode: updatedFields.state_code || activeAccount.stateCode || '08',
        gstin: updatedFields.gstin || '',
        taxMode: (updatedFields.tax_mode || activeAccount.taxMode) as StoreTaxMode,
        upiVpa: updatedFields.upi_vpa || '',
        lang: ((updatedFields.lang || activeAccount.lang) as StoreLang),
        deliveryEnabled: Boolean(updatedFields.delivery_enabled),
      });
    } catch (err: any) {
      notify(`Saved locally, but Cloud Firestore sync failed: ${err?.message || err}`, 'error');
    }
  }

  function handleRepeatBill(billDetail: any) {
    setRepeatBillToLoad(billDetail);
    navigatePortal('app', 'pos');
  }

  const openStoreModal = (mode: 'accounts' | 'create' = 'accounts') => {
    setStoreModalInitialMode(mode);
    setStoreModalOpen(true);
  };

  const pageInstanceKey = `${activeTab}:${activeStoreId || 'demo'}:${storeSessionNonce}`;

  return (
    <MotionConfig reducedMotion="user">
      {portalView === 'home' ? (
        <HomePage
          firebaseUser={firebaseUser}
          stores={userStores}
          activeStoreName={store?.name}
          onEnterDemo={() => {
            void activateStoreAccount(null, { persistSelection: false, silent: true });
            navigatePortal('app', 'pos');
          }}
          onEnterPortal={() => navigatePortal('app', 'pos')}
          onOpenSignIn={openStoreModal}
          onOpenDocs={() => navigatePortal('docs')}
          onLanguageChange={setUiLang}
          largeFont={largeFont}
          onToggleLargeFont={() => setLargeFont((v) => !v)}
          highContrast={highContrast}
          onToggleHighContrast={() => setHighContrast((v) => !v)}
        />
      ) : portalView === 'docs' ? (
        <DocsPage
          standalone
          onBackHome={() => navigatePortal('home')}
          onOpenAppTab={(tab) => navigatePortal('app', tab)}
          onOpenSignIn={openStoreModal}
        />
      ) : (
        <Layout
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onGoHome={() => navigatePortal('home')}
          store={store}
          activeUser={activeUser}
          firebaseUser={firebaseUser}
          activeStoreId={activeStoreId}
          storesCount={userStores.length}
          queueCount={queueCount}
          uiLang={uiLang}
          onChangeLang={setUiLang}
          highContrast={highContrast}
          onToggleContrast={() => setHighContrast((v) => !v)}
          largeFont={largeFont}
          onToggleLargeFont={() => setLargeFont((v) => !v)}
          onOpenPinModal={() => setPinModalOpen(true)}
          onOpenStoreAccounts={openStoreModal}
          aiStatusBadge={aiBadge}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={pageInstanceKey}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -3 }}
              transition={OPERATE_EASE}
            >
              {activeTab === 'pos' && (
                <CounterPosPage
                  store={store}
                  uiLang={uiLang}
                  pendingOrderToLoad={pendingOrderToLoad}
                  onClearPendingOrderLoad={() => setPendingOrderToLoad(null)}
                  repeatBillToLoad={repeatBillToLoad}
                  onClearRepeatBillLoad={() => setRepeatBillToLoad(null)}
                  onOpenBillsRegister={() => setActiveTab('bills')}
                  onNotify={notify}
                  onBillCompleted={refreshGlobal}
                />
              )}
              {activeTab === 'bills' && (
                <BillsReceiptsPage
                  activeRole={activeUser.role}
                  onNotify={notify}
                  onRepeatBillInPos={handleRepeatBill}
                  onGoToPos={() => setActiveTab('pos')}
                />
              )}
              {activeTab === 'queue' && (
                <QueuePage
                  uiLang={uiLang}
                  onNotify={notify}
                  onQueueCountChange={setQueueCount}
                  onLoadOrderToPos={(order, household) => {
                    setPendingOrderToLoad({ order, household });
                    setActiveTab('pos');
                  }}
                />
              )}
              {activeTab === 'households' && (
                <HouseholdsPage
                  activeRole={activeUser.role}
                  onNotify={notify}
                  onRepeatBillInPos={handleRepeatBill}
                />
              )}
              {activeTab === 'lift' && (
                <LiftLabPage uiLang={uiLang} activeRole={activeUser.role} onNotify={notify} />
              )}
              {activeTab === 'inventory' && (
                <InventoryPage activeRole={activeUser.role} onNotify={notify} />
              )}
              {activeTab === 'reports' && activeUser.role === 'owner' && (
                <ReportsGstPage onNotify={notify} />
              )}
              {activeTab === 'ai' && (
                <AiMunimPage uiLang={uiLang} onNotify={notify} onStatusChanged={refreshGlobal} />
              )}
              {activeTab === 'settings' && activeUser.role === 'owner' && (
                <SettingsCompliancePage
                  onNotify={notify}
                  onStoreUpdated={refreshGlobal}
                  isPersonalStore={Boolean(activeStoreId)}
                  onSyncCloudStoreProfile={handleSyncSettingsToCloud}
                />
              )}
              {activeTab === 'docs' && (
                <DocsPage
                  onOpenAppTab={(tab) => setActiveTab(tab)}
                  onOpenSignIn={openStoreModal}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </Layout>
      )}

      <StoreAccountModal
        open={storeModalOpen}
        initialMode={storeModalInitialMode}
        onClose={() => setStoreModalOpen(false)}
        firebaseUser={firebaseUser}
        authLoading={authLoading}
        authError={authError}
        showBrowserFallback={showBrowserFallback}
        stores={userStores}
        activeStoreId={activeStoreId}
        switchingStoreId={switchingStoreId}
        onSignInWithGoogle={handleSignInWithGoogle}
        onSignInWithEmail={handleSignInWithEmail}
        onSignUpWithEmail={handleSignUpWithEmail}
        onResetPassword={handleResetPassword}
        onSignOut={handleSignOut}
        onSelectStore={async (acct) => {
          await activateStoreAccount(acct, { persistSelection: true });
          navigatePortal('app', 'pos');
        }}
        onCreateStore={handleCreateStore}
        onDeleteStore={handleDeleteStore}
      />

      <PinLockModal
        open={pinModalOpen}
        onClose={() => setPinModalOpen(false)}
        onAuthenticated={(user) => {
          setActiveUserId(user.id);
          setActiveUser(user);
          if (user.role === 'helper' && (activeTab === 'reports' || activeTab === 'settings')) {
            setActiveTab('pos');
          }
          notify(`Signed in as ${user.name} (${user.role.toUpperCase()})`, 'info');
        }}
      />

      <GlassToaster
        side="bottom"
        align="end"
        gather={false}
        title="KiranaPulse"
      />
    </MotionConfig>
  );
}

export default App;
