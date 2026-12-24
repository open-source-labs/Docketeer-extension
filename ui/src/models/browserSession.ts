const rememberedKey = 'docketeer.browserSession';
export function rememberedToken() {
  try { return localStorage.getItem(rememberedKey) ?? ''; } catch { return ''; }
}
function forget(candidate: string) {
  if (rememberedToken() === candidate) localStorage.removeItem(rememberedKey);
}
let token = '';
const listeners = new Set<() => void>();

export const hasBrowserSession = () => Boolean(token);
export function subscribeBrowserSession(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function updateToken(value: string) {
  token = value;
  for (const listener of listeners) listener();
}

function send(path: string, options: RequestInit, credential: string) {
  const origin = window.location.origin;
  const url = new URL(path, window.location.href);
  if (origin === 'null' || !path.startsWith('/api/') || url.origin !== origin || !url.pathname.startsWith('/api/')) {
    throw new Error('Invalid Docketeer API destination');
  }
  const headers = new Headers(options.headers);
  headers.set('Authorization', 'Bearer ' + credential);
  return fetch(url.href, { ...options, headers, mode: 'same-origin', redirect: 'error',
    credentials: 'omit', cache: 'no-store' });
}

export async function authorizeBrowser(candidate: string, remember = false) {
  if (candidate.length !== 64 || /[^a-f0-9]/.test(candidate)) return false;
  const response = await send('/api/session', { method: 'POST' }, candidate);
  if (response.status === 401) { forget(candidate); return false; }
  if (response.status !== 204) throw new Error('Session check unavailable');
  if (remember) localStorage.setItem(rememberedKey, candidate);
  updateToken(candidate);
  return true;
}

export async function browserRequest(path: string, options: RequestInit) {
  const sent = token;
  if (!sent) throw new Error('Enter the browser token to connect');
  const response = await send(path, options, sent);
  // An old response must not invalidate a newly entered credential.
  if (response.status === 401 && sent && token === sent) { forget(sent); updateToken(''); }
  return response;
}
