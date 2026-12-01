import { lazy } from 'react';
import { Navigate, Routes, Route } from 'react-router';
import SharedLayout from './components/SharedLayout/SharedLayout';

const Containers = lazy(() => import('./components/Containers/Containers'));
const VolumeHistory = lazy(() => import('./components/VolumeHistory/VolumeHistory'));
const Metrics = lazy(() => import('./components/Metrics/Metrics'));
const Snapshots = lazy(() => import('./components/Snapshots/Snapshots'));
const ProcessLogs = lazy(() => import('./components/ProcessLogs/ProcessLogs'));
const Images = lazy(() => import('./components/Images/Images'));
const Network = lazy(() => import('./components/Network/Network'));
const Configuration = lazy(() => import('./components/Configuration/Configuration'));

export default function App() {
  return (
    <Routes>
      <Route element={<SharedLayout />}>
        <Route index element={<Navigate to="/images" replace />} />
        <Route path="containers" element={<Containers />} />
        <Route path="volume" element={<VolumeHistory />} />
        <Route path="metrics" element={<Metrics />} />
        <Route path="snapshots" element={<Snapshots />} />
        <Route path="logs" element={<ProcessLogs />} />
        <Route path="images" element={<Images />} />
        <Route path="network" element={<Network />} />
        <Route path="system-cleanup" element={<Navigate to="/containers" replace />} />
        <Route path="configuration" element={<Configuration />} />
      </Route>
    </Routes>
  );
}
