let activeUserId = 1;

export function setActiveUserId(uid: number) {
  activeUserId = uid;
}

export function getActiveUserId(): number {
  return activeUserId;
}

/**
 * Resolves `/api/...` paths relative to the current document base so the app
 * works both directly at `http://localhost:8765/` and behind subpath proxies.
 */
export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const clean = path.replace(/^\/+/, '');
  if (typeof window === 'undefined') return `/${clean}`;
  const dir = window.location.pathname.endsWith('/')
    ? window.location.pathname
    : `${window.location.pathname.slice(0, window.location.pathname.lastIndexOf('/') + 1)}`;
  return `${dir}${clean}`;
}

export async function apiFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('X-User-Id', String(activeUserId));
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = await fetch(apiUrl(path), { credentials: 'same-origin', ...init, headers });
  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const err = await resp.json();
      if (err?.detail) detail = err.detail;
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail);
  }
  const ct = resp.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return (await resp.json()) as T;
  }
  return (await resp.text()) as unknown as T;
}

export async function streamMunimChat(
  message: string,
  history: { role: 'user' | 'assistant'; content: string }[],
  preferLlm: boolean,
  onMeta: (meta: any) => void,
  onToken: (tok: string) => void,
  onDone: () => void,
): Promise<void> {
  const resp = await fetch(apiUrl('/api/v1/ai/munim-chat/stream'), {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-User-Id': String(activeUserId),
    },
    body: JSON.stringify({ message, history, prefer_llm: preferLlm }),
  });
  if (!resp.ok || !resp.body) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n\n');
    buf = lines.pop() || '';
    for (const block of lines) {
      const trimmed = block.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = JSON.parse(trimmed.slice(5).trim());
      if (payload.type === 'meta') onMeta(payload);
      else if (payload.type === 'token') onToken(payload.text);
      else if (payload.type === 'done') onDone();
    }
  }
}
