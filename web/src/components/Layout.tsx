import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { motion } from 'motion/react';
import {
  BarChart3,
  BookOpen,
  BookOpenCheck,
  Bot,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Cloud,
  FileSpreadsheet,
  Home,
  Lock,
  MessageSquareHeart,
  Package,
  Plus,
  Receipt,
  Settings,
  ShoppingCart,
  Store,
  Users,
} from 'lucide-react';
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassTabs,
} from '@/components/liquid-glass';
import { OPERATE_SPRING } from '@/components/motion/MotionPrimitives';
import { t, type UiLang } from '@/i18n/translations';
import { getInitials } from '@/lib/avatar';

export type NavTab =
  | 'pos'
  | 'bills'
  | 'queue'
  | 'households'
  | 'lift'
  | 'inventory'
  | 'reports'
  | 'ai'
  | 'settings'
  | 'docs';

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onGoHome: () => void;
  store: any;
  activeUser: { id: number; name: string; role: 'owner' | 'helper' };
  firebaseUser: User | null;
  activeStoreId: string | null;
  storesCount: number;
  queueCount: number;
  uiLang: UiLang;
  onChangeLang: (l: UiLang) => void;
  highContrast: boolean;
  onToggleContrast: () => void;
  largeFont: boolean;
  onToggleLargeFont: () => void;
  onOpenPinModal: () => void;
  onOpenStoreAccounts: (initialMode?: 'accounts' | 'create') => void;
  aiStatusBadge: string;
  children: React.ReactNode;
}

interface NavItem {
  id: NavTab;
  label: string;
  icon: React.ReactNode;
  badge?: number;
  ownerOnly?: boolean;
}

