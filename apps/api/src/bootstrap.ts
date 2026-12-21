import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import * as express from 'express';

/**
 * โหลดค่าจากไฟล์ .env ในโฟลเดอร์ apps/api และโปรเจกต์หลัก (สำหรับการรันแบบ Local/Standalone)
 */
function loadLocalEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), 'apps/api/.env'),
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '../.env'),
    path.resolve(__dirname, '../../.env'),
  ];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf-8');
      for (const line of content.split(/\r?\n/)) {
        const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
        if (m) {
          let val = m[2].trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (val && (!process.env[m[1]] || process.env[m[1]] === '')) {
            process.env[m[1]] = val;
          }
        }
      }
    }
  }
}

loadLocalEnv();

import { AppModule } from './app.module';
import { getOtpSecret } from './auth/secret';
import { SystemMonitorService } from './monitor/system-monitor.service';

let processCrashHandlersRegistered = false;

/**
 * สร้างและตั้งค่า NestJS Express Application (ใช้ร่วมกันทั้ง Standalone Server และ Vercel Serverless)
 */
export async function createApp(): Promise<NestExpressApplication> {
  // บังคับตรวจสอบ OTP_SECRET ตั้งแต่ตอนเริ่มรันในโหมด production
  getOtpSecret();

  // สร้างอินสแตนซ์ของ NestJS Express Application ปิด bodyParser อัตโนมัติเพื่อปรับแต่งเอง
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  // กำหนดคำนำหน้าเส้นทาง API ทั้งหมดเป็น /api
  app.setGlobalPrefix('api');

  // URL Rewriting Middleware: ปรับเส้นทาง /auth/line, /line/webhook, /auth/sso-* ให้ชี้ไปที่ /api/* อัตโนมัติ
  app.use((req: express.Request, _res: express.Response, next: express.NextFunction) => {
    if (
      req.url.startsWith('/auth/line') ||
      req.url.startsWith('/line/webhook') ||
      req.url.startsWith('/auth/sso-callback') ||
      req.url.startsWith('/auth/sso-login') ||
      req.url.startsWith('/auth/sso-session') ||
      req.url.startsWith('/auth/me')
    ) {
      req.url = '/api' + req.url;
    }
    next();
  });

  // ตรวจสอบและแปลง Type ข้อมูลที่ส่งเข้ามาด้วย ValidationPipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );

  // รองรับ Reverse Proxy / PaaS / Serverless (เช่น Vercel, Cloud Run, Nginx) ให้จับ IP จริงผ่าน X-Forwarded-For
  app.set('trust proxy', 1);

  // Security headers ด้วย helmet (ปิด CSP เฉพาะในระดับ global เพื่อให้ Swagger UI แสดงผลได้)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  // ตั้ง body limit เป็น 20MB รองรับกระดาษ A4 (รูปภาพ/PDF) และภาพลายเซ็น พร้อมเก็บ rawBody สำหรับตรวจ X-Line-Signature
  app.use(
    express.json({
      limit: '20mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ limit: '20mb', extended: true }));

  // จัดการ Cross-Origin Resource Sharing (CORS) ตามรายการโดเมนที่ได้รับอนุญาต
  const allowedOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:3020,http://127.0.0.1:3020')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('ไม่อนุญาตการเชื่อมต่อข้ามโดเมน (CORS)'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  // ส่วนหัวความปลอดภัย HTTP ป้องกัน Clickjacking และ MIME-type Sniffing
  app.use((_req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // ตั้งค่า OpenAPI Interactive (Swagger UI) สำหรับทดสอบ API
  // ใช้ native dynamic import() เพื่อรองรับ @nestjs/swagger v12 (ESM) บน Vercel Serverless Runtime
  try {
    const { DocumentBuilder, SwaggerModule } = await (Function(
      'return import("@nestjs/swagger")',
    )() as Promise<typeof import('@nestjs/swagger')>);
    const swaggerConfig = new DocumentBuilder()
      .setTitle('JapJong API Documentation')
      .setDescription(
        'ระบบบริหารจัดการขอใช้สถานที่ราชการ ขอยืม–คืนครุภัณฑ์ แจ้งซ่อมบำรุง และระบบแจ้งเตือน LINE Official Account — ระบบจับจอง (JapJong)',
      )
      .setVersion('1.0.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'Token',
          name: 'Authorization',
          description: 'กรอก Session Token (เช่น ได้จาก POST /api/auth/login)',
          in: 'header',
        },
        'bearer',
      )
      .addTag('Authentication', 'เข้าสู่ระบบ, ลงทะเบียน, LINE Login, และจัดการโปรไฟล์')
      .addTag('Requests', 'คำขอจองสถานที่, ยืม-คืนครุภัณฑ์, แจ้งซ่อมบำรุง และการลงนาม')
      .addTag('Notifications', 'ศูนย์การแจ้งเตือน, การตั้งค่าช่องทางรับแจ้งเตือน, และ LINE OA Push Message')
      .addTag('Resources', 'ข้อมูลสถานที่และครุภัณฑ์ ตรวจสอบคิวว่างและสต็อก')
      .addTag('Documents', 'การตรวจสอบเอกสารราชการอิเล็กทรอนิกส์ด้วย QR Code')
      .addTag('Admin', 'ภาพรวมระบบ จัดการบัญชีผู้ใช้งาน สิทธิ์ และ Logs')
      .build();

    const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, swaggerDocument, {
      customSiteTitle: 'JapJong API · OpenAPI Interactive',
      customCss: `
        .swagger-ui .topbar { background-color: #047857; }
        .swagger-ui .topbar .topbar-wrapper a span { display: inline-block; font-weight: bold; }
      `,
      swaggerOptions: {
        persistAuthorization: true,
        filter: true,
        tagsSorter: 'alpha',
      },
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('Swagger UI setup skipped:', err instanceof Error ? err.message : err);
  }

  // ลงทะเบียนดักจับ uncaughtException และ unhandledRejection เพื่อเก็บ Log และส่งแจ้งเตือนเมื่อระบบล่ม
  if (!processCrashHandlersRegistered) {
    processCrashHandlersRegistered = true;
    const monitor = app.get(SystemMonitorService, { strict: false });
    process.on('uncaughtException', (err: Error) => {
      void monitor.reportCrash({
        level: 'fatal',
        source: 'uncaught_exception',
        message: err?.message || 'Uncaught Exception',
        stack: err?.stack,
      });
    });
    process.on('unhandledRejection', (reason: unknown) => {
      const err = reason instanceof Error ? reason : new Error(String(reason));
      void monitor.reportCrash({
        level: 'fatal',
        source: 'unhandled_rejection',
        message: err.message || 'Unhandled Promise Rejection',
        stack: err.stack,
      });
    });
  }

  return app;
}
