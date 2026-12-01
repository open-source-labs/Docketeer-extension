import { sankey, type SankeyNode } from 'd3-sankey';
import type { NetworkAndContainer } from '../../../../types';

const colors = ['#94c2ed', '#a6d8ca', '#e6bd87', '#baade1', '#e5a9b9'] as const;

interface NodeData {
  id: string;
  name: string;
  kind: 'network' | 'container';
}

interface EdgeData {
  id: string;
  label: string;
  color: string;
}

export function layoutConnections(inventory: NetworkAndContainer[]) {
  const nodes = new Map<string, NodeData>();
  const links: (EdgeData & { source: string; target: string; value: number })[] = [];
  let networkCount = 0;
  for (const { networkName, networkId, containers } of inventory) {
    if (!containers.length) continue;
    const source = 'network:' + networkId;
    const color = colors[networkCount % colors.length] ?? colors[0];
    nodes.set(source, { id: source, name: networkName, kind: 'network' });
    networkCount++;
    for (const member of containers) {
      const target = 'container:' + member.ID;
      if (!nodes.has(target)) nodes.set(target, { id: target, name: member.Name, kind: 'container' });
      links.push({ source, target, value: 1, id: JSON.stringify([source, target]), color,
        label: `${networkName} → ${member.Name}` });
    }
  }
  if (!links.length) return null;
  const width = 1100;
  const height = Math.min(750, links.length * 50);
  const largestColumn = Math.max(networkCount, nodes.size - networkCount);
  // Reserve space for ribbons even when the diagram hits its maximum height.
  const padding = Math.min(40, (height - 40 - largestColumn) / Math.max(1, largestColumn - 1));
  const layout = sankey<NodeData, EdgeData>().nodeId(node => node.id)
    .nodeWidth(15).nodePadding(Math.max(0, padding)).extent([[10, 20], [width - 10, height - 20]]);
  const graph = layout({ nodes: [...nodes.values()], links });
  // The library uses one declaration for both input and output. Its layout has assigned
  // every node's bounds and value here. D3 mutates only the fresh graph above.
  type PositionedNode = NodeData & Required<Pick<SankeyNode<NodeData, EdgeData>, 'x0' | 'x1' | 'y0' | 'y1' | 'value'>>;
  return { width, height, nodes: graph.nodes as PositionedNode[], links: graph.links };
}
