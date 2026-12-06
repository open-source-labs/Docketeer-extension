import { lazy, useEffect } from 'react';
import { CurrentPath, navigate, useHashPath } from './navigation';
import SharedLayout from './components/SharedLayout/SharedLayout';

const Containers = lazy(() => import('./components/Containers/Containers'));
const VolumeHistory = lazy(() => import('./components/VolumeHistory/VolumeHistory'));
const Metrics = lazy(() => import('./components/Metrics/Metrics'));
const Snapshots = lazy(() => import('./components/Snapshots/Snapshots'));
const ProcessLogs = lazy(() => import('./components/ProcessLogs/ProcessLogs'));
const Images = lazy(() => import('./components/Images/Images'));
const Network = lazy(() => import('./components/Network/Network'));
const Configuration = lazy(() => import('./components/Configuration/Configuration'));

const pages: Record<string, React.ReactElement> = {
  '/containers': <Containers />,
  '/volume': <VolumeHistory />,
  '/metrics': <Metrics />,
  '/snapshots': <Snapshots />,
  '/logs': <ProcessLogs />,
  '/images': <Images />,
  '/network': <Network />,
  '/configuration': <Configuration />,
};

export default function App() {
  const path = useHashPath();
  const route = path.replace(/\/+$/, '').toLowerCase();
  let pagePath = route;
  try {
    // Decode each segment independently so an encoded slash stays inside its segment.
    pagePath = route.split('/').map(part => decodeURIComponent(part).replaceAll('/', '%2F')).join('/').toLowerCase();
  } catch { /* Malformed escapes do not match a page. */ }
  const redirect = pagePath === '' ? '/images' : pagePath === '/system-cleanup' ? '/containers' : undefined;
  useEffect(() => {
    if (redirect) navigate(redirect, true);
  }, [redirect]);
  const page = pages[pagePath];
  if (!page && !redirect) return null;
  return <CurrentPath.Provider value={path}>
    <SharedLayout>{page}</SharedLayout>
  </CurrentPath.Provider>;
}
