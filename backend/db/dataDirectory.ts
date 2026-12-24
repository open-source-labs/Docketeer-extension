import { join } from 'node:path';

export const dataDirectory = process.env.DOCKETEER_DATA_DIR || '/var/lib/docketeer';
export const jobDirectory = join(dataDirectory, 'scan-jobs');
