import { useMemo } from 'react';
import { sankeyLinkHorizontal } from 'd3-sankey';
import type { NetworkAndContainer } from '../../../../types';
import { layoutConnections } from './networkGraph';

const linkPath = sankeyLinkHorizontal();
const formatCount = new Intl.NumberFormat('en-US');

export default function NetworkDiagram({ inventory }: { inventory: NetworkAndContainer[] }) {
  const graph = useMemo(() => layoutConnections(inventory), [inventory]);
  if (!graph) return null;
  const { width, height, nodes, links } = graph;
  return <svg role="img" aria-label="Network and container connections" width={width} height={height}
    viewBox={`0 0 ${width} ${height}`} fill="white"
    style={{ maxWidth: '100%', height: 'auto', font: '1rem Bai Jamjuree, sans-serif' }}>
    <g>{nodes.map(node => <rect key={node.id} x={node.x0} y={node.y0} width={node.x1 - node.x0}
      height={node.y1 - node.y0} fill={node.kind === 'network' ? 'LightSlateGray' : 'WhiteSmoke'}>
      <title>{`${node.name}\n${formatCount.format(node.value)} connection${node.value === 1 ? '' : 's'}`}</title>
    </rect>)}</g>
    <g fill="none" strokeOpacity={0.8}>{links.map(link => <g key={link.id}>
      <path d={linkPath(link) ?? undefined} stroke={link.color} strokeWidth={link.width} />
      <title>{link.label}</title>
    </g>)}</g>
    <g>{nodes.map(node => <text key={node.id} x={node.kind === 'network' ? node.x1 - 12 : node.x0 + 12}
      y={node.y0 - 12} dy="0.35em" textAnchor={node.kind === 'network' ? 'start' : 'end'}>
      {node.name.slice(0, 40)}
    </text>)}</g>
  </svg>;
}
