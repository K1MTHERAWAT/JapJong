import { createApp } from './bootstrap';
import { reportStartupCrash } from './monitor/system-monitor.service';

/**
 * =====================================================================
 * ไฟล์หลักเริ่มต้นระบบเซิร์ฟเวอร์ Backend API (Server Bootstrap Entrypoint)
 * =====================================================================
 * ใช้สำหรับรันเป็น Standalone HTTP Server (Local Dev, Docker, Node)
 */
async function bootstrap() {
  const app = await createApp();
  const port = Number(process.env.PORT ?? 4020);
  await app.listen(port, '0.0.0.0');
  // eslint-disable-next-line no-console
  console.log(
    `🚀 JapJong API running at http://localhost:${port}/api (DEMO_MODE: ${process.env.DEMO_MODE === 'true'})`,
  );
  // eslint-disable-next-line no-console
  console.log(`📚 OpenAPI Interactive Docs at http://localhost:${port}/api/docs`);
}

bootstrap().catch(async (err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal startup error:', err);
  await reportStartupCrash(err);
  process.exit(1);
});
