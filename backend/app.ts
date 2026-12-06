import monitoringRouter from './routers/docker/monitoringRouter';
import { createServer } from 'node:http';
import { apiHandler, Response, group, type Handler, type Route } from './http';
import { packagedTarget } from './controllers/docker/packagedTarget';
import { apiTransport } from './apiTransport';
import { commandInput } from './commandInput';
import containerRouter from './routers/docker/containerRouter';
import imageRouter from './routers/docker/imageRouter';
import volumeRouter from './routers/docker/volumeRouter';
import networkRouter from './routers/docker/networkRouter';
import systemRouter from './routers/docker/systemRouter';

export function stressHandler(): Handler {
  let stressing = false;
  return (req, res) => {
    if (stressing) {
      res.status(429).json({ error: 'CPU stress test already running' });
      return;
    }
    const duration = Number(req.query.duration ?? 30);
    stressing = true;
    let tick: NodeJS.Immediate;
    res.once('close', () => {
      clearImmediate(tick);
      stressing = false;
    });
    const startTime = Date.now();

    // CPU-intensive operation
    const stressCPU = () => {
      if (res.destroyed) return;
      const endTime = Date.now();
      if (endTime - startTime >= duration * 1000) {
        res.json({ message: `CPU stress test completed after ${duration} seconds` });
        return;
      }

      // Perform CPU-intensive calculations
      for (let i = 0; i < 1000000; i++) {
        Math.sqrt(Math.random() * 1000000);
      }

      // Continue the loop
      tick = setImmediate(stressCPU);
    };

    console.log(`Starting CPU stress test for ${duration} seconds...`);
    tick = setImmediate(stressCPU);
  };
}

export function createApiHandler(browser = false, token?: string) {
  const routes: Route[] = [
    ...group('/api/docker/monitoring', monitoringRouter),
    ...group('/api/docker/container', containerRouter),
    ...group('/api/docker/image', imageRouter),
    ...group('/api/docker/volume', volumeRouter),
    ...group('/api/docker/network', networkRouter),
    ...group('/api/docker/system', systemRouter),
  ];
  if (browser) routes.push({ method: 'POST', path: '/api/session', handler: (_req, res) => res.sendStatus(204) });
  if (process.env.STATUS === 'development' && process.env.NODE_ENV !== 'production') {
    const durationInput = commandInput({ query: {
      duration: value => value === undefined || (typeof value === 'string' && value.trim() === value &&
        /^\d{1,3}$/.test(value) && Number(value) <= 300),
    } }, 'Duration must be 0 to 300 seconds');
    routes.push({ method: 'POST', path: '/api/test/cpu-stress', guard: durationInput, handler: stressHandler() });
  }
  return apiHandler(routes, apiTransport(browser, token), () => packagedTarget(AbortSignal.timeout(2000)));
}

export function createApp(browser = false, token?: string) {
  return createServer({ ServerResponse: Response }, createApiHandler(browser, token));
}
