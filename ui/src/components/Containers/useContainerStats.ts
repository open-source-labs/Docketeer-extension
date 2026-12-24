import { useEffect, useState } from 'react';
import { ContainerService } from '../../models/docker/ContainerService';
import { formatMetrics, type ContainerStats } from './containerMetrics';

function createSampler(publish: (metrics: Map<string, ContainerStats>) => void) {
  const readings = new Map<string, ContainerStats>();
  const active = new Map<string, AbortController>();
  let visible = new Set<string>();
  let queue: string[] = [];
  let timer: ReturnType<typeof setTimeout>;

  async function read(id: string, controller: AbortController) {
    let reading: ContainerStats | null = null;
    try {
      const sample = await ContainerService.sample(id, controller.signal);
      if (sample) reading = formatMetrics(sample);
    } catch { /* An unavailable reading clears the previous value. */ }
    if (controller.signal.aborted) return;
    active.delete(id);
    if (reading) {
      readings.set(id, reading);
      publish(new Map(readings));
    } else if (readings.delete(id)) {
      publish(new Map(readings));
    }
    pump();
  }

  function pump() {
    while (active.size < 3 && queue.length) {
      const id = queue.shift()!;
      const controller = new AbortController();
      active.set(id, controller);
      void read(id, controller).catch(() => console.warn('Statistics collection interrupted'));
    }
    if (!active.size && visible.size) {
      // Get the second CPU counter promptly, then pace steady one-shot reads.
      const ready = [...visible].every(id => id.length === 64 && readings.get(id)?.CPUPerc?.endsWith('%'));
      timer = setTimeout(() => {
        queue = [...visible];
        pump();
      }, ready ? 3000 : 1000);
    }
  }

  return (ids: string[]) => {
    clearTimeout(timer);
    const next = new Set(ids);
    const unfinished = new Set(queue);
    const midSweep = active.size > 0;
    for (const [id, controller] of active) {
      if (!next.has(id)) {
        controller.abort();
        active.delete(id);
      }
    }
    for (const id of readings.keys()) if (!next.has(id)) readings.delete(id);
    // Keep unfinished work and admit new cards without repeating completed reads in this sweep.
    const waiting = ids.filter(id => !active.has(id) && (!midSweep || !visible.has(id) || unfinished.has(id)));
    queue = [...waiting.filter(id => !readings.has(id)), ...waiting.filter(id => readings.has(id))];
    visible = next;
    publish(new Map(readings));
    pump();
  };
}

export function useContainerStats(ids: string) {
  const [metrics, setMetrics] = useState(new Map<string, ContainerStats>());
  const [select] = useState(() => createSampler(setMetrics));
  useEffect(() => {
    const selected = ids.split(',').filter(Boolean);
    const sync = () => select(document.hidden ? [] : selected);
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [ids, select]);
  useEffect(() => () => select([]), [select]);
  return metrics;
}
