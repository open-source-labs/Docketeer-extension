import { createDockerDesktopClient } from '@docker/extension-api-client';
import { browserRequest } from './browserSession';
import { localEngineGuidance } from '../../../backend/contracts/engineTarget';
import { isRecord } from '../../../backend/contracts/record';

class DdFetchError extends Error {
  constructor(message: string, readonly statusCode: number) { super(message); }
}

export function desktopService() {
  try {
    return createDockerDesktopClient()?.extension?.vm?.service;
  } catch {
    return undefined;
  }
}

// Several inventory reads can encounter one selection error at the same time.
let targetCheck: Promise<void> | undefined;
let lastNotice = -Infinity;
function reportTargetConflict(service: NonNullable<ReturnType<typeof desktopService>>, error: unknown) {
  if (!isRecord(error) || error.statusCode !== 409 || performance.now() - lastNotice < 15_000) return;
  targetCheck ??= (async () => {
    try {
      const diagnostic: unknown = await service.request({ method: 'GET', url: '/api/docker/system/target', data: {}, headers: {} });
      if (isRecord(diagnostic) && diagnostic.unsupported === true) {
        lastNotice = performance.now();
        createDockerDesktopClient().desktopUI.toast.error(localEngineGuidance);
      }
    } catch { /* Preserve the original operation error if diagnostics are unavailable. */ }
  })().finally(() => { targetCheck = undefined; });
}

export async function ddClientRequest(
  url: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', body: unknown = {},
  headers: Record<string, string> = {}, signal?: AbortSignal,
): Promise<unknown> {
  const service = desktopService();
  signal?.throwIfAborted();
  if (service?.request) {
    try { return await service.request({ method, url, data: body, headers }); }
    catch (error) {
      if (url.startsWith('/api/docker/')) reportTargetConflict(service, error);
      throw error;
    }
  }

  const result = await browserRequest(url, {
    method, signal, headers: { 'Content-Type': 'application/json', ...headers },
    ...(method !== 'GET' && method !== 'DELETE' && { body: JSON.stringify(body) }),
  });
  if (!result.ok) {
    let message = result.statusText;
    try {
      const error: unknown = await result.json();
      if (typeof error === 'string') message = error;
      else if (isRecord(error)) {
        if (typeof error.message === 'string') message = error.message;
        else if (typeof error.error === 'string') message = error.error;
      }
    } catch { /* The HTTP status also identifies a non-JSON error. */ }
    throw new DdFetchError(message, result.status);
  }
  if (result.headers?.get('Content-Type')?.split(';')[0] === 'application/json') return result.json();
  // Older services return empty or text acknowledgements for successful writes.
  return result.json().catch(() => 'no json');
}

// A resource must occupy exactly one URL segment in both transports.
export function resourceSegment(value: string): string {
  if (typeof value !== 'string' || !value || value === '.' || value === '..') {
    throw new Error('Invalid resource identifier');
  }
  return encodeURIComponent(value);
}

// Mutation callers need an acknowledgement even for endpoints whose success body is empty.
export async function acknowledged(operation: () => Promise<unknown>): Promise<boolean> {
  try { await operation(); return true; } catch { return false; }
}
