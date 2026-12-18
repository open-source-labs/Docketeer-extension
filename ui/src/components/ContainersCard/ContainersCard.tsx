import React, { useEffect, useRef, useState } from 'react';
import type { ContainerPS } from '../../../../types';
import type { ContainerMetricKey } from '../Containers/containerMetrics';
import { useContainerStats } from '../Containers/useContainerStats';
import styles from '../Containers/Containers.module.css';
import RunningContainer from '../RunningContainer/RunningContainer';

interface ListProps {
  containerList: ContainerPS[];
  status: 'running' | 'stopped';
  hiddenMetrics: ContainerMetricKey[];
}

const ContainersCard = ({ containerList, status, hiddenMetrics }: ListProps): React.JSX.Element => {
  const [visibleCount, setVisibleCount] = useState(3);
  const [inView, setInView] = useState<string[]>([]);
  const holder = useRef<HTMLDivElement>(null);
  const canObserve = typeof IntersectionObserver !== 'undefined';
  const mounted = canObserve ? containerList.slice(0, visibleCount) : containerList;
  const ids = mounted.map(row => row.ID).join(',');
  const total = containerList.length;
  useEffect(() => {
    const nodes = holder.current?.children;
    if (!nodes?.length || !canObserve) return;
    const visible = new Set<string>();
    const last = nodes[nodes.length - 1];
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = entry.target.getAttribute('data-container-id');
        if (!id) continue;
        if (entry.isIntersecting) {
          visible.add(id);
          if (entry.target === last) setVisibleCount(n => Math.min(total, n + 3));
        } else visible.delete(id);
      }
      setInView([...visible]);
    });
    for (const node of Array.from(nodes)) observer.observe(node);
    return () => observer.disconnect();
  }, [ids, total, canObserve]);
  const observed = new Set(inView);
  const selected = mounted.filter(c => !canObserve || observed.has(c.ID)).map(c => c.statsId ?? c.ID).join(',');
  const samples = useContainerStats(status === 'running' ? selected : '');
  return <div ref={holder} className={styles.cardGroup}>{mounted.map(container => (
    <RunningContainer container={container} metrics={samples.get(container.statsId ?? container.ID)} key={container.ID}
      status={status} hiddenMetrics={hiddenMetrics} />
  ))}</div>;
};

export default ContainersCard;
