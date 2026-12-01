import monitoringRouter from './routers/docker/monitoringRouter';
import express, { NextFunction, Request, Response } from 'express';
import { apiTransport } from './apiTransport';
import { isRecord } from './contracts/record';
import { CommandError } from './controllers/operation';
import { commandInput } from './commandInput';
import { parse as parseQuery } from 'node:querystring';
import containerRouter from './routers/docker/containerRouter';
import imageRouter from './routers/docker/imageRouter';
import volumeRouter from './routers/docker/volumeRouter';
import networkRouter from './routers/docker/networkRouter';
import systemRouter from './routers/docker/systemRouter';

export function createApp(browser = false, token?: string) {
  // DO NOT USE CORS!
  // It will mess up the ddClientRequest!
  const app = express();
  // The HTTP request-line limit bounds the input. Never silently discard trailing fields.
  app.set('query parser', (query: string) => parseQuery(query, '&', '=', { maxKeys: 0 }));
  app.use('/api', apiTransport(browser, token));
  if (browser) app.post('/api/session', (_req, res) => res.sendStatus(204));
  // Limit command inputs separately from saved reports and monitoring configuration.
  app.post('/api/docker/image/savescan', express.json({ limit: '50mb' }));
  app.use(['/api/docker', '/api/test/cpu-stress'], express.json({ limit: '64kb' }), express.urlencoded({ extended: false, limit: '64kb' }));
  // The development Compose manifests set STATUS; the release manifest leaves it unset.
  if (process.env.STATUS === 'development' && process.env.NODE_ENV !== 'production') {
    let stressing = false;
    const durationInput = commandInput({ query: {
      duration: value => value === undefined || (typeof value === 'string' && value.trim() === value &&
        /^\d{1,3}$/.test(value) && Number(value) <= 300),
    } }, 'Duration must be 0 to 300 seconds');
    app.post('/api/test/cpu-stress', durationInput, (req: Request, res: Response) => {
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
    });
  }

  app.use('/api/docker/monitoring', monitoringRouter);
  app.use('/api/docker/container', containerRouter);
  app.use('/api/docker/image', imageRouter);
  app.use('/api/docker/volume', volumeRouter);
  app.use('/api/docker/network', networkRouter);
  app.use('/api/docker/system', systemRouter);

  // Catch-All Error Handler
  app.use('/', (_req: Request, res: Response): Response => {
    return res
      .status(404)
      .json({ error: 'Endpoint does not exist' });
  });

  // Global Error Handler
  app.use(
    // Express uses all four parameters to recognize error middleware.
    (err: unknown, _req: Request, res: Response, _next: NextFunction): Response | void => {
      if (err instanceof CommandError) {
        if (!res.destroyed) return res.status(err.status).json(err.message);
        return;
      }
      if (isRecord(err) && (err.status === 400 || err.status === 413)) {
        return res.status(err.status).json({ error: err.status === 413 ? 'Request too large' : 'Invalid request' });
      }
      // Unknown failures can contain private command output or database connection details.
      console.error('Unexpected backend request failure');
      return res.status(500).json('internal server error');
    }
  );

  return app;
}
