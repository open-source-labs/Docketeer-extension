import { useEffect, useState } from 'react';
import { ContainerService } from '../../models/docker/ContainerService';
import { formatMetrics, type ContainerStats } from './containerMetrics';

// One foreground sweep at a time. Only mounted running cards request stats.
export function useContainerStats(ids: string) {
  const [metrics, setMetrics] = useState(new Map<string, ContainerStats>());
  useEffect(() => {
    const selected = ids.split(',').filter(Boolean);
    let lifetime: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;
    function stop() {
      clearTimeout(timer);
      lifetime?.abort();
      lifetime = undefined;
    }
    async function sweep(signal: AbortSignal) {
      for (let index = 0; index < selected.length && !signal.aborted; index += 3) {
        const samples = await Promise.all(selected.slice(index, index + 3).map(async id => {
          try {
            const sample = await ContainerService.sample(id, signal);
            return [id, sample && formatMetrics(sample)] as const;
          } catch { return [id, null] as const; }
        }));
        if (!signal.aborted) setMetrics(previous => {
          const next = new Map(previous);
          for (const [id, sample] of samples) {
            if (sample) next.set(id, sample);
            else next.delete(id);
          }
          return next;
        });
      }
      if (!signal.aborted) timer = setTimeout(() => { void sweep(signal).catch(() => console.warn('Statistics collection interrupted')); }, 1000);
    }
    function sync() {
      stop();
      setMetrics(new Map());
      if (!document.hidden && selected.length) {
        lifetime = new AbortController();
        void sweep(lifetime.signal).catch(() => console.warn('Statistics collection interrupted'));
      }
    }
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => { stop(); document.removeEventListener('visibilitychange', sync); };
  }, [ids]);
  return metrics;
}
