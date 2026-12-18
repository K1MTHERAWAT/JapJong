import type * as express from 'express';
import { createApp } from './bootstrap';

type ExpressHandler = (req: express.Request, res: express.Response) => void;

let cachedHandlerPromise: Promise<ExpressHandler> | null = null;

/**
 * สร้างและแคช Express handler จาก NestJS Application สำหรับ Vercel Serverless Functions
 */
async function getServerlessHandler(): Promise<ExpressHandler> {
  if (!cachedHandlerPromise) {
    cachedHandlerPromise = (async () => {
      const app = await createApp();
      await app.init();
      return app.getHttpAdapter().getInstance() as unknown as ExpressHandler;
    })().catch((err) => {
      cachedHandlerPromise = null;
      throw err;
    });
  }
  return cachedHandlerPromise;
}

export default async function handler(req: express.Request, res: express.Response): Promise<void> {
  const expressHandler = await getServerlessHandler();
  expressHandler(req, res);
}
