import React from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  BookOpenCheck,
  Bot,
  FileSpreadsheet,
  Lock,
  MessageSquareHeart,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Sparkles,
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
  | 'settings';

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  store: any;
  activeUser: { id: number; name: string; role: 'owner' | 'helper' };
  queueCount: number;
  uiLang: UiLang;
  onChangeLang: (l: UiLang) => void;
  highContrast: boolean;
  onToggleContrast: () => void;
  largeFont: boolean;
  onToggleLargeFont: () => void;
  onOpenPinModal: () => void;
  aiStatusBadge: string;
  children: React.ReactNode;
}

interface NavSection {
  title: string;
  items: { id: NavTab; label: string; icon: React.ReactNode; badge?: number; ownerOnly?: boolean }[];
}

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onSelectTab,
  store,
  activeUser,
  queueCount,
  uiLang,
  onChangeLang,
  highContrast,
  onToggleContrast,
  largeFont,
  onToggleLargeFont,
  onOpenPinModal,
  aiStatusBadge,
  children,
}) => {
  const isOwner = activeUser.role === 'owner';
  const navSections: NavSection[] = [
    {
      title: 'Counter & Ledger',
      items: [
        { id: 'pos', label: t(uiLang, 'nav_pos'), icon: <ShoppingCart size={17} /> },
        { id: 'bills', label: t(uiLang, 'nav_bills'), icon: <Receipt size={17} /> },
        { id: 'households', label: t(uiLang, 'nav_households'), icon: <Users size={17} /> },
        { id: 'inventory', label: t(uiLang, 'nav_inventory'), icon: <Package size={17} /> },
      ],
    },
    {
      title: 'Growth & Local AI',
      items: [
        { id: 'queue', label: t(uiLang, 'nav_queue'), icon: <MessageSquareHeart size={17} />, badge: queueCount },
        { id: 'lift', label: t(uiLang, 'nav_lift'), icon: <BarChart3 size={17} /> },
        { id: 'ai', label: t(uiLang, 'nav_ai'), icon: <Bot size={17} /> },
      ],
    },
    {
      title: 'Accounting & System',
      items: [
        { id: 'reports', label: t(uiLang, 'nav_reports'), icon: <FileSpreadsheet size={17} />, ownerOnly: true },
        { id: 'settings', label: t(uiLang, 'nav_settings'), icon: <Settings size={17} />, ownerOnly: true },
      ],
    },
  ];

  return (
    <div className="app-shell">
      {/* Khatabook-inspired Deep Navy Desktop Sidebar (plain high-contrast panel per Liquid Glass guidelines) */}
      <aside className="nav-rail no-print">
        <div className="brand-block">
          <div className="brand-title">
            <div className="brand-mark" aria-hidden="true">
              <BookOpenCheck size={18} strokeWidth={2.4} />
            </div>
            <div className="brand-text">KiranaPulse</div>
          </div>
          <div className="brand-sub brand-text">Digital Bahi-Khata · v4.0</div>
        </div>

        {/* Khatabook Desktop-style Active Store Switcher Card */}
        <div className="nav-business-card" title={store?.name || 'Kirana Store'}>
          <div className="nav-business-avatar">{getInitials(store?.name || 'SK')}</div>
          <div className="nav-business-meta">
            <div className="nav-business-name">{store?.name || 'Loading…'}</div>
            <div className="nav-business-tag">
              {store?.tax_mode ? `${String(store.tax_mode).toUpperCase()} GST` : 'LOCAL POS'} · {activeUser.role.toUpperCase()}
            </div>
          </div>
        </div>

        <nav className="nav-list" aria-label="Primary Navigation">
          {navSections.map((section) => (
            <div key={section.title}>
              <div className="nav-section-label">{section.title}</div>
              {section.items.map((item) => {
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
              })}
            </div>
          ))}
        </nav>

        <div className="nav-footer">
          <div className="local-status-box">
            <div>
              <span className="local-status-dot" />
              <strong>100% Local SQLite</strong>
            </div>
            <div className="mt-1 opacity-85">
              <Sparkles size={11} className="mr-1 inline align-middle" />
              {aiStatusBadge}
            </div>
          </div>
        </div>
      </aside>

      <div className="main-area">
        {/* Liquid Glass Topbar (single 40px md control row, 8px+ gaps) */}
        <header className="topbar no-print">
          <div className="topbar-left">
            <div className="store-pill">
              <span className="truncate max-w-[220px]">{store?.name || 'Loading…'}</span>
              {store?.tax_mode && (
                <span className="badge badge-accent">{String(store.tax_mode).toUpperCase()} GST</span>
              )}
              {store?.delivery_enabled ? (
                <span className="badge badge-green">Delivery ON</span>
              ) : (
                <span className="badge">Pickup Only</span>
              )}
            </div>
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

            <GlassButton
              id="btn-switch-role"
              size="md"
              material="tinted"
              className="bg-[#0F1A2E] text-white"
              icon={<Lock />}
              iconPosition="start"
              aria-label={`Switch role: ${activeUser.name} (${activeUser.role.toUpperCase()})`}
              onClick={onOpenPinModal}
            >
              {activeUser.name} ({activeUser.role.toUpperCase()})
            </GlassButton>
          </div>
        </header>

        <main className="page-body">{children}</main>
      </div>
    </div>
  );
};
