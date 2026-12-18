import { useState } from 'react';
import styles from './GraphModal.module.css';
import type { ImageType, EverythingObj } from '../../../../../types';
import { severityGroups, isSeverity } from '../../../../../backend/contracts/scan';
import { totalCounts } from '../../../models/scans/severityCounts';
import { severityPalette } from '../../../models/scans/severityPalette';

interface GraphModalProps {
  image: ImageType;
  onDetails: (severity: keyof EverythingObj) => void;
}

export default function GraphModal({ image, onDetails }: GraphModalProps) {
  const counts = image.Vulnerabilities ?? {};
  // Each slice follows its severity even when some levels have no matches.
  const levels = Object.keys(counts).filter(isSeverity);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [active, setActive] = useState<string>();
  const total = totalCounts(counts);
  const visible = levels.filter(level => !hidden.has(level) && counts[level]);
  const sum = visible.reduce((n, level) => n + counts[level]!, 0);
  const labels: { x: number; y: number; width: number }[] = [];
  let accumulated = 0;
  return <div className={styles.graphContainer}><div className={styles.pieCanvas}>
    <div className={styles.legend}>{levels.map(level => <button key={level} type="button"
      aria-pressed={!hidden.has(level)} onClick={() => setHidden(previous => {
        const next = new Set(previous);
        if (next.has(level)) next.delete(level); else next.add(level);
        return next;
      })}><span style={{background:severityPalette[level]}} />{level}</button>)}</div>
    <svg className={styles.pie} viewBox="-102 -102 204 204" role="group" aria-label="Vulnerabilities by severity">
      {visible.map(level => {
        const start = accumulated / sum * 2 * Math.PI;
        accumulated += counts[level]!;
        const end = accumulated / sum * 2 * Math.PI;
        const mid = (start + end) / 2;
        const percentage = Math.round(100 * counts[level]! / total) + '%';
        const x = 50*Math.sin(mid), y = -50*Math.cos(mid), width = percentage.length*6;
        const showLabel = labels.every(other => Math.abs(other.x-x) > (other.width+width)/2 || Math.abs(other.y-y)>12);
        if (showLabel) labels.push({x,y,width});
        const group = severityGroups.find(([name]) => name === level)![1];
        const path = visible.length === 1 ? 'M0 -100a100 100 0 1 1 0 200a100 100 0 1 1 0 -200Z' :
          `M0 0L${100*Math.sin(start)} ${-100*Math.cos(start)}A100 100 0 ${end-start>Math.PI ? 1 : 0} 1 ${100*Math.sin(end)} ${-100*Math.cos(end)}Z`;
        return <g key={level} role="button" tabIndex={0} aria-label={level+' '+percentage}
          onPointerEnter={() => setActive(level)} onPointerLeave={() => setActive(undefined)}
          onFocus={() => setActive(level)} onBlur={() => setActive(undefined)}
          onClick={() => onDetails(group)} onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onDetails(group); }
          }}>
          <path d={path} fill={severityPalette[level]} stroke="#192330" strokeWidth="1.2" />
          {showLabel && <text x={x} y={y} dominantBaseline="middle" textAnchor="middle">{percentage}</text>}
        </g>;
      })}
    </svg>
    {visible.map(level => active === level && <div key={level} className={styles.tooltip}
      style={{borderColor:severityPalette[level]}}><strong>{level}</strong>
      {image.Top3Obj?.[severityGroups.find(([name]) => name === level)![1]]?.map(([name,count],i) =>
        <div key={i}>{i+1}. {name} ({count})</div>)}</div>)}
  </div></div>;
}
