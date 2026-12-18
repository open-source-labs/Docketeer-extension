import { Fragment, memo, useId, useLayoutEffect, useRef, useState } from 'react';
import styles from './LinePlot.module.css';

type Point = { x: number; y: number | null };
type Series = {
  name: string;
  color: string;
  points: Point[];
  dashed?: boolean;
  marker?: number;
  describe: (point: Point, index: number) => string;
};
type Props = {
  label: string;
  unit?: string;
  start: number;
  end: number;
  series: Series[];
  ticks: (width: number) => { value: number; label: string }[];
  changes?: (number | null)[];
  crosshair?: boolean;
};

const symbols = [
  'M0 -3a3 3 0 1 1 0 6a3 3 0 1 1 0 -6',
  'M-3 -3h6v6h-6z', 'M-2 -3h4q1 0 1 1v4q0 1 -1 1h-4q-1 0 -1 -1v-4q0 -1 1 -1',
  'M0 -4l4 4-4 4-4-4z', 'M0 -4l1 3 3 1-3 1-1 3-1-3-3-1 3-1z', 'M0 -4l4 7h-8z',
];

const Trace = memo(function Trace({ series, left, bottom, scaleX, scaleY, start }: {
  series: Series; left: number; bottom: number; scaleX: number; scaleY: number; start: number;
}) {
  const symbol = useId();
  let path = '';
  const points = [];
  for (const [i, point] of series.points.entries()) {
    if (point.y === null) continue;
    const x = left + (point.x - start) * scaleX;
    const y = bottom - point.y * scaleY;
    path += (series.points[i-1]?.y == null ? 'M' : 'L') + x + ',' + y;
    points.push(<g key={i} data-tip={i}>
      <use href={'#' + symbol} x={x} y={y} />
      <circle cx={x} cy={y} r="7" fill="transparent" />
    </g>);
  }
  return <g fill={series.color}>
    <defs><path id={symbol} d={symbols[series.marker ?? 0]} /></defs>
    <path d={path} fill="none" stroke={series.color} strokeWidth="2" strokeDasharray={series.dashed ? '5 3' : undefined} />
    {points}
  </g>;
});

export default function LinePlot({ label, unit, start, end, series, ticks, changes, crosshair }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const clip = useId();
  const [size, setSize] = useState({ width: 480, height: 220 });
  const [pointer, setPointer] = useState<{ x: number; y: number; series?: number; point?: number }>();
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  const { width, height } = size;
  const left = unit ? 74 : 45;
  const right = Math.max(left + 1, width - 32);
  const bottom = Math.max(18, height - (unit ? 28 : 42) - (changes ? 62 : 0));
  const top = 10;
  let max = 0;
  for (const line of series) for (const point of line.points) max = Math.max(max, point.y ?? 0);
  const rawStep = (max || 1) / 5;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = Math.max(unit ? 0 : 1, ([1, 2, 5, 10].find(n => n * magnitude >= rawStep) ?? 10) * magnitude);
  const intervals = Math.max(1, Math.ceil(max / step));
  const scaleY = (bottom - top) / (intervals * step);
  const scaleX = (right - left) / (end - start || 1);
  const x = (value: number) => left + (value - start) * scaleX;
  const active = pointer?.series === undefined ? undefined : series[pointer.series];
  const point = pointer?.point === undefined ? undefined : active?.points[pointer.point];
  return <div ref={host} className={styles.frame}>
    <svg role="img" aria-label={label} width="100%" height="100%" viewBox={`0 0 ${width || 1} ${height || 1}`}
      onPointerLeave={() => setPointer(undefined)} onPointerMove={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        const px = event.clientX - rect.left, py = event.clientY - rect.top;
        const hit = (event.target as Element).closest('[data-tip]');
        if (!hit && (px < left || px > right || py < top || py > bottom)) { setPointer(undefined); return; }
        setPointer({ x: px, y: py, series: hit ? Number(hit.closest('[data-series]')?.getAttribute('data-series')) : undefined,
          point: hit ? Number(hit.getAttribute('data-tip')) : undefined });
      }}>
      <defs><clipPath id={clip}><rect x={left - 4} y={top - 4} width={right-left+8} height={bottom-top+8} /></clipPath></defs>
      {Array.from({length: intervals + 1}, (_, i) => {
        const y = bottom - i * step * scaleY;
        return <g key={i}><line x1={left} x2={right} y1={y} y2={y} />
          <text x={left - 7} y={y + 4} textAnchor="end">{(i*step).toLocaleString(undefined,{notation: max >= 1e6 ? 'compact' : 'standard',maximumSignificantDigits:4})}</text></g>;
      })}
      {unit && <text transform={`translate(12 ${(bottom+top)/2}) rotate(-90)`} textAnchor="middle">{unit}</text>}
      {ticks(width).map(tick => <g key={tick.value}>
        {unit && <line x1={x(tick.value)} x2={x(tick.value)} y1={top} y2={bottom} />}
        <text x={x(tick.value)} y={bottom+17} textAnchor="middle">{tick.label.split('\n').map((part, i) =>
          <tspan key={i} x={x(tick.value)} dy={i ? 14 : 0}>{part}</tspan>)}</text>
      </g>)}
      <g clipPath={`url(#${clip})`}>{series.map((line,i) => <g key={line.name} data-series={i}>
        <Trace series={line} {...{left,bottom,scaleX,scaleY,start}} /></g>)}</g>
      {changes?.map((change,i) => {
        if (change === null) return null;
        const text = change > 0 ? '+' + change : String(change);
        const w = text.length * 9 + 18;
        const flip = x(i) + w > right;
        const y = bottom + (flip ? 77 : 48), edge = flip ? x(i)-w : x(i);
        return <Fragment key={i}><line x1={x(i)} x2={x(i)} y1={bottom+34} y2={y} />
          <rect x={edge} y={y} width={w} height="20" fill="#293641" stroke="#8996a4" />
          <text x={edge+w/2} y={y+15} textAnchor="middle" style={{fill: change > 0 ? '#f398af' : change < 0 ? '#abddcb' : 'white'}}>{text}</text></Fragment>;
      })}
      {crosshair && pointer && <path pointerEvents="none" d={`M${left} ${pointer.y}H${right} M${pointer.x} ${top}V${bottom}`} stroke="currentColor" strokeDasharray="5 5" />}
    </svg>
    {pointer && active && point && <div className={styles.tooltip} style={{
      left: pointer.x < width/2 ? pointer.x+8 : undefined, right: pointer.x >= width/2 ? width-pointer.x+8 : undefined,
      top: pointer.y < height/2 ? pointer.y : undefined, bottom: pointer.y >= height/2 ? height-pointer.y : undefined,
      borderColor: active.color }}>{active.describe(point, pointer.point!)}</div>}
  </div>;
}
