import page from '../Page.module.css';
import { lazy, Suspense } from 'react';
import LayerComparison from './LayerComparison';
import SystemResources from './SystemResources';

const HistoryChart = lazy(() => import('./HistoryChart'));

export default function Metrics() {
  return <main className={page.page}>
    <h1>Metrics</h1>

      <Suspense fallback={<p role="status">Loading resource history…</p>}><HistoryChart /></Suspense>
    <SystemResources />
    <LayerComparison />
  </main>;
}
