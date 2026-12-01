import type { ChartType, Plugin } from 'chart.js';

interface ChangeCardsOptions { changes: (number|null)[] }
declare module 'chart.js' {
  interface PluginOptionsByType<TType extends ChartType> {
    changeCards?: TType extends 'line' ? ChangeCardsOptions : never;
  }
}

export const changeCards: Plugin<'line', ChangeCardsOptions> = {
  id: 'changeCards',
  beforeDatasetsDraw({ ctx, scales: { x } }, _args, { changes }) {
    if (!x) return;
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#8996a4';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    changes.forEach((change, index) => {
      if (change===null) return;
      const center = x.getPixelForValue(index);
      const label = change > 0 ? `+${change}` : String(change);
      const width = ctx.measureText(label).width + 20;
      const flip = center + width > x.right;
      const left = flip ? center - width : center;
      const top = x.bottom + (flip ? 50 : 20);
      ctx.fillStyle = '#293641';
      ctx.fillRect(left, top, width, 20);
      ctx.strokeRect(left, top, width, 20);
      ctx.beginPath();
      ctx.moveTo(center, x.bottom);
      ctx.lineTo(center, top);
      ctx.stroke();
      ctx.fillStyle = change > 0 ? '#f398af' : change < 0 ? '#abddcb' : 'white';
      ctx.fillText(label, left + width / 2, top + 13);
    });
    ctx.restore();
  },
};

export function createCrosshair(): Plugin<'line'> {
  let point: { x: number; y: number } | undefined;
  return {
    id: 'crosshairLabel',
    afterDatasetsDraw({ ctx, chartArea: { top, bottom, left, right } }) {
      if (!point) return;
      ctx.save();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#2a3647';
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(left, point.y);
      ctx.lineTo(right, point.y);
      ctx.moveTo(point.x, top);
      ctx.lineTo(point.x, bottom);
      ctx.stroke();
      ctx.restore();
    },
    afterEvent(_chart, args) {
      const { x, y } = args.event;
      if (args.inChartArea && x !== null && y !== null) {
        point = { x, y };
        args.changed = true;
      } else if (point) {
        point = undefined;
        args.changed = true;
      }
    },
  };
}
