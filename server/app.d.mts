import type { Server } from 'node:http';

export function createApp(opts: {
  dataDir: string;
  token: string;
  allowedOrigins?: string[];
  maxBytes?: number;
}): Server;
