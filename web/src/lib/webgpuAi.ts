import { Backend, Engine, type Conversation } from '@litert-lm/core';

let cachedEngine: Engine | null = null;
let cachedSource = '';

export function isWebGpuSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

export function isWebEngineLoaded(): boolean {
  return cachedEngine !== null;
}

export function getLoadedWebModelSource(): string {
  return cachedSource;
}

export async function loadBrowserGemma4Engine(
  source: 'localhost' | 'huggingface' | File = 'huggingface',
): Promise<Engine> {
  if (!isWebGpuSupported()) {
    throw new Error('WebGPU is not available in this browser. Use Chrome/Edge desktop or select LiteRT-LM Python/Server backend.');
  }

  let modelInput: string | File;
  let sourceLabel: string;
  if (source instanceof File) {
    modelInput = source;
    sourceLabel = `local-file:${source.name}`;
  } else if (source === 'localhost') {
    modelInput = `${window.location.origin}/api/v1/ai/model-file/gemma-4-E2B-it-gpu.litertlm`;
    sourceLabel = 'localhost-cached';
  } else {
    modelInput = 'hf://litert-community/gemma-4-E2B-it-litert-lm';
    sourceLabel = 'hf://litert-community/gemma-4-E2B-it-litert-lm';
  }

  if (cachedEngine && cachedSource === sourceLabel) {
    return cachedEngine;
  }

  if (cachedEngine) {
    await cachedEngine.delete();
    cachedEngine = null;
  }

  const engine = await Engine.create({
    model: modelInput,
    backend: Backend.GPU,
    mainExecutorSettings: {
      maxNumTokens: 4096,
    },
  });
  cachedEngine = engine;
  cachedSource = sourceLabel;
  return engine;
}

export async function runBrowserGemma4Prompt(
  systemPrompt: string,
  userPrompt: string,
  enableThinking = false,
  onChunk?: (text: string) => void,
): Promise<{ text: string; thought: string; latencyMs: number }> {
  if (!cachedEngine) {
    throw new Error('Browser WebGPU Gemma 4 engine is not loaded yet.');
  }
  const t0 = performance.now();
  const conv: Conversation = await cachedEngine.createConversation({
    preface: {
      messages: [{ role: 'system', content: systemPrompt }],
      extra_context: { enable_thinking: enableThinking },
    },
    sessionConfig: {
      maxOutputTokens: 768,
    },
  });

  try {
    let text = '';
    let thought = '';
    if (onChunk) {
      for await (const chunk of conv.sendMessageStreaming(userPrompt)) {
        if (chunk.channels?.thought) {
          thought += chunk.channels.thought;
        }
        if (typeof chunk.content === 'string') {
          text += chunk.content;
          onChunk(chunk.content);
        } else if (Array.isArray(chunk.content)) {
          for (const part of chunk.content) {
            if (part.type === 'text') {
              text += part.text;
              onChunk(part.text);
            }
          }
        }
      }
    } else {
      const resp = await conv.sendMessage(userPrompt);
      thought = resp.channels?.thought ?? '';
      if (typeof resp.content === 'string') {
        text = resp.content;
      } else if (Array.isArray(resp.content)) {
        text = resp.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
      }
    }
    return {
      text: text.trim(),
      thought: thought.trim(),
      latencyMs: Math.round(performance.now() - t0),
    };
  } finally {
    await conv.delete();
  }
}

export async function unloadBrowserGemma4Engine(): Promise<void> {
  if (cachedEngine) {
    await cachedEngine.delete();
    cachedEngine = null;
    cachedSource = '';
  }
}
