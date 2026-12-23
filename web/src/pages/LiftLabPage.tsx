import React, { useEffect, useState } from 'react';
import { Activity, ShieldCheck, TrendingUp } from 'lucide-react';
import {
  GlassActionButton,
  GlassCard,
  GlassTabs,
} from '@/components/liquid-glass';
import { NumberTicker } from '@/components/magicui/number-ticker';
import { t, type UiLang } from '@/i18n/translations';
import { apiFetch } from '@/lib/api';
import { formatINR } from '@/lib/format';

interface LiftLabPageProps {
  uiLang: UiLang;
  activeRole: 'owner' | 'helper';
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
}

export const LiftLabPage: React.FC<LiftLabPageProps> = ({ uiLang, activeRole, onNotify }) => {
  const [lift, setLift] = useState<any | null>(null);

  async function loadLift() {
    try {
      const res = await apiFetch('/api/v1/replenishment/lift');
      setLift(res);
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  useEffect(() => {
    loadLift();
  }, []);

  async function recompute() {
    const res = await apiFetch('/api/v1/replenishment/recompute', { method: 'POST' });
    onNotify(
      `Recomputed ${res.predictions_written} predictions (${res.due_baskets_created} new due baskets)`,
      'success',
    );
    await loadLift();
  }

  async function updateHoldoutPct(pctStr: string) {
    const pct = Number(pctStr);
    try {
      await apiFetch('/api/v1/store', {
        method: 'PATCH',
        body: JSON.stringify({ holdout_pct: pct }),
      });
      onNotify(`Holdout updated to ${pct}%`, 'info');
      loadLift();
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  if (!lift) return <div className="surface surface-pad">Loading Holdout Lift Lab…</div>;

  const gov = lift.governance;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>{t(uiLang, 'lift_title')}</h1>
          <div className="page-subtitle">{t(uiLang, 'lift_subtitle')}</div>
        </div>
        <GlassActionButton
          material="tinted"
          className="bg-[#175CD3] text-white"
          pendingLabel="Recomputing…"
          successLabel="Recomputed"
          resetAfter={2200}
          onAction={recompute}
          onActionError={(e: any) => onNotify(e?.message || 'Recompute failed', 'error')}
        >
          Recompute Predictions
        </GlassActionButton>
      </div>

      {/* Unboxed North-Star Metric Liquid Glass KPI Strip */}
      <div className="glass-hero-band">
        <div className="grid-4">
          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="stat-label text-[#039855]">North Star · Incremental Revenue</div>
            <div className="stat-value text-[#039855]">
              <NumberTicker value={Math.round((lift.irr_monthly_paise || 0) / 100)} prefix="₹" suffix="/mo" />
            </div>
            <div className="stat-sub">
              ({lift.lift_pp >= 0 ? `+${lift.lift_pp}` : lift.lift_pp} pp × {lift.n_due_monthly} due/mo × {formatINR(lift.avg_basket_paise)})
            </div>
          </GlassCard>

          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="stat-label">Measured Lift vs Holdout</div>
            <div className="stat-value" style={{ color: lift.lift_pp > 0 ? 'var(--green)' : 'var(--red)' }}>
              <NumberTicker
                value={Number(lift.lift_pp || 0)}
                prefix={lift.lift_pp >= 0 ? '+' : ''}
                suffix=" pp"
                decimalPlaces={1}
              />
            </div>
            <div className="stat-sub">
              95% CI: [{lift.ci95_low_pp} pp, +{lift.ci95_high_pp} pp]
            </div>
          </GlassCard>

          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="stat-label">Holdout Sample Size</div>
            <div className="stat-value">
              <NumberTicker value={Number(lift.n_holdout || 0)} />{' '}
              <span className="text-sm font-semibold text-slate-400">/ {lift.prd_gold_holdout_target}</span>
            </div>
            <div className="stat-sub">
              {lift.statistically_significant
                ? 'CI excludes 0 (validated lift)'
                : 'Collecting more holdout cycles'}
            </div>
          </GlassCard>

          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="stat-label">Holdout Allocation</div>
            <div className="stat-value">
              <NumberTicker value={Number(lift.holdout_pct || 0)} suffix="%" />
            </div>
            <div className="mt-2">
              {activeRole === 'owner' ? (
                <GlassTabs
                  aria-label="Holdout Percentage"
                  size="sm"
                  value={String(lift.holdout_pct)}
                  onValueChange={updateHoldoutPct}
                  options={[
                    { value: '5', label: '5%' },
                    { value: '10', label: '10%' },
                    { value: '15', label: '15%' },
                    { value: '20', label: '20%' },
                  ]}
                />
              ) : (
                <span className="stat-sub">Minimum 5% enforced by PRD</span>
              )}
            </div>
          </GlassCard>
        </div>
      </div>

      {/* Side-by-side comparison bar */}
      <div className="grid-2 mb-5">
        <div className="surface surface-pad">
          <div className="row-flex mb-3">
            <TrendingUp size={18} color="var(--green)" />
            <h3>Repurchase Rate Within [−7d, +14d] Window</h3>
          </div>

          <div className="mb-4">
            <div className="row-flex mb-1 justify-between text-sm">
              <strong>Nudged Households (Treatment, n={lift.n_treatment})</strong>
              <span className="mono">{lift.k_treatment}/{lift.n_treatment} ({lift.p_treatment_pct}%)</span>
            </div>
            <div className="lift-compare-track">
              <div
                className="lift-compare-fill"
                style={{
                  width: `${Math.min(100, lift.p_treatment_pct)}%`,
                  background: 'linear-gradient(90deg, #12B76A 0%, #039855 100%)',
                }}
              >
                {lift.p_treatment_pct}%
              </div>
            </div>
          </div>

          <div>
            <div className="row-flex mb-1 justify-between text-sm">
              <strong>Withheld Households (Random Holdout, n={lift.n_holdout})</strong>
              <span className="mono">{lift.k_holdout}/{lift.n_holdout} ({lift.p_holdout_pct}%)</span>
            </div>
            <div className="lift-compare-track">
              <div
                className="lift-compare-fill"
                style={{ width: `${Math.min(100, lift.p_holdout_pct)}%`, background: '#64748B' }}
              >
                {lift.p_holdout_pct}%
              </div>
            </div>
          </div>

          <div className="banner mt-4">
            <span>
              <strong>Why raw conversion is banned:</strong> Even with <em>zero</em> reminders, {lift.p_holdout_pct}% of due households buy anyway. Only the <strong>+{lift.lift_pp} pp</strong> gap is real retained revenue.
            </span>
          </div>
        </div>

        {/* Model Governance */}
        <div className="surface surface-pad">
          <div className="row-flex mb-3">
            <Activity size={18} color="var(--accent)" />
            <h3>Model Governance (90-Day Backtest vs Naive Baseline)</h3>
          </div>

          {gov ? (
            <>
              <div className="banner banner-green mb-3">
                <div className="row-flex">
                  <ShieldCheck size={16} />
                  <span>
                    Active Predictor: <strong>{gov.active_mode}</strong> ({gov.sample_size} cycle pairs evaluated)
                  </span>
                </div>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Model</th>
                      <th>M2 Hit Rate (±20% cycle)</th>
                      <th>MAE (Days)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><strong>KiranaPulse Median + Ration</strong></td>
                      <td className="mono font-bold text-[#039855]">
                        {gov.model_hit_rate_pct}%
                      </td>
                      <td className="mono">{gov.model_mae_days} d</td>
                    </tr>
                    <tr>
                      <td>Naive Baseline (Same as last gap)</td>
                      <td className="mono">{gov.baseline_hit_rate_pct}%</td>
                      <td className="mono">{gov.baseline_mae_days} d</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="mt-2.5 text-xs text-slate-500">
                PRD §8.10 rule: If the active model fails to beat the naive baseline on M2, KiranaPulse automatically falls back to the simpler baseline.
              </p>
            </>
          ) : (
            <p>Click Recompute Predictions to run 90-day governance backtest.</p>
          )}
        </div>
      </div>
    </div>
  );
};
