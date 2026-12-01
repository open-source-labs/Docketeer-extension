type Mailbox = { email: string; name?: string };

function validEmail(email: string): boolean {
  const at = email.indexOf('@');
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  return email.length <= 254 && local.length <= 64 && !local.startsWith('.') &&
    !local.endsWith('.') && !local.includes('..') &&
    /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+$/i.test(email) &&
    domain.includes('.') && domain.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

// Consume the entire comma-separated list. A malformed entry invalidates the configuration.
function recipients(input: string): Mailbox[] | undefined {
  const result = new Map<string, Mailbox>();
  const entry = /\s*(?:(?:"([^"]+)"|([^,<>"]+?))\s*<([^<>]+)>|([^,<>"]+))\s*(,|$)/gy;
  while (entry.lastIndex < input.length) {
    const match = entry.exec(input);
    if (!match || (match[5] && entry.lastIndex === input.length)) return;
    const email = (match[3] ?? match[4])?.trim();
    if (!email || !validEmail(email)) return;
    const name = (match[1] ?? match[2])?.trim();
    result.set(email, name ? { email, name } : { email });
  }
  if (result.size) return [...result.values()];
}

export function notificationConfig() {
  if (process.env.DOCKETEER_EMAIL_ALERTS !== 'true') return;
  const { MAILTRAP_TOKEN: token, MAILTRAP_SENDER_EMAIL: email, ALERT_EMAIL_RECIPIENTS: list } = process.env;
  const name = process.env.MAILTRAP_SENDER_NAME ?? 'Docketeer Alert System';
  if (token && /^[A-Za-z0-9._~+/-]+=*$/.test(token) && email && validEmail(email) && list &&
      // Reject ASCII control bytes before constructing notification fields.
      // oxlint-disable-next-line no-control-regex
      !/[\x00-\x1f\x7f]/.test(list + email + name + token)) {
    const to = recipients(list);
    if (to) return { token, from: { email, name }, to };
  }
  console.error('Email alerts disabled: invalid Mailtrap sender, token or recipients.');
}

export async function deliver(metric: string, value: number, threshold: number, signal: AbortSignal): Promise<boolean> {
  const config = notificationConfig();
  if (signal.aborted || !config) return false;
  try {
    const response = await fetch('https://send.api.mailtrap.io/api/send', {
      method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: config.from, to: config.to, subject: 'Alert: ' + metric + ' threshold exceeded',
        text: `The metric "${metric}" has exceeded its threshold.\nCurrent value: ${value}\nThreshold: ${threshold}\nComparison: >` }),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error();
    return !signal.aborted;
  } catch {
    if (!signal.aborted) console.error('Mailtrap alert delivery failed.');
    return false;
  }
}
