let activeUserId = 1;
let activeStoreId: string | null = null;
let authTokenProvider: (() => Promise<string | null>) | null = null;
let tenantResyncHandler: (() => Promise<boolean>) | null = null;

export function setActiveUserId(uid: number) {
  activeUserId = uid;
}

export function getActiveUserId(): number {
  return activeUserId;
}

export function setActiveStoreContext(storeId: string | null) {
  activeStoreId = storeId && storeId !== 'demo' ? storeId : null;
}

export function getActiveStoreId(): string | null {
  return activeStoreId;
}

export function setAuthTokenProvider(provider: (() => Promise<string | null>) | null) {
  authTokenProvider = provider;
}

export function setTenantResyncHandler(handler: (() => Promise<boolean>) | null) {
  tenantResyncHandler = handler;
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

async function buildApiHeaders(
  initHeaders?: HeadersInit,
  body?: BodyInit | null,
  includeStoreHeader = true,
): Promise<Headers> {
  const headers = new Headers(initHeaders || {});
  headers.set('X-User-Id', String(activeUserId));
  if (includeStoreHeader && activeStoreId) {
    headers.set('X-Store-Id', activeStoreId);
  }
  if (authTokenProvider && !headers.has('Authorization')) {
    const token = await authTokenProvider();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  if (body && !(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return headers;
}

export async function apiFetch<T = any>(
  path: string,
  init: RequestInit = {},
  options: { skipStoreHeader?: boolean; retryOnResync?: boolean } = {},
): Promise<T> {
  const includeStore = !options.skipStoreHeader;
  const allowRetry = options.retryOnResync !== false;
  const headers = await buildApiHeaders(init.headers, init.body, includeStore);

  let resp = await fetch(apiUrl(path), { credentials: 'same-origin', ...init, headers });

  // Transparently re-initialize the user's isolated store SQLite workspace if Cloud Run scaled to zero.
  if (
    resp.status === 404 &&
    resp.headers.get('X-Tenant-Needs-Sync') === '1' &&
    allowRetry &&
    includeStore &&
    activeStoreId &&
    tenantResyncHandler
  ) {
    const synced = await tenantResyncHandler();
    if (synced) {
      const retryHeaders = await buildApiHeaders(init.headers, init.body, includeStore);
      resp = await fetch(apiUrl(path), { credentials: 'same-origin', ...init, headers: retryHeaders });
    }
  }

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

export async function downloadApiFile(path: string, fallbackFilename: string): Promise<void> {
  const headers = await buildApiHeaders(undefined, undefined, true);
  let resp = await fetch(apiUrl(path), { credentials: 'same-origin', headers });
  if (
    resp.status === 404 &&
    resp.headers.get('X-Tenant-Needs-Sync') === '1' &&
    activeStoreId &&
    tenantResyncHandler
  ) {
    const synced = await tenantResyncHandler();
    if (synced) {
      const retryHeaders = await buildApiHeaders(undefined, undefined, true);
      resp = await fetch(apiUrl(path), { credentials: 'same-origin', headers: retryHeaders });
    }
  }
  if (!resp.ok) {
    throw new Error(`Download failed (HTTP ${resp.status})`);
  }
  const blob = await resp.blob();
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
}

export async function streamMunimChat(
  message: string,
  history: { role: 'user' | 'assistant'; content: string }[],
  preferLlm: boolean,
  onMeta: (meta: any) => void,
  onToken: (tok: string) => void,
  onDone: () => void,
): Promise<void> {
  const body = JSON.stringify({ message, history, prefer_llm: preferLlm });
  const headers = await buildApiHeaders(undefined, body, true);
  let resp = await fetch(apiUrl('/api/v1/ai/munim-chat/stream'), {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body,
  });

  if (
    resp.status === 404 &&
    resp.headers.get('X-Tenant-Needs-Sync') === '1' &&
    activeStoreId &&
    tenantResyncHandler
  ) {
    const synced = await tenantResyncHandler();
    if (synced) {
      const retryHeaders = await buildApiHeaders(undefined, body, true);
      resp = await fetch(apiUrl('/api/v1/ai/munim-chat/stream'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: retryHeaders,
        body,
      });
    }
  }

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
