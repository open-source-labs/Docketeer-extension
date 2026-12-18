import React, { useRef, useState, useSyncExternalStore } from 'react';
import { authorizeBrowser, rememberedToken, hasBrowserSession, subscribeBrowserSession } from '../models/browserSession';

export default function BrowserAccess({ children }: { children: React.ReactNode }) {
  const connected = useSyncExternalStore(subscribeBrowserSession, hasBrowserSession);
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { protocol, hostname, port } = window.location;
  const trusted = window.top === window.self && protocol === 'http:' && port === '4000' &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(hostname);
  const [saved] = useState(() => trusted ? rememberedToken() : '');
  const [restoring, setRestoring] = useState(Boolean(saved));
  const [remember, setRemember] = useState(false);
  React.useEffect(() => {
    if (saved) authorizeBrowser(saved).catch(() => {}).finally(() => setRestoring(false));
  }, [saved]);
  if (!trusted) {
    return <main>Open Docketeer at http://localhost:4000 to connect.</main>;
  }
  if (connected) return <>{children}</>;

  if (restoring) return <main role="status">Connecting…</main>;

  async function connect(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const input = field.current;
    if (!input) return;
    const value = input.value.trim();
    input.value = '';
    setBusy(true);
    setError('');
    try {
      if (!await authorizeBrowser(value, remember)) {
        setError('Token rejected. Use the token file from the latest backend startup.');
        input.focus();
      }
    } catch {
      setError('Could not verify the token. Check that the browser backend and proxy are running.');
      input.focus();
    } finally {
      setBusy(false);
    }
  }
  return <main className="browser-access">
    <h1>Connect to Docketeer</h1>
    <form method="post" action="/api/session" onSubmit={connect}>
      <label htmlFor="browser-token">Browser token</label>
      <p id="token-help">Paste the token from the private file named in the backend startup logs.</p>
      <input id="browser-token" type="password" required ref={field} autoComplete="off"
        autoCapitalize="none" spellCheck={false} aria-describedby="token-help"
        onChange={() => { if (error) setError(''); }} />
      <label><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} /> Remember this browser</label>
      <button type="submit" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  </main>;
}
