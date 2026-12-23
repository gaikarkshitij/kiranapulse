import React, { useState } from 'react';
import { Camera, Check, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatBaseQty, formatINR } from '../lib/format';

interface AiOrderImportModalProps {
  open: boolean;
  onClose: () => void;
  onAddItems: (items: any[]) => void;
}

export const AiOrderImportModal: React.FC<AiOrderImportModalProps> = ({ open, onClose, onAddItems }) => {
  const [text, setText] = useState('2 kg chini\n1 litre sarson tel\n500g toor dal\n₹50 poha');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any | null>(null);
  const [err, setErr] = useState('');

  if (!open) return null;

  async function runTextParse() {
    setLoading(true);
    setErr('');
    try {
      const res = await apiFetch('/api/v1/ai/parse-order', {
        method: 'POST',
        body: JSON.stringify({ text, prefer_llm: true }),
      });
      setResult(res);
    } catch (e: any) {
      setErr(e.message || 'Parse failed');
    } finally {
      setLoading(false);
    }
  }

  async function runParchiUpload() {
    if (!file) return;
    setLoading(true);
    setErr('');
    try {
      const fd = new FormData();
      fd.append('image', file);
      fd.append('note_hint', text);
      fd.append('prefer_llm', 'true');
      const res = await apiFetch('/api/v1/ai/parse-parchi', { method: 'POST', body: fd });
      setResult(res);
    } catch (e: any) {
      setErr(e.message || 'Image parse failed');
    } finally {
      setLoading(false);
    }
  }

  const matchedItems = (result?.items || []).filter((i: any) => i.matched);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card wide">
        <div className="modal-header">
          <div className="row-flex">
            <Sparkles size={18} color="var(--accent)" />
            <h3>AI Order &amp; Parchi Importer (Gemma 4 E2B / Local Parser)</h3>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <label className="field-label" htmlFor="ai-order-textarea">
          Paste WhatsApp / Hinglish / Hindi grocery order
        </label>
        <textarea
          id="ai-order-textarea"
          className="textarea"
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />

        <div className="row-flex" style={{ marginTop: 10 }}>
          <button type="button" className="btn btn-primary" onClick={runTextParse} disabled={loading}>
            <Sparkles size={16} />
            <span>{loading ? 'Parsing…' : 'Parse Text Order'}</span>
          </button>

          <label className="btn" style={{ cursor: 'pointer' }}>
            <Camera size={16} />
            <span>{file ? file.name : 'Upload Parchi Photo'}</span>
            <input
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </label>

          {file && (
            <button type="button" className="btn btn-green" onClick={runParchiUpload} disabled={loading}>
              Read Parchi Image
            </button>
          )}
        </div>

        {err && <div className="banner banner-red" style={{ marginTop: 12 }}>{err}</div>}

        {result && (
          <div style={{ marginTop: 16 }}>
            <div className="row-flex" style={{ marginBottom: 8 }}>
              <span className={`badge ${result.is_llm ? 'badge-green' : 'badge-blue'}`}>
                {result.is_llm ? `Gemma 4 E2B (${result.engine_used})` : 'Offline Rule Engine'}
              </span>
              <span className="badge mono">{result.latency_ms} ms</span>
              {result.fallback_reason && (
                <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)' }}>
                  {result.fallback_reason}
                </span>
              )}
            </div>

            {result.raw_text && (
              <div className="surface-subtle" style={{ padding: 10, fontSize: 'var(--fs-xs)', marginBottom: 10 }}>
                {result.raw_text}
              </div>
            )}

            <div className="table-wrap surface" style={{ marginBottom: 12 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Input Line</th>
                    <th>Matched Catalog SKU</th>
                    <th>Qty / Amount</th>
                    <th>Est. Price</th>
                  </tr>
                </thead>
                <tbody>
                  {(result.items || []).map((it: any, idx: number) => (
                    <tr key={idx}>
                      <td>{it.raw_line}</td>
                      <td>
                        {it.matched ? (
                          <strong>{it.product_name}</strong>
                        ) : (
                          <span className="badge badge-red">No match ({it.product_name})</span>
                        )}
                      </td>
                      <td className="mono">
                        {it.amount_paise
                          ? formatINR(it.amount_paise)
                          : it.qty_bu
                            ? formatBaseQty(it.qty_bu, it.base_unit)
                            : '—'}
                      </td>
                      <td className="mono">
                        {it.matched && it.qty_bu && it.base_qty_bu
                          ? formatINR(
                              it.amount_paise || Math.round((it.qty_bu * it.unit_price_paise) / it.base_qty_bu),
                            )
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-green"
                disabled={matchedItems.length === 0}
                onClick={() => {
                  onAddItems(matchedItems);
                  onClose();
                }}
              >
                <Check size={16} />
                <span>Add {matchedItems.length} Matched Items to Bill</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
