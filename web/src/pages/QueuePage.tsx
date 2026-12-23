import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  ExternalLink,
  Moon,
  PackageCheck,
  RefreshCw,
  ShoppingBag,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import {
  GlassButton,
  GlassCard,
  GlassTabs,
} from '@/components/liquid-glass';
import { NumberTicker } from '@/components/magicui/number-ticker';
import { t, type UiLang } from '@/i18n/translations';
import { apiFetch } from '@/lib/api';
import { getAvatarTone, getInitials } from '@/lib/avatar';
import { formatBaseQty, formatINR, formatShortDate } from '@/lib/format';

interface QueuePageProps {
  uiLang: UiLang;
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
  onLoadOrderToPos: (order: any, household: any) => void;
  onQueueCountChange: (count: number) => void;
}

export const QueuePage: React.FC<QueuePageProps> = ({
  uiLang,
  onNotify,
  onLoadOrderToPos,
  onQueueCountChange,
}) => {
  const [subTab, setSubTab] = useState<'baskets' | 'winback' | 'orders'>('baskets');
  const [queue, setQueue] = useState<any[]>([]);
  const [hiddenHoldout, setHiddenHoldout] = useState(0);
  const [weeklyStats, setWeeklyStats] = useState<any>(null);
  const [leakage, setLeakage] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [editedMessages, setEditedMessages] = useState<Record<number, string>>({});
  const [expandedWhy, setExpandedWhy] = useState<Record<number, boolean>>({});
  const [craftingId, setCraftingId] = useState<number | null>(null);
  const [craftLang, setCraftLang] = useState<'hindi' | 'hinglish' | 'english' | 'marathi' | 'telugu'>('hinglish');
  const [loading, setLoading] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [qRes, lRes, oRes] = await Promise.all([
        apiFetch('/api/v1/replenishment/queue'),
        apiFetch('/api/v1/replenishment/leakage'),
        apiFetch('/api/v1/orders'),
      ]);
      const items = qRes.queue || [];
      setQueue(items);
      setHiddenHoldout(qRes.hidden_holdout_count || 0);
      setWeeklyStats(qRes.weekly_stats || null);
      setLeakage(lRes.leakage_households || []);
      setOrders(oRes.orders || []);
      onQueueCountChange(items.length);

      const map: Record<number, string> = {};
      for (const item of items) {
        map[item.id] = item.default_message;
      }
      setEditedMessages((prev) => ({ ...map, ...prev }));
    } catch (e: any) {
      onNotify(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function craftWithGemma4(item: any, isWinback = false) {
    const key = isWinback ? -item.household_id : item.id;
    setCraftingId(key);
    try {
      const basketItems = isWinback ? item.leaking_items : item.basket;
      const res = await apiFetch('/api/v1/ai/craft-nudge', {
        method: 'POST',
        body: JSON.stringify({
          household_id: item.household_id,
          basket_items: basketItems,
          language: craftLang,
          kind: isWinback ? 'winback' : 'replenishment',
          prefer_llm: true,
        }),
      });
      setEditedMessages((prev) => ({ ...prev, [key]: res.message_text }));
      onNotify(
        res.is_llm
          ? `Drafted with Gemma 4 E2B (${res.latency_ms} ms)`
          : `Drafted via ${craftLang} template (${res.fallback_reason || 'offline engine'})`,
        'info',
      );
    } catch (e: any) {
      onNotify(e.message, 'error');
    } finally {
      setCraftingId(null);
    }
  }

  async function sendNudge(item: any, kind: 'replenishment' | 'winback' = 'replenishment') {
    const key = kind === 'winback' ? -item.household_id : item.id;
    const msg = editedMessages[key] || item.default_message;
    try {
      const res = await apiFetch('/api/v1/replenishment/send-nudge', {
        method: 'POST',
        body: JSON.stringify({
          due_event_id: kind === 'replenishment' ? item.id : null,
          household_id: item.household_id,
          kind,
          message_text: msg,
          template_id: item.default_template_id || 'custom',
        }),
      });
      onNotify('WhatsApp link opened & logged', 'success');
      if (res.links?.wa_me_url) {
        window.open(res.links.wa_me_url, '_blank', 'noopener,noreferrer');
      }
      loadAll();
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  async function dueAction(dueEventId: number, action: 'skip' | 'snooze') {
    await apiFetch(`/api/v1/replenishment/due-events/${dueEventId}/action`, {
      method: 'POST',
      body: JSON.stringify({ action, snooze_days: 5 }),
    });
    onNotify(action === 'skip' ? 'Skipped for this cycle' : 'Snoozed 5 days', 'info');
    loadAll();
  }

  async function markOptOut(householdId: number) {
    await apiFetch(`/api/v1/households/${householdId}/consents`, {
      method: 'POST',
      body: JSON.stringify({ purpose: 'wa_reminders', action: 'withdraw' }),
    });
    onNotify('STOP opt-out recorded immediately', 'info');
    loadAll();
  }

  async function createOrderAaya(item: any) {
    const res = await apiFetch('/api/v1/orders/from-nudge', {
      method: 'POST',
      body: JSON.stringify({
        household_id: item.household_id,
        items: item.basket,
        delivery_slot: 'Morning 9-11 AM',
        note: 'Replied YES on WhatsApp',
      }),
    });
    onNotify(`Created Order #${res.order_id} in Pending Orders`, 'success');
    await loadAll();
    setSubTab('orders');
  }

  async function toggleQuietDemoOverride() {
    await apiFetch('/api/v1/store', {
      method: 'PATCH',
      body: JSON.stringify({ quiet_override_for_demo: !weeklyStats?.quiet_override_for_demo }),
    });
    loadAll();
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>{t(uiLang, 'queue_title')}</h1>
          <div className="page-subtitle">{t(uiLang, 'queue_subtitle')}</div>
        </div>

        <div className="row-flex">
          <select
            className="select select-sm"
            style={{ width: 'auto', height: 40 }}
            value={craftLang}
            onChange={(e) => setCraftLang(e.target.value as any)}
          >
            <option value="hinglish">Hinglish</option>
            <option value="hindi">Hindi (Devanagari)</option>
            <option value="english">English</option>
            <option value="marathi">Marathi</option>
            <option value="telugu">Telugu</option>
          </select>
          <GlassButton size="md" material="clear" icon={<RefreshCw />} iconPosition="start" onClick={loadAll} disabled={loading}>
            Refresh
          </GlassButton>
        </div>
      </div>

      {/* Unboxed Liquid Glass Summary Strip */}
      <div className="glass-hero-band">
        <div className="grid-3">
          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="stat-label text-[#175CD3]">Due Today (Treatment Arm)</div>
            <div className="stat-value text-[#175CD3]">
              <NumberTicker value={queue.length} suffix=" Baskets" />
            </div>
            <div className="stat-sub">Holdout withheld silently: {hiddenHoldout} households</div>
          </GlassCard>
          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="stat-label text-[#D92D20]">Leakage Win-Back Alerts</div>
            <div className="stat-value text-[#D92D20]">
              <NumberTicker value={leakage.length} suffix=" Families" />
            </div>
            <div className="stat-sub">Regular buyers overdue past 1.5× cycle</div>
          </GlassCard>
          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="stat-label text-[#039855]">Pending &quot;Order Aaya&quot;</div>
            <div className="stat-value text-[#039855]">
              <NumberTicker value={orders.filter((o) => o.status !== 'billed').length} suffix=" Orders" />
            </div>
            <div className="stat-sub">One-click load straight into Counter POS</div>
          </GlassCard>
        </div>
      </div>

      {/* Safety Guardrails Banner */}
      {weeklyStats && (
        <div
          className={`banner mb-4 ${weeklyStats.quiet_hours_active ? 'banner-amber' : ''}`}
        >
          <div className="row-flex">
            <Moon size={16} />
            <span>
              <strong>WhatsApp Safety:</strong> {weeklyStats.sent_last_7_days} / {weeklyStats.weekly_soft_limit} sent last 7 days
              · Hard cap 2/month &amp; 14-day spacing ·{' '}
              {weeklyStats.quiet_hours_active
                ? 'Quiet hours (21:00–09:00) LOCKED'
                : weeklyStats.quiet_override_for_demo
                  ? 'Quiet hours Demo Override ON'
                  : 'Daytime window OPEN'}
            </span>
          </div>
          <div className="row-flex">
            <span className="badge">Holdout Hidden: {hiddenHoldout}</span>
            <GlassButton size="sm" material="clear" onClick={toggleQuietDemoOverride}>
              {weeklyStats.quiet_override_for_demo ? 'Disable Night Override' : 'Enable Demo Override'}
            </GlassButton>
          </div>
        </div>
      )}

      {/* Liquid Glass Sub-tabs */}
      <div className="row-flex mb-4">
        <GlassTabs<'baskets' | 'winback' | 'orders'>
          aria-label="Queue Section"
          size="md"
          value={subTab}
          onValueChange={setSubTab}
          options={[
            { value: 'baskets', label: `Today's Baskets (${queue.length})` },
            { value: 'winback', label: `Leakage Win-Back (${leakage.length})` },
            { value: 'orders', label: `Pending Orders (${orders.filter((o) => o.status !== 'billed').length})` },
          ]}
        />
      </div>

      {subTab === 'baskets' && (
        <div className="queue-list">
          {queue.length === 0 ? (
            <div className="surface surface-pad text-center text-slate-500">
              All treatment baskets processed for this cycle! Check Holdout Lift Lab or Leakage Win-Back.
            </div>
          ) : (
            queue.map((item) => {
              const blocked = item.guardrail && !item.guardrail.allowed;
              const isRation = (item.basket || []).some((b: any) => b.method === 'ration');
              const tone = getAvatarTone(item.household_name);
              return (
                <div key={item.id} className="queue-card">
                  <div className="row-flex justify-between">
                    <div className="row-flex">
                      <span
                        className="party-avatar"
                        style={{ width: 34, height: 34, fontSize: '0.75rem', backgroundColor: tone.bg, color: tone.fg }}
                      >
                        {getInitials(item.household_name)}
                      </span>
                      <h3>{item.household_name}</h3>
                      <span className="mono text-xs text-slate-500">
                        {item.primary_phone}
                      </span>
                      <span
                        className={`badge ${
                          item.confidence === 'high'
                            ? 'badge-green'
                            : item.confidence === 'medium'
                              ? 'badge-amber'
                              : ''
                        }`}
                      >
                        {item.confidence.toUpperCase()} CONFIDENCE
                      </span>
                      {isRation && <span className="badge badge-blue">Monthly Ration Mode</span>}
                      {item.udhaar_paise > 0 && (
                        <span className="badge badge-amber">Udhaar {formatINR(item.udhaar_paise)}</span>
                      )}
                    </div>
                    <div className="row-flex">
                      <span className="text-xs font-semibold text-slate-500">
                        Due ~{formatShortDate(item.predicted_date)} · Est. {formatINR(item.estimated_value_paise)}
                      </span>
                    </div>
                  </div>

                  {/* Consolidated Basket Pills */}
                  <div className="row-flex">
                    {(item.basket || []).map((b: any) => (
                      <span key={b.staple_group_id} className="badge badge-blue">
                        {b.canonical_name} ({formatBaseQty(b.suggested_qty_bu, b.base_unit)})
                      </span>
                    ))}
                  </div>

                  {/* Editable WhatsApp Draft */}
                  <div>
                    <textarea
                      className="textarea"
                      rows={2}
                      style={{ background: '#ECFDF3', borderColor: '#A6F4C5' }}
                      value={editedMessages[item.id] ?? item.default_message}
                      onChange={(e) =>
                        setEditedMessages((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                    />
                  </div>

                  {blocked && (
                    <div className="banner banner-amber">
                      <span>Guardrail: {item.guardrail.reason}</span>
                    </div>
                  )}

                  {/* Why this suggestion? */}
                  {expandedWhy[item.id] && (
                    <div className="surface-subtle p-3 text-xs">
                      <strong>Calculation Basis (Transparent Median + Ration Model):</strong>
                      {(item.prediction_basis || []).map((pb: any) => (
                        <div key={pb.staple_group_id} className="mt-1.5">
                          <strong>{pb.canonical_name}</strong> · Method: <code>{pb.method}</code> · Cycle: ~{pb.cycle_days}d · Valid intervals: {pb.valid_intervals} · Long gaps ignored: {pb.long_gaps_filtered}
                          <div className="mono mt-0.5 text-slate-500">
                            Recent purchases:{' '}
                            {(pb.history || [])
                              .map((h: any) => `${h.date} (${formatBaseQty(h.qty_bu, pb.base_unit)})`)
                              .join(' → ')}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="row-flex gap-2">
                    <GlassButton
                      size="md"
                      material="tinted"
                      className="bg-[#12B76A] text-white"
                      icon={<ExternalLink />}
                      iconPosition="start"
                      disabled={blocked}
                      onClick={() => sendNudge(item, 'replenishment')}
                    >
                      Send on WhatsApp
                    </GlassButton>

                    <GlassButton
                      size="md"
                      material="clear"
                      icon={<Sparkles />}
                      iconPosition="start"
                      onClick={() => craftWithGemma4(item, false)}
                      disabled={craftingId === item.id}
                    >
                      {craftingId === item.id ? 'Crafting…' : 'Craft with Gemma 4'}
                    </GlassButton>

                    <GlassButton
                      size="md"
                      material="tinted"
                      className="bg-[#175CD3] text-white"
                      icon={<ShoppingBag />}
                      iconPosition="start"
                      onClick={() => createOrderAaya(item)}
                    >
                      Order aaya
                    </GlassButton>

                    <span className="spacer" />

                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        setExpandedWhy((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                      }
                    >
                      Why?
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => dueAction(item.id, 'snooze')}>
                      <Clock size={13} />
                      <span>Snooze 5d</span>
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => dueAction(item.id, 'skip')}>
                      <SkipForward size={13} />
                      <span>Skip</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm text-[#D92D20]"
                      onClick={() => markOptOut(item.household_id)}
                    >
                      <Ban size={13} />
                      <span>STOP Opt-Out</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {subTab === 'winback' && (
        <div className="queue-list">
          {leakage.map((l) => {
            const key = -l.household_id;
            const defaultMsg =
              editedMessages[key] ||
              `Namaste ${l.name} ji, Sharma Kirana se. Kaafi din se aapse mulaqat nahi hui — sab theek? Agar ghar ka koi bhi samaan chahiye ho to bata dijiye. (STOP = band)`;
            return (
              <div key={l.household_id} className="queue-card">
                <div className="row-flex" style={{ justifyContent: 'space-between' }}>
                  <div className="row-flex">
                    <AlertTriangle size={18} color="var(--red)" />
                    <h3>{l.name}</h3>
                    <span className="badge badge-red">
                      {l.leaking_items.length} Overdue Staple(s)
                    </span>
                  </div>
                  <span className="mono" style={{ fontSize: 'var(--fs-xs)' }}>
                    {l.primary_phone}
                  </span>
                </div>
                <div className="row-flex">
                  {l.leaking_items.map((it: any) => (
                    <span key={it.staple_group_id} className="badge">
                      {it.canonical_name} (last {formatShortDate(it.last_purchase_date)}, expected {formatShortDate(it.predicted_date)})
                    </span>
                  ))}
                </div>
                <textarea
                  className="textarea"
                  rows={2}
                  value={defaultMsg}
                  onChange={(e) => setEditedMessages((prev) => ({ ...prev, [key]: e.target.value }))}
                />
                <div className="row-flex">
                  <button
                    type="button"
                    className="btn btn-green"
                    onClick={() => sendNudge({ ...l, default_message: defaultMsg }, 'winback')}
                  >
                    <ExternalLink size={15} />
                    <span>Send Win-Back WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => craftWithGemma4(l, true)}
                    disabled={craftingId === key}
                  >
                    <Sparkles size={14} />
                    <span>Craft with Gemma 4</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'orders' && (
        <div className="surface table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Household</th>
                <th>Items</th>
                <th>Slot &amp; Note</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((ord) => (
                <tr key={ord.id}>
                  <td className="mono">#{ord.id}</td>
                  <td>
                    <strong>{ord.household_name}</strong>
                    <div className="mono" style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)' }}>
                      {ord.primary_phone}
                    </div>
                  </td>
                  <td>
                    {(ord.items || []).map((it: any, idx: number) => (
                      <div key={idx} style={{ fontSize: 'var(--fs-xs)' }}>
                        {it.product_name} ({formatBaseQty(it.qty_bu, 'g')})
                      </div>
                    ))}
                  </td>
                  <td style={{ fontSize: 'var(--fs-xs)' }}>
                    <div>{ord.delivery_slot}</div>
                    <div style={{ color: 'var(--text-secondary)' }}>{ord.note}</div>
                  </td>
                  <td>
                    <span className={`badge ${ord.status === 'billed' ? 'badge-green' : 'badge-amber'}`}>
                      {ord.status.toUpperCase()}
                    </span>
                  </td>
                  <td>
                    <div className="row-flex">
                      {ord.status === 'new' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={async () => {
                            await apiFetch(`/api/v1/orders/${ord.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: 'packed' }),
                            });
                            loadAll();
                          }}
                        >
                          <PackageCheck size={14} />
                          <span>Mark Packed</span>
                        </button>
                      )}
                      {ord.status !== 'billed' && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() =>
                            onLoadOrderToPos(ord, {
                              id: ord.household_id,
                              name: ord.household_name,
                              phone: ord.primary_phone,
                            })
                          }
                        >
                          <CheckCircle2 size={14} />
                          <span>Load to POS &amp; Bill</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
