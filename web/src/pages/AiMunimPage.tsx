import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bot,
  Cloud,
  Cpu,
  Download,
  HardDrive,
  Send,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import {
  GlassButton,
  GlassCard,
} from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { BorderBeam } from '@/components/magicui/border-beam';
import { OPERATE_EASE } from '@/components/motion/MotionPrimitives';
import { t, type UiLang } from '@/i18n/translations';
import { apiFetch, streamMunimChat } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import {
  getLoadedWebModelSource,
  isWebEngineLoaded,
  isWebGpuSupported,
  loadBrowserGemma4Engine,
  runBrowserGemma4Prompt,
  unloadBrowserGemma4Engine,
} from '@/lib/webgpuAi';

interface AiMunimPageProps {
  uiLang: UiLang;
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
  onStatusChanged: () => void;
}

function renderFormattedChatText(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*\n]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export const AiMunimPage: React.FC<AiMunimPageProps> = ({ uiLang, onNotify, onStatusChanged }) => {
  const [status, setStatus] = useState<any | null>(null);
  const [messages, setMessages] = useState<
    { role: 'user' | 'assistant'; content: string; badge?: string; latency?: number; thought?: string }[]
  >([
    {
      role: 'assistant',
      content:
        'Namaste ji 🙏 Main aapka Digital Accountant hoon. Aap mujhse shop ke udhaar, due ration list, 14-day supplier reorder, ya aaj ka hisaab Hinglish / Hindi / English mein pooch sakte hain — live store data par grounded!',
      badge: 'Ready',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [webLoading, setWebLoading] = useState(false);
  const [webLoaded, setWebLoaded] = useState(isWebEngineLoaded());

  async function refreshStatus() {
    try {
      const res = await apiFetch('/api/v1/ai/status');
      setStatus(res);
      onStatusChanged();
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  useEffect(() => {
    refreshStatus();
  }, []);

  // Poll download progress while active
  useEffect(() => {
    if (!status?.download?.active) return;
    const id = setInterval(refreshStatus, 1200);
    return () => clearInterval(id);
  }, [status?.download?.active]);

  async function updateConfig(patch: any) {
    const res = await apiFetch('/api/v1/ai/config', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setStatus(res);
    onStatusChanged();
    onNotify(`AI configuration updated (${res.effective_backend})`, 'info');
  }

  async function startDownload(variant: 'desktop' | 'web') {
    try {
      await apiFetch('/api/v1/ai/download', {
        method: 'POST',
        body: JSON.stringify({ model_id: 'litert-community/gemma-4-E2B-it-litert-lm', variant }),
      });
      onNotify(`Started resumable HuggingFace download (${variant} .litertlm)`, 'success');
      refreshStatus();
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  async function cancelDownload() {
    await apiFetch('/api/v1/ai/download/cancel', { method: 'POST' });
    refreshStatus();
  }

  async function loadWebGpu(src: 'huggingface' | 'localhost' | File) {
    setWebLoading(true);
    try {
      await loadBrowserGemma4Engine(src);
      setWebLoaded(true);
      await updateConfig({ preferred_runtime: 'browser_webgpu' });
      onNotify('Gemma 4 E2B loaded in Browser WebGPU!', 'success');
    } catch (e: any) {
      onNotify(e.message || 'WebGPU load failed', 'error');
    } finally {
      setWebLoading(false);
    }
  }

  async function sendQuestion(promptText?: string) {
    const q = (promptText ?? input).trim();
    if (!q || sending) return;
    if (!promptText) setInput('');

    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { role: 'user', content: q }]);
    setSending(true);

    try {
      // Browser WebGPU path (@litert-lm/core)
      if (status?.effective_backend === 'browser_webgpu' && isWebEngineLoaded()) {
        const ctx = await apiFetch('/api/v1/ai/context');
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', content: '', badge: 'Gemma 4 E2B (Browser WebGPU)' },
        ]);
        const sysP = `You are Digital Accountant for ${ctx.store.name}. Answer concisely in Hinglish using ONLY this live JSON: ${JSON.stringify(ctx)}`;
        const out = await runBrowserGemma4Prompt(sysP, q, Boolean(status.enable_thinking), (chunk) => {
          setMessages((prev) => {
            const copy = [...prev];
            const last = copy[copy.length - 1];
            copy[copy.length - 1] = { ...last, content: last.content + chunk };
            return copy;
          });
        });
        setMessages((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          copy[copy.length - 1] = {
            ...last,
            latency: out.latencyMs,
            thought: out.thought || undefined,
          };
          return copy;
        });
        return;
      }

      // Backend SSE streaming path (LiteRT-LM Python / Server / Offline Rule Engine)
      let metaInfo: any = {};
      setMessages((prev) => [...prev, { role: 'assistant', content: '', badge: 'Thinking…' }]);
      await streamMunimChat(
        q,
        history,
        true,
        (meta) => {
          metaInfo = meta;
          setMessages((prev) => {
            const copy = [...prev];
            const last = copy[copy.length - 1];
            const badgeLabel =
              meta.engine_used === 'cloud_gemma_api'
                ? `Cloud Gemma (${meta.model_id || 'gemma-4-26b-a4b-it'})`
                : meta.is_llm
                  ? `Gemma 4 (${meta.engine_used})`
                  : 'Instant Rule Engine';
            copy[copy.length - 1] = {
              ...last,
              badge: badgeLabel,
              latency: meta.latency_ms,
              thought: meta.thought || undefined,
            };
            return copy;
          });
        },
        (tok) => {
          setMessages((prev) => {
            const copy = [...prev];
            const last = copy[copy.length - 1];
            copy[copy.length - 1] = { ...last, content: last.content + tok };
            return copy;
          });
        },
        () => {
          if (metaInfo.fallback_reason && !metaInfo.is_llm) {
            // keep visible badge transparent
          }
        },
      );
    } catch (e: any) {
      onNotify(e.message || 'Chat failed', 'error');
    } finally {
      setSending(false);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>{t(uiLang, 'ai_title')}</h1>
          <div className="page-subtitle">{t(uiLang, 'ai_subtitle')}</div>
        </div>
        {status && (
          <div className="row-flex">
            <span className={`badge ${status.effective_backend === 'local_deterministic' ? 'badge-blue' : 'badge-green'}`}>
              Active Runtime: {status.effective_backend}
            </span>
            {status.cloud_gemma_configured ? (
              <span className="badge badge-green">
                <Cloud size={12} /> Cloud Gemma Live (Zero Download)
              </span>
            ) : (
              <span className="badge mono">
                {status.capabilities.cpu_count} vCPU · {Math.round(status.capabilities.mem_total_mb / 1024)} GB RAM
              </span>
            )}
          </div>
        )}
      </div>

      {/* Unboxed Liquid Glass Runtime Telemetry Strip */}
      {status && (
        <div className="glass-hero-band">
          <div className="grid-3">
            <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
              <div className="stat-label text-[#039855]">Active AI Engine</div>
              <div className="stat-value text-lg text-[#039855]">
                {status.effective_backend === 'cloud_gemma_api'
                  ? 'Cloud Gemma API'
                  : status.effective_backend}
              </div>
              <div className="stat-sub">
                {status.effective_backend === 'cloud_gemma_api'
                  ? `Hosted ${status.cloud_gemma_model} · Zero laptop download`
                  : status.running_on_cloud_run
                    ? 'Web Portal Mode · Grounded in your live store DB'
                    : `litert-lm v${status.capabilities.litert_lm_version || '—'} · 100% private on-device`}
              </div>
            </GlassCard>
            <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
              <div className="stat-label text-[#175CD3]">Cloud Gemma (Zero Download)</div>
              <div className="mt-1.5 truncate font-mono text-sm font-bold text-[#0F172A]">
                {status.cloud_gemma_configured
                  ? `${status.cloud_gemma_model} · Connected`
                  : 'Ready to Connect (GEMINI_API_KEY)'}
              </div>
              <div className="stat-sub">
                {status.cloud_gemma_configured
                  ? 'Runs in Google Cloud — no local download needed'
                  : 'Set free Google AI Studio key on server for hosted Cloud Gemma 4 / 3 4B'}
              </div>
            </GlassCard>
            <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
              <div className="stat-label">Browser WebGPU &amp; Local Mode</div>
              <div className="mt-1.5 text-sm font-bold text-[#0F172A]">
                WebGPU: {isWebGpuSupported() ? (webLoaded ? 'Loaded' : 'Supported') : 'CPU Fallback'}
              </div>
              <div className="stat-sub">
                {status.running_on_cloud_run
                  ? 'Optional client-side GPU mode or instant Rule Engine'
                  : `litert-lm serve (:9379): ${status.litert_server_reachable ? 'Online' : 'Standby'}`}
              </div>
            </GlassCard>
          </div>
        </div>
      )}

      <div className="ai-split">
        {/* Left: Digital Accountant Chat grounded in Live SQLite */}
        <div className="surface surface-pad relative overflow-hidden">
          {sending && (
            <BorderBeam size={90} duration={3.2} colorFrom="#175CD3" colorTo="#12B76A" borderWidth={2} />
          )}
          <div className="row-flex mb-3 justify-between">
            <div className="row-flex">
              <Bot size={18} color="var(--accent)" />
              <h3>Digital Accountant Assistant (Grounded in Live Store Data)</h3>
            </div>
            <Switch
              size="sm"
              color="#175CD3"
              label="Gemma 4 Thinking"
              labelSide="left"
              checked={Boolean(status?.enable_thinking)}
              onChange={(checked) => updateConfig({ enable_thinking: checked })}
            />
          </div>

          <div className="row-flex mb-3 gap-1.5">
            {[
              'Is hafte kiska samaan khatam hone wala hai?',
              '30 din se zyada udhaar kiska hai?',
              'Next 14 days supplier reorder list',
              'Aaj ka hisaab aur lift batao',
            ].map((chip) => (
              <button
                key={chip}
                type="button"
                className="chip-btn"
                onClick={() => sendQuestion(chip)}
                disabled={sending}
              >
                {chip}
              </button>
            ))}
          </div>

          <div className="chat-stream">
            {messages.map((m, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={OPERATE_EASE}
                className={`chat-bubble ${m.role}`}
              >
                {m.role === 'assistant' && m.badge && (
                  <div className="row-flex mb-1.5 gap-1.5">
                    <span className={`badge ${m.badge.includes('Gemma') ? 'badge-green' : 'badge-blue'}`}>
                      {m.badge}
                    </span>
                    {m.latency !== undefined && <span className="badge mono">{m.latency} ms</span>}
                  </div>
                )}
                {m.thought && (
                  <details className="mb-1.5 text-xs text-slate-500">
                    <summary>Gemma 4 Reasoning Thought</summary>
                    <div className="mt-1">{m.thought}</div>
                  </details>
                )}
                <div>{renderFormattedChatText(m.content)}</div>
              </motion.div>
            ))}
          </div>

          <form
            className="mt-3 flex items-center gap-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              sendQuestion();
            }}
          >
            <GlassInput
              id="munim-chat-input"
              size="md"
              placeholder="Hinglish / Hindi / English mein poochein…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="flex-1"
            />
            <GlassButton
              type="submit"
              size="md"
              material="tinted"
              className="bg-[#175CD3] text-white"
              icon={<Send />}
              iconPosition="start"
              disabled={sending || !input.trim()}
            >
              Ask
            </GlassButton>
          </form>
        </div>

        {/* Right: Cloud Gemma & Local Model Runtime Control */}
        <div className="flex flex-col gap-3.5">
          <div className="surface surface-pad">
            <div className="row-flex mb-3">
              <Cpu size={18} color="var(--green)" />
              <h3>Gemma Model Selector (Cloud &amp; Local)</h3>
            </div>

            {status && (
              <div className="flex flex-col gap-3">
                <GlassSelect
                  label="Target Model"
                  className="w-full"
                  value={status.preferred_model}
                  onValueChange={(val) => val && updateConfig({ preferred_model: val })}
                  options={status.models.map((m: any) => ({
                    value: m.id,
                    label: `${m.display_name || m.id}${m.recommended ? ' ★' : ''}`,
                  }))}
                />

                <GlassSelect
                  label="Execution Runtime"
                  className="w-full"
                  value={status.preferred_runtime}
                  onValueChange={(val) => val && updateConfig({ preferred_runtime: val })}
                  options={[
                    { value: 'auto', label: 'Auto (Cloud Gemma → Local → Rule Engine)' },
                    { value: 'cloud_gemma_api', label: 'Cloud Gemma API (Hosted · Zero Download)' },
                    { value: 'browser_webgpu', label: 'Browser WebGPU (@litert-lm/core)' },
                    { value: 'litert_lm_python', label: 'LiteRT-LM Python API (Desktop CPU/GPU)' },
                    { value: 'litert_lm_server', label: 'LiteRT-LM OpenAI Server (:9379)' },
                    { value: 'hf_transformers', label: 'HuggingFace Transformers (google/gemma-4-E2B*)' },
                    { value: 'local_deterministic', label: 'Offline Rule Engine (Instant 0-RAM)' },
                  ]}
                />

                <div className="surface-subtle p-3 text-xs">
                  <div>
                    <strong>Cloud Gemma API (Zero Download):</strong>{' '}
                    {status.cloud_gemma_configured
                      ? `Connected (${status.cloud_gemma_model})`
                      : 'Not configured (using Instant Rule Engine)'}
                  </div>
                  <div className="mt-1">
                    <strong>Browser WebGPU:</strong> {isWebGpuSupported() ? 'Supported' : 'Not available in this browser'}
                    {webLoaded && ` · Loaded (${getLoadedWebModelSource()})`}
                  </div>
                  {!status.running_on_cloud_run && (
                    <div className="mt-1">
                      <strong>litert-lm Python v{status.capabilities.litert_lm_version || '—'}:</strong>{' '}
                      {status.capabilities.litert_lm_python_available ? 'Installed' : 'Missing'} · Server:{' '}
                      {status.litert_server_reachable ? 'Online' : 'Stopped'}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Cloud vs Local Desktop Weights Card */}
          <div className="surface surface-pad">
            <div className="row-flex mb-2">
              {status?.running_on_cloud_run ? (
                <Cloud size={18} color="var(--accent)" />
              ) : (
                <HardDrive size={18} color="var(--brand-red)" />
              )}
              <h3>
                {status?.running_on_cloud_run
                  ? 'Web Portal AI · Zero Laptop Download'
                  : 'Local Weights · litert-community/gemma-4-E2B-it-litert-lm'}
              </h3>
            </div>

            {status?.running_on_cloud_run ? (
              <div className="text-xs text-slate-600" style={{ lineHeight: 1.55 }}>
                {status.cloud_gemma_configured ? (
                  <div className="banner banner-green" style={{ marginBottom: 10 }}>
                    <strong>Cloud Gemma is live!</strong> Portal users chat directly with{' '}
                    <code>{status.cloud_gemma_model}</code> in Google Cloud — zero downloads required.
                  </div>
                ) : (
                  <div className="banner banner-blue" style={{ marginBottom: 10 }}>
                    <strong>Web Portal Ready:</strong> Instant Rule Engine answers all live SQLite queries
                    today. Add a free Google AI Studio <code>GEMINI_API_KEY</code> to Cloud Run to activate
                    hosted <code>gemma-4-26b-a4b-it</code> / <code>gemma-3-4b-it</code> with zero laptop downloads.
                  </div>
                )}
                <p style={{ margin: '0 0 8px' }}>
                  Self-hosting on a shop laptop via <code>./start.sh</code>? Local hosts automatically unlock
                  1-click <code>gemma-4-E2B-it.litertlm</code> offline weights.
                </p>
              </div>
            ) : (
              <>
                <p className="mb-3 text-xs text-slate-500">
                  Ungated Apache-2.0 weights. Download once to <code>server/data/models/</code> for 100% offline inference.
                </p>

                {status?.download?.active ? (
                  <div>
                    <div className="row-flex mb-1 justify-between text-xs">
                      <span>Downloading {status.download.filename}…</span>
                      <span className="mono">
                        {status.download.percent}% ({formatBytes(status.download.downloaded_bytes)} / {formatBytes(status.download.total_bytes)}) · {status.download.speed_mbps} Mbps
                      </span>
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${status.download.percent}%` }} />
                    </div>
                    <div className="mt-2.5">
                      <GlassButton
                        size="sm"
                        material="tinted"
                        className="bg-[#D92D20] text-white"
                        icon={<Square />}
                        iconPosition="start"
                        onClick={cancelDownload}
                      >
                        Cancel Download (Resumable)
                      </GlassButton>
                    </div>
                  </div>
                ) : (
                  <div className="row-flex gap-2">
                    <GlassButton
                      size="sm"
                      material="tinted"
                      className="bg-[#175CD3] text-white"
                      icon={<Download />}
                      iconPosition="start"
                      onClick={() => startDownload('desktop')}
                    >
                      Desktop .litertlm (2.47 GB)
                    </GlassButton>
                    <GlassButton
                      size="sm"
                      material="clear"
                      icon={<Download />}
                      iconPosition="start"
                      onClick={() => startDownload('web')}
                    >
                      WebGPU .litertlm (2.23 GB)
                    </GlassButton>
                  </div>
                )}
              </>
            )}

            {status?.local_files?.length > 0 && (
              <div className="mt-3 text-xs">
                <strong>Downloaded locally:</strong>
                {status.local_files.map((f: any) => (
                  <div key={f.filename} className="mono text-[#039855]">
                    ✓ {f.filename} ({formatBytes(f.size_bytes)})
                  </div>
                ))}
              </div>
            )}

            {/* Browser WebGPU controls */}
            <div className="mt-3.5 border-t border-slate-200 pt-3">
              <div className="field-label">Browser WebGPU (`@litert-lm/core` v0.20.1)</div>
              <div className="row-flex gap-2">
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={<Sparkles />}
                  iconPosition="start"
                  disabled={!isWebGpuSupported() || webLoading}
                  onClick={() => loadWebGpu('huggingface')}
                >
                  {webLoading ? 'Loading WebGPU…' : 'Load from HF (WebGPU)'}
                </GlassButton>
                <label className="btn btn-sm cursor-pointer">
                  <Upload size={14} />
                  <span>Load Local .litertlm</span>
                  <input
                    type="file"
                    accept=".litertlm,.task"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) loadWebGpu(f);
                    }}
                  />
                </label>
                {webLoaded && (
                  <GlassButton
                    size="sm"
                    material="clear"
                    onClick={async () => {
                      await unloadBrowserGemma4Engine();
                      setWebLoaded(false);
                    }}
                  >
                    Unload
                  </GlassButton>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
