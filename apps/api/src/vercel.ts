import type * as express from 'express';
import { createApp } from './bootstrap';
import { DbService } from './db/db.service';

type ExpressHandler = (req: express.Request, res: express.Response) => void;

let cachedRuntimePromise: Promise<{ handler: ExpressHandler; db: DbService }> | null = null;

/**
 * สร้างและแคช Express handler จาก NestJS Application สำหรับ Vercel Serverless Functions
 */
async function getServerlessRuntime(): Promise<{ handler: ExpressHandler; db: DbService }> {
  if (!cachedRuntimePromise) {
    cachedRuntimePromise = (async () => {
      const app = await createApp();
      await app.init();
      const db = app.get(DbService);
      const handler = app.getHttpAdapter().getInstance() as unknown as ExpressHandler;
      return { handler, db };
    })().catch((err) => {
      cachedRuntimePromise = null;
      throw err;
    });
  }
  return cachedRuntimePromise;
}

export default async function handler(req: express.Request, res: express.Response): Promise<void> {
  const { handler: expressHandler, db } = await getServerlessRuntime();
  if (!req.url.startsWith('/api/health')) {
    await db.syncFromDatabaseIfNeeded(500);
  }
  expressHandler(req, res);
}