const MORE_TOOL_IDS: NavTab[] = ['queue', 'ai', 'settings', 'lift', 'docs'];

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onSelectTab,
  onGoHome,
  store,
  activeUser,
  firebaseUser,
  activeStoreId,
  storesCount,
  queueCount,
  uiLang,
  onChangeLang,
  highContrast,
  onToggleContrast,
  largeFont,
  onToggleLargeFont,
  onOpenPinModal,
  onOpenStoreAccounts,
  children,
}) => {
  const isOwner = activeUser.role === 'owner';
  const isPersonalStore = Boolean(activeStoreId);
  const [moreOpen, setMoreOpen] = useState<boolean>(() => MORE_TOOL_IDS.includes(activeTab));

  useEffect(() => {
    if (MORE_TOOL_IDS.includes(activeTab)) {
      setMoreOpen(true);
    }
  }, [activeTab]);

  // 5 Everyday Kirana Shop tasks always visible at top
  const dailyItems: NavItem[] = [
    { id: 'pos', label: t(uiLang, 'nav_pos'), icon: <ShoppingCart size={17} /> },
    { id: 'households', label: t(uiLang, 'nav_households'), icon: <Users size={17} /> },
    { id: 'bills', label: t(uiLang, 'nav_bills'), icon: <Receipt size={17} /> },
    { id: 'inventory', label: t(uiLang, 'nav_inventory'), icon: <Package size={17} /> },
    { id: 'reports', label: t(uiLang, 'nav_reports'), icon: <FileSpreadsheet size={17} />, ownerOnly: true },
  ];

  // Secondary & advanced tools tucked cleanly behind "More Tools"
  const moreItems: NavItem[] = [
    { id: 'queue', label: t(uiLang, 'nav_queue'), icon: <MessageSquareHeart size={17} />, badge: queueCount },
    { id: 'ai', label: t(uiLang, 'nav_ai'), icon: <Bot size={17} /> },
    { id: 'settings', label: t(uiLang, 'nav_settings'), icon: <Settings size={17} />, ownerOnly: true },
    { id: 'lift', label: t(uiLang, 'nav_lift'), icon: <BarChart3 size={17} /> },
    { id: 'docs', label: uiLang === 'hindi' ? 'मदद व गाइड' : 'Help & Guide', icon: <BookOpen size={17} /> },
  ];

  const renderNavItem = (item: NavItem) => {
    const disabled = Boolean(item.ownerOnly && !isOwner);
    const isActive = activeTab === item.id;
    return (
      <button
        key={item.id}
        id={`nav-${item.id}`}
        type="button"
        className={`nav-item ${isActive ? 'active' : ''}`}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => !disabled && onSelectTab(item.id)}
        disabled={disabled}
        title={disabled ? 'Owner PIN required' : item.label}
      >
        {isActive && (
          <motion.span
            layoutId="nav-active-pill"
            className="nav-active-pill"
            transition={OPERATE_SPRING}
          />
        )}
        <span className="nav-item-left">
          {item.icon}
          <span className="nav-label">{item.label}</span>
        </span>
        {item.badge !== undefined && item.badge > 0 && (
          <span className="nav-badge">{item.badge}</span>
        )}
        {disabled && <Lock size={13} />}
      </button>
    );
  };

  return (
    <div className="app-shell">
      {/* Simplified Kirana Sidebar: 5 Everyday Actions + Collapsible More Tools */}
      <aside className="nav-rail no-print">
        <button
          type="button"
          className="brand-block brand-block-btn"
          onClick={onGoHome}
          title="Return to KiranaPulse Home"
        >
          <div className="brand-title">
            <div className="brand-mark" aria-hidden="true">
              <BookOpenCheck size={18} strokeWidth={2.4} />
            </div>
            <div className="brand-text">KiranaPulse</div>
          </div>
          <div className="brand-sub brand-text">
            <Home size={10} className="inline mr-1 align-middle" />
            Shop Billing &amp; Udhaar
          </div>
        </button>

        {/* Clickable Store Switcher */}
        <button
          type="button"
          id="btn-sidebar-store-switcher"
          className="nav-business-card nav-business-card-btn"
          title="Switch shop or create a new store account"
          onClick={() => onOpenStoreAccounts('accounts')}
        >
          <div className="nav-business-avatar">{getInitials(store?.name || 'SK')}</div>
          <div className="nav-business-meta">
            <div className="nav-business-name">{store?.name || 'Loading…'}</div>
            <div className="nav-business-tag">
              {isPersonalStore ? 'MY SHOP' : 'DEMO SHOP'}
            </div>
          </div>
          <ChevronsUpDown size={14} className="nav-business-chevron" aria-hidden="true" />
        </button>

        <nav className="nav-list" aria-label="Primary Navigation">
          <div>
            <div className="nav-section-label">
              {uiLang === 'hindi' ? 'रोज़ का काम' : 'Daily Shop'}
            </div>
            {dailyItems.map(renderNavItem)}
          </div>

          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              id="btn-toggle-more-tools"
              className="nav-item"
              style={{ opacity: 0.9 }}
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              <span className="nav-item-left">
                {moreOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <span className="nav-label">
                  {uiLang === 'hindi' ? 'अन्य टूल्स' : 'More Tools'}
                </span>
              </span>
              {!moreOpen && queueCount > 0 && (
                <span className="nav-badge">{queueCount}</span>
              )}
            </button>
            {moreOpen && (
              <div style={{ paddingLeft: 4 }}>
                {moreItems.map(renderNavItem)}
              </div>
            )}
          </div>
        </nav>

        <div className="nav-footer">
          <div className="local-status-box">
            <div>
              <span className="local-status-dot" />
              <strong>
                {isPersonalStore ? 'Cloud Synced' : 'Demo Mode'}
              </strong>
            </div>
            <div className="mt-0.5 text-[11px] opacity-80">
              {uiLang === 'hindi' ? 'डेटा सुरक्षित है' : 'Auto-saved · MRP Billing'}
            </div>
          </div>
        </div>
      </aside>

      <div className="main-area">
        {/* Clean, Decluttered Topbar */}
        <header className="topbar no-print">
          <div className="topbar-left">
            <button
              type="button"
              className="store-pill store-pill-btn"
              onClick={() => onOpenStoreAccounts('accounts')}
              title="Switch shop or manage accounts"
            >
              <span className="truncate max-w-[220px]">{store?.name || 'Loading…'}</span>
              {isPersonalStore ? (
                <span className="badge badge-green">
                  <Cloud size={11} /> My Shop
                </span>
              ) : (
                <span className="badge">Demo</span>
              )}
            </button>
          </div>

          <div className="topbar-right">
            <GlassTabs<UiLang>
              aria-label="Interface Language"
              size="md"
              value={uiLang}
              onValueChange={onChangeLang}
              options={[
                { value: 'hinglish', label: 'Hinglish' },
                { value: 'hindi', label: 'हिन्दी' },
                { value: 'english', label: 'EN' },
              ]}
            />

            <GlassButtonGroup aria-label="Display Accessibility" size="md" material="clear">
              <GlassButtonGroupItem
                id="toggle-large-font"
                aria-label="Toggle Large Text"
                aria-pressed={largeFont}
                className={largeFont ? 'text-[#175CD3] font-bold' : ''}
                onClick={onToggleLargeFont}
              >
                A+
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem
                id="toggle-contrast"
                aria-label="Toggle High Contrast"
                aria-pressed={highContrast}
                className={highContrast ? 'text-[#D92D20] font-bold' : ''}
                onClick={onToggleContrast}
              >
                Contrast
              </GlassButtonGroupItem>
            </GlassButtonGroup>

            {firebaseUser ? (
              <GlassButton
                id="btn-store-accounts"
                size="md"
                material="clear"
                icon={<Store />}
                iconPosition="start"
                aria-label={`Manage shops (${storesCount})`}
                onClick={() => onOpenStoreAccounts('accounts')}
              >
                {storesCount > 0 ? `My Shops (${storesCount})` : '+ New Shop'}
              </GlassButton>
            ) : (
              <GlassButton
                id="btn-google-create-store"
                size="md"
                material="tinted"
                className="bg-[#175CD3] text-white"
                icon={<Plus />}
                iconPosition="start"
                aria-label="Sign in or create a new Kirana shop"
                onClick={() => onOpenStoreAccounts('accounts')}
              >
                Sign In / New Shop
              </GlassButton>
            )}

            <GlassButton
              id="btn-switch-role"
              size="md"
              material="tinted"
              className="bg-[#0F1A2E] text-white"
              icon={<Lock />}
              iconPosition="start"
              aria-label={`Switch staff role: ${activeUser.name} (${activeUser.role})`}
              onClick={onOpenPinModal}
            >
              {activeUser.name.split(' ')[0]} · {activeUser.role === 'owner' ? 'Owner' : 'Staff'}
            </GlassButton>
          </div>
        </header>

        <main className="page-body">{children}</main>
      </div>
    </div>
  );
};
