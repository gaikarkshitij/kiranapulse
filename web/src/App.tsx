import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Layout, type NavTab } from '@/components/Layout';
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast';
import { OPERATE_EASE } from '@/components/motion/MotionPrimitives';
import { PinLockModal } from '@/components/PinLockModal';
import { type UiLang } from '@/i18n/translations';
import { apiFetch, setActiveUserId } from '@/lib/api';
import { AiMunimPage } from '@/pages/AiMunimPage';
import { BillsReceiptsPage } from '@/pages/BillsReceiptsPage';
import { CounterPosPage } from '@/pages/CounterPosPage';
import { HouseholdsPage } from '@/pages/HouseholdsPage';
import { InventoryPage } from '@/pages/InventoryPage';
import { LiftLabPage } from '@/pages/LiftLabPage';
import { QueuePage } from '@/pages/QueuePage';
import { ReportsGstPage } from '@/pages/ReportsGstPage';
import { SettingsCompliancePage } from '@/pages/SettingsCompliancePage';

export function App() {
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
  const [queueCount, setQueueCount] = useState(0);
  const [aiBadge, setAiBadge] = useState('Gemma 4 E2B / Offline Ready');
  const [pendingOrderToLoad, setPendingOrderToLoad] = useState<{ order: any; household: any } | null>(null);
  const [repeatBillToLoad, setRepeatBillToLoad] = useState<any | null>(null);

  function notify(msg: string, kind: 'info' | 'success' | 'error' = 'info') {
    if (kind === 'success') {
      toast.success(msg);
    } else if (kind === 'error') {
      toast.error(msg);
    } else {
      toast.info(msg);
    }
  }

  async function refreshGlobal() {
    try {
      const [sRes, qRes, aiRes] = await Promise.all([
        apiFetch('/api/v1/store'),
        apiFetch('/api/v1/replenishment/queue'),
        apiFetch('/api/v1/ai/status'),
      ]);
      setStore(sRes.store);
      setQueueCount((qRes.queue || []).length);
      setAiBadge(
        aiRes.effective_backend === 'local_deterministic'
          ? 'Gemma 4 Ready (Rule Fallback)'
          : `Gemma 4 (${aiRes.effective_backend})`,
      );
    } catch {
      // silent during initial boot
    }
  }

  useEffect(() => {
    refreshGlobal();
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-contrast', highContrast ? 'high' : 'normal');
  }, [highContrast]);

  useEffect(() => {
    document.documentElement.setAttribute('data-scale', largeFont ? 'large' : 'normal');
  }, [largeFont]);

  function handleRepeatBill(billDetail: any) {
    setRepeatBillToLoad(billDetail);
    setActiveTab('pos');
  }

  return (
    <MotionConfig reducedMotion="user">
      <Layout
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        store={store}
        activeUser={activeUser}
        queueCount={queueCount}
        uiLang={uiLang}
        onChangeLang={setUiLang}
        highContrast={highContrast}
        onToggleContrast={() => setHighContrast((v) => !v)}
        largeFont={largeFont}
        onToggleLargeFont={() => setLargeFont((v) => !v)}
        onOpenPinModal={() => setPinModalOpen(true)}
        aiStatusBadge={aiBadge}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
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
              <SettingsCompliancePage onNotify={notify} onStoreUpdated={refreshGlobal} />
            )}
          </motion.div>
        </AnimatePresence>
      </Layout>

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
