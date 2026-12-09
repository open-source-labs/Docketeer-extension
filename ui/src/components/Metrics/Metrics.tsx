import page from '../Page.module.css';
import HistoryChart from './HistoryChart';
import LayerComparison from './LayerComparison';
import SystemResources from './SystemResources';

export default function Metrics() {
  return <main className={page.page}>
    <h1>Metrics</h1>
    <HistoryChart />
    <SystemResources />
    <LayerComparison />
  </main>;
}
