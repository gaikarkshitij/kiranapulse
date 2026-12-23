import React, { useEffect, useState } from 'react';
import { AlertCircle, Plus, Search, SlidersHorizontal, Sparkles, Truck, X } from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { apiFetch } from '@/lib/api';
import { formatBaseQty, formatINR } from '@/lib/format';

interface InventoryPageProps {
  activeRole: 'owner' | 'helper';
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
}

export const InventoryPage: React.FC<InventoryPageProps> = ({ activeRole, onNotify }) => {
  const [products, setProducts] = useState<any[]>([]);
  const [stapleGroups, setStapleGroups] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [lowOnly, setLowOnly] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [skuForm, setSkuForm] = useState({
    name: '',
    hindi_name: '',
    aliases: '',
    barcode: '',
    staple_group_id: '',
    base_qty_bu: '1000',
    sell_unit: 'kg',
    is_loose: false,
    hsn: '1701',
    mrp_rupees: '60',
    sell_rupees: '55',
    cost_rupees: '48',
    opening_bu: '25000',
    reorder_bu: '10000',
  });
  const [classifying, setClassifying] = useState(false);

  const [adjustTarget, setAdjustTarget] = useState<any | null>(null);
  const [adjDelta, setAdjDelta] = useState('-1000');
  const [adjNote, setAdjNote] = useState('Damaged / torn packet');

  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [purForm, setPurForm] = useState({
    supplier_id: '1',
    invoice_no: `INV-${new Date().getFullYear()}-101`,
    invoice_date: new Date().toISOString().slice(0, 10),
    product_id: '',
    qty_bu: '25000',
    unit_cost_rupees: '42',
    tax_rate_bp: '0',
  });

  async function load() {
    try {
      const [pRes, sgRes, sRes, puRes] = await Promise.all([
        apiFetch(`/api/v1/products?q=${encodeURIComponent(q)}&low_stock_only=${lowOnly}&limit=100`),
        apiFetch('/api/v1/staple-groups'),
        apiFetch('/api/v1/suppliers'),
        apiFetch('/api/v1/purchases'),
      ]);
      setProducts(pRes.products || []);
      setStapleGroups(sgRes.staple_groups || []);
      setSuppliers(sRes.suppliers || []);
      setPurchases(puRes.purchases || []);
      if (!purForm.product_id && pRes.products?.length) {
        setPurForm((prev) => ({ ...prev, product_id: String(pRes.products[0].id) }));
      }
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  useEffect(() => {
    load();
  }, [q, lowOnly]);

  async function autoClassify() {
    if (!skuForm.name.trim()) return;
    setClassifying(true);
    try {
      const res = await apiFetch('/api/v1/ai/classify-sku', {
        method: 'POST',
        body: JSON.stringify({ name: skuForm.name, is_loose: skuForm.is_loose, prefer_llm: true }),
      });
      const sug = res.suggestion;
      setSkuForm((prev) => ({
        ...prev,
        staple_group_id: sug.staple_group_id || '',
        hsn: sug.hsn || prev.hsn,
        aliases: sug.aliases || prev.aliases,
        sell_unit: sug.sell_unit || prev.sell_unit,
      }));
      onNotify(
        `Classified (${res.is_llm ? 'Gemma 4 E2B' : 'Rule Engine'}): HSN ${sug.hsn}, GST ${(sug.gst_rate_bp / 100).toFixed(0)}%`,
        'success',
      );
    } catch (e: any) {
      onNotify(e.message, 'error');
    } finally {
      setClassifying(false);
    }
  }

  async function submitNewSku(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/products', {
        method: 'POST',
        body: JSON.stringify({
          name: skuForm.name,
          hindi_name: skuForm.hindi_name,
          aliases: skuForm.aliases,
          barcode: skuForm.barcode || null,
          staple_group_id: skuForm.staple_group_id || null,
          base_qty_bu: Number(skuForm.base_qty_bu) || 1000,
          sell_unit: skuForm.sell_unit,
          is_loose: skuForm.is_loose,
          hsn: skuForm.hsn,
          mrp_paise: Math.round(Number(skuForm.mrp_rupees) * 100),
          sell_price_paise: Math.round(Number(skuForm.sell_rupees) * 100),
          cost_price_paise: Math.round(Number(skuForm.cost_rupees) * 100),
          opening_stock_bu: Number(skuForm.opening_bu) || 0,
          reorder_level_bu: Number(skuForm.reorder_bu) || 0,
        }),
      });
      setAddOpen(false);
      onNotify(`Added SKU ${skuForm.name}`, 'success');
      load();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }

  async function submitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustTarget) return;
    try {
      await apiFetch('/api/v1/stock/adjust', {
        method: 'POST',
        body: JSON.stringify({
          product_id: adjustTarget.id,
          batch_id: adjustTarget.batches?.[0]?.id || null,
          qty_bu_delta: Number(adjDelta),
          reason: 'adjust',
          note: adjNote,
        }),
      });
      setAdjustTarget(null);
      onNotify('Stock adjustment logged to audit trail', 'success');
      load();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }

  async function submitPurchase(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplier_id: Number(purForm.supplier_id),
          invoice_no: purForm.invoice_no,
          invoice_date: purForm.invoice_date,
          lines: [
            {
              product_id: Number(purForm.product_id),
              qty_bu: Number(purForm.qty_bu),
              unit_cost_paise: Math.round(Number(purForm.unit_cost_rupees) * 100),
              tax_rate_bp: Number(purForm.tax_rate_bp),
            },
          ],
        }),
      });
      setPurchaseOpen(false);
      onNotify('Supplier purchase recorded & stock increased', 'success');
      load();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Inventory, GST 2.0 SKUs &amp; Supplier Purchases</h1>
          <div className="page-subtitle">
            Stock derived strictly from immutable movements · Loose unbranded (0%) vs packaged (5%/18%) share canonical staple groups
          </div>
        </div>
        {activeRole === 'owner' && (
          <div className="row-flex">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-[#12B76A] text-white"
              icon={<Truck />}
              iconPosition="start"
              onClick={() => setPurchaseOpen(true)}
            >
              Record Purchase
            </GlassButton>
            <GlassButton
              size="md"
              material="tinted"
              className="bg-[#175CD3] text-white"
              icon={<Plus />}
              iconPosition="start"
              onClick={() => setAddOpen(true)}
            >
              Add Product
            </GlassButton>
          </div>
        )}
      </div>

      <div className="surface surface-pad mb-4">
        <div className="row-flex mb-3 justify-between">
          <GlassInput
            size="md"
            start={<Search />}
            placeholder="Filter catalog (name, Hinglish, barcode)…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-full max-w-sm"
          />
          <GlassTabs<'all' | 'low'>
            aria-label="Stock Filter"
            size="md"
            value={lowOnly ? 'low' : 'all'}
            onValueChange={(v) => setLowOnly(v === 'low')}
            options={[
              { value: 'all', label: `All SKUs (${products.length})` },
              { value: 'low', label: 'Low Stock Only', icon: <AlertCircle size={14} /> },
            ]}
          />
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Canonical Staple Group</th>
                <th>HSN &amp; GST 2.0</th>
                <th>Sell Price</th>
                <th>Current Stock</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const low = p.stock_bu <= p.reorder_level_bu;
                const b = p.batches?.[0];
                return (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.name}</strong>
                      <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)' }}>
                        {p.hindi_name} {p.barcode ? `· ${p.barcode}` : '· Loose / Unbarcoded'}
                      </div>
                    </td>
                    <td>
                      {p.staple_group_name ? (
                        <span className="badge badge-accent">{p.staple_group_name}</span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-xs)' }}>Non-staple</span>
                      )}
                    </td>
                    <td>
                      <span className="mono">{p.hsn}</span>{' '}
                      <span className={`badge ${p.gst_rate_bp === 0 ? 'badge-green' : ''}`}>
                        {(p.gst_rate_bp / 100).toFixed(0)}% GST
                      </span>
                    </td>
                    <td className="mono">
                      {b ? `${formatINR(b.sell_price_paise)} / ${p.sell_unit}` : '—'}
                      {p.batches?.length > 1 && <span className="badge" style={{ marginLeft: 6 }}>{p.batches.length} MRPs</span>}
                    </td>
                    <td>
                      <span className={`badge mono ${low ? 'badge-red' : 'badge-green'}`}>
                        {formatBaseQty(p.stock_bu, p.base_unit)}
                      </span>
                    </td>
                    <td>
                      {activeRole === 'owner' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setAdjustTarget(p)}
                        >
                          <SlidersHorizontal size={13} />
                          <span>Adjust</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Purchases */}
      <div className="surface surface-pad">
        <h3 style={{ marginBottom: 10 }}>Recent Supplier Purchases</h3>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Invoice No</th>
                <th>Supplier</th>
                <th>Date</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {purchases.map((pu) => (
                <tr key={pu.id}>
                  <td className="mono">{pu.invoice_no}</td>
                  <td>{pu.supplier_name}</td>
                  <td className="mono">{pu.invoice_date}</td>
                  <td className="mono">{formatINR(pu.total_paise, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Product Modal */}
      {addOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card wide">
            <div className="modal-header">
              <h3>Add New Product SKU</h3>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAddOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={submitNewSku} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="row-flex">
                <div style={{ flex: 1 }}>
                  <label className="field-label">Product Name</label>
                  <input className="input" required value={skuForm.name} onChange={(e) => setSkuForm({ ...skuForm, name: e.target.value })} />
                </div>
                <div style={{ paddingTop: 18 }}>
                  <button type="button" className="btn" onClick={autoClassify} disabled={classifying || !skuForm.name}>
                    <Sparkles size={15} />
                    <span>{classifying ? 'Classifying…' : 'Auto-Classify with Gemma 4'}</span>
                  </button>
                </div>
              </div>

              <div className="grid-3">
                <div>
                  <label className="field-label">Canonical Staple Group</label>
                  <select className="select" value={skuForm.staple_group_id} onChange={(e) => setSkuForm({ ...skuForm, staple_group_id: e.target.value })}>
                    <option value="">None (non-staple)</option>
                    {stapleGroups.map((sg) => (
                      <option key={sg.id} value={sg.id}>{sg.canonical_name} ({sg.base_unit})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">HSN Code</label>
                  <input className="input mono" value={skuForm.hsn} onChange={(e) => setSkuForm({ ...skuForm, hsn: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Hinglish / Hindi Aliases</label>
                  <input className="input" value={skuForm.aliases} onChange={(e) => setSkuForm({ ...skuForm, aliases: e.target.value })} />
                </div>
              </div>

              <div className="grid-4">
                <div>
                  <label className="field-label">MRP (₹)</label>
                  <input type="number" className="input mono" value={skuForm.mrp_rupees} onChange={(e) => setSkuForm({ ...skuForm, mrp_rupees: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Sell Price (₹)</label>
                  <input type="number" className="input mono" value={skuForm.sell_rupees} onChange={(e) => setSkuForm({ ...skuForm, sell_rupees: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Opening Stock (g/ml/count)</label>
                  <input type="number" className="input mono" value={skuForm.opening_bu} onChange={(e) => setSkuForm({ ...skuForm, opening_bu: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Sell Unit</label>
                  <input className="input" value={skuForm.sell_unit} onChange={(e) => setSkuForm({ ...skuForm, sell_unit: e.target.value })} />
                </div>
              </div>

              <label className="row-flex" style={{ fontSize: 'var(--fs-sm)' }}>
                <input type="checkbox" checked={skuForm.is_loose} onChange={(e) => setSkuForm({ ...skuForm, is_loose: e.target.checked })} />
                <span>Sold loose by weight/amount</span>
              </label>

              <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-primary">Save Product</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {adjustTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 420 }}>
            <div className="modal-header">
              <h3>Adjust Stock · {adjustTarget.name}</h3>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAdjustTarget(null)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={submitAdjustment} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label className="field-label">Delta in base units ({adjustTarget.base_unit || 'count'}, negative = loss)</label>
                <input type="number" className="input mono" required value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Audit Reason</label>
                <input className="input" required value={adjNote} onChange={(e) => setAdjNote(e.target.value)} />
              </div>
              <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-primary">Record Adjustment</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Purchase Entry Modal */}
      {purchaseOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="modal-header">
              <h3>Record Supplier Purchase</h3>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPurchaseOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={submitPurchase} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="grid-2">
                <div>
                  <label className="field-label">Supplier</label>
                  <select className="select" value={purForm.supplier_id} onChange={(e) => setPurForm({ ...purForm, supplier_id: e.target.value })}>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Supplier Invoice No</label>
                  <input className="input mono" required value={purForm.invoice_no} onChange={(e) => setPurForm({ ...purForm, invoice_no: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="field-label">Product</label>
                <select className="select" value={purForm.product_id} onChange={(e) => setPurForm({ ...purForm, product_id: e.target.value })}>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Quantity (base units: g/ml/count)</label>
                  <input type="number" className="input mono" required value={purForm.qty_bu} onChange={(e) => setPurForm({ ...purForm, qty_bu: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Cost per Unit (₹)</label>
                  <input type="number" className="input mono" required value={purForm.unit_cost_rupees} onChange={(e) => setPurForm({ ...purForm, unit_cost_rupees: e.target.value })} />
                </div>
              </div>
              <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-primary">Post Purchase &amp; Update Stock</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
