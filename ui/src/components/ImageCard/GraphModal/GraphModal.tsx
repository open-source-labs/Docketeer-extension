import { useLightAppearance } from '../../../models/useLightAppearance';
import styles from './GraphModal.module.css';
import { Chart as ChartJS, ArcElement, Tooltip as ChartToolTip, Legend, type ChartData, type ChartOptions } from 'chart.js';
import { Pie } from 'react-chartjs-2';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import type { ImageType, EverythingObj } from '../../../../../types';
import { severityGroups, isSeverity } from '../../../../../backend/contracts/scan';
import { totalCounts } from '../../../models/scans/severityCounts';
import { severityPalette } from '../../../models/scans/severityPalette';

ChartJS.register(ArcElement, ChartToolTip, Legend);

interface GraphModalProps {
  image: ImageType;
  onDetails: (severity: keyof EverythingObj) => void;
}

export default function GraphModal({ image, onDetails }: GraphModalProps) {
  const counts = image.Vulnerabilities ?? {};
  // Each slice follows its severity even when some levels have no matches.
  const levels = Object.keys(counts).filter(isSeverity);
  const fills = levels.map(level => severityPalette[level]);
  const dataVul = levels.map(level => counts[level] ?? 0);
  const total = totalCounts(counts);
  const light = useLightAppearance();
  const options: ChartOptions<'pie'> = {
    onClick: (_event, elements) => {
      const point = elements[0];
      if (!point) return;
      const label = levels[point.index];
      const severity = severityGroups.find(([level]) => level === label);
      if (severity) onDetails(severity[1]);
    },
    plugins: {
      legend: { labels: { font: { size: 16 }, color: light ? '#24364a' : 'white' } },
      datalabels: {
        display: 'auto', color: '#182330', font: { size: 16 },
        formatter: (value: number) => `${total ? Math.round(value * 100 / total) : 0}%`,
      },
      tooltip: {
        callbacks: {
          title: ctx => `${ctx[0]?.label ?? ''}`,
          label: ctx => {
            const severity = severityGroups.find(([level]) => level === ctx.label);
            const packages = severity && image.Top3Obj?.[severity[1]];
            return [
              ...(packages ?? []).map(([name, count], index) => `${index + 1}. ${name} (${count})`),
            ];
          },
        },
        titleFont: { size: 15 }, bodyFont: { size: 14 }, backgroundColor: '#000f1c', borderWidth: 2,
        borderColor: ctx => fills[ctx.tooltip.dataPoints?.[0]?.dataIndex ?? 0],
      },
    },
  };

  // Pie chart props
  const data: ChartData<'pie'> = {
		labels: levels,
		datasets: [
			{
				label: 'Count: ',
				data: dataVul,
				backgroundColor: fills,
        borderColor: '#192330',
        borderWidth: 2,
			},
		],
	};

  return (
    <div className={styles.graphContainer}>
					<div className={styles.pieCanvas}>
						<Pie aria-label="Vulnerabilities by severity"
							data={data}
							options={options}
							plugins={[ChartDataLabels]}
						/>
					</div>
				</div>
	);
}
