import { Injectable, Logger, Optional } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { EmailService } from '../auth/email.service';
import { DbService } from '../db/db.service';

export type SystemErrorLevel = 'error' | 'fatal';
export type SystemErrorSource =
  | 'http_5xx'
  | 'uncaught_exception'
  | 'unhandled_rejection'
  | 'db_down'
  | 'startup_crash'
  | 'manual_test';

export interface SystemErrorReport {
  level: SystemErrorLevel;
  source: SystemErrorSource;
  message: string;
  stack?: string;
  method?: string;
  path?: string;
  statusCode?: number;
  userId?: string;
  ip?: string;
  forceAlert?: boolean;
}

export interface SystemErrorEntry extends Omit<SystemErrorReport, 'forceAlert'> {
  id: string;
  timestamp: string;
  service: string;
  environment: string;
  alerted: boolean;
}

const MAX_RECENT_ERRORS = 100;

@Injectable()
export class SystemMonitorService {
  private readonly logger = new Logger(SystemMonitorService.name);
  private readonly recentErrors: SystemErrorEntry[] = [];
  private readonly alertCooldownMap = new Map<string, number>();

  private alertsSentCount = 0;
  private lastAlertAt: string | null = null;
  private lastAlertError: string | null = null;

  constructor(
    @Optional() private readonly db?: DbService,
    @Optional() private readonly emailService?: EmailService,
  ) {}

  getLogDir(): string {
    const customDir = process.env.LOG_DIR?.trim();
    if (customDir) return path.resolve(customDir);
    if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
      return '/tmp/japjong-logs';
    }
    return path.resolve(process.cwd(), 'logs');
  }

  private getCooldownMs(): number {
    const parsed = Number(process.env.ALERT_COOLDOWN_MS ?? 60000);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 60000;
  }

  private shouldWriteFile(): boolean {
    if (process.env.LOG_DIR?.trim()) return true;
    return process.env.NODE_ENV !== 'test';
  }

  /**
   * บันทึก Error ลง Logger, ไฟล์รายวัน, DB Audit Log และส่งแจ้งเตือนเมื่อระบบขัดข้อง
   */
  async reportCrash(report: SystemErrorReport): Promise<SystemErrorEntry> {
    const timestamp = new Date().toISOString();
    const environment = process.env.NODE_ENV || 'development';
    const entry: SystemErrorEntry = {
      id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp,
      service: 'japjong-api',
      environment,
      level: report.level,
      source: report.source,
      message: report.message || 'Unknown system error',
      stack: report.stack,
      method: report.method,
      path: report.path,
      statusCode: report.statusCode,
      userId: report.userId,
      ip: report.ip,
      alerted: false,
    };

    this.recentErrors.unshift(entry);
    if (this.recentErrors.length > MAX_RECENT_ERRORS) {
      this.recentErrors.length = MAX_RECENT_ERRORS;
    }

    const routeInfo = entry.method && entry.path ? ` [${entry.method} ${entry.path}]` : '';
    this.logger.error(
      `[${entry.level.toUpperCase()}][${entry.source}]${routeInfo} ${entry.message}`,
      entry.stack,
    );

    if (this.shouldWriteFile()) {
      this.appendToLogFile(entry);
    }

    await this.recordInDatabase(entry);

    if (this.shouldSendAlert(entry, Boolean(report.forceAlert))) {
      entry.alerted = await this.dispatchAlerts(entry);
    }

    return entry;
  }

  getRecentErrors(limit = 50): SystemErrorEntry[] {
    const safeLimit = Math.max(1, Math.min(MAX_RECENT_ERRORS, limit));
    return this.recentErrors.slice(0, safeLimit);
  }

  getStatus() {
    const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim() || '';
    const alertEmails = this.getAlertEmails();
    const smtpConfigured = Boolean(process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim());
    return {
      service: 'japjong-api',
      environment: process.env.NODE_ENV || 'development',
      logDir: this.getLogDir(),
      recentErrorCount: this.recentErrors.length,
      webhookConfigured: Boolean(webhookUrl),
      emailConfigured: alertEmails.length > 0 && smtpConfigured,
      alertEmailCount: alertEmails.length,
      cooldownMs: this.getCooldownMs(),
      alertsSentCount: this.alertsSentCount,
      lastAlertAt: this.lastAlertAt,
      lastAlertError: this.lastAlertError,
    };
  }

  async sendTestAlert(): Promise<SystemErrorEntry> {
    return this.reportCrash({
      level: 'error',
      source: 'manual_test',
      message: 'ทดสอบระบบแจ้งเตือนเมื่อระบบขัดข้อง (Manual Test Alert)',
      forceAlert: true,
    });
  }

  private appendToLogFile(entry: SystemErrorEntry): void {
    try {
      const dir = this.getLogDir();
      fs.mkdirSync(dir, { recursive: true });
      const dateStr = entry.timestamp.slice(0, 10);
      const filePath = path.join(dir, `error-${dateStr}.log`);
      fs.appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf-8');
    } catch (err) {
      this.logger.warn(`Could not write error log file: ${(err as Error).message}`);
    }
  }

  private async recordInDatabase(entry: SystemErrorEntry): Promise<void> {
    if (!this.db || !this.db.dbAvailable) return;
    try {
      const detail = entry.path
        ? `${entry.source} (${entry.method || ''} ${entry.path}): ${entry.message}`
        : `${entry.source}: ${entry.message}`;
      await this.db.log('user', `ระบบขัดข้อง (${entry.level.toUpperCase()})`, detail.slice(0, 500), {
        id: 'system',
        name: 'SystemMonitor',
        role: 'ADMIN',
      });
      await this.db.notifyRole(
        'ADMIN',
        `⚠️ แจ้งเตือนระบบขัดข้อง (${entry.source})`,
        detail.slice(0, 300),
        '/admin',
      );
    } catch {
      // ไม่ให้การบันทึก Log ลง DB ขัดขวาง flow หลักเมื่อ DB มีปัญหา
    }
  }

  private shouldSendAlert(entry: SystemErrorEntry, forceAlert: boolean): boolean {
    if (forceAlert) return true;
    const cooldownMs = this.getCooldownMs();
    if (cooldownMs === 0) return true;

    const key = `${entry.source}:${entry.message.slice(0, 120)}`;
    const now = Date.now();
    const lastSent = this.alertCooldownMap.get(key);
    if (lastSent !== undefined && now - lastSent < cooldownMs) {
      return false;
    }
    this.alertCooldownMap.set(key, now);
    return true;
  }

  private getAlertEmails(): string[] {
    return (process.env.ALERT_EMAIL_TO || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  private async dispatchAlerts(entry: SystemErrorEntry): Promise<boolean> {
    let anySent = false;
    const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();
    const alertEmails = this.getAlertEmails();

    if (webhookUrl) {
      const ok = await this.sendWebhookAlert(webhookUrl, entry);
      if (ok) anySent = true;
    }

    if (alertEmails.length > 0 && this.emailService) {
      const subject = `[JapJong Alert][${entry.level.toUpperCase()}] ${entry.source}: ${entry.message.slice(0, 80)}`;
      const bodyText = this.formatPlainTextAlert(entry);
      for (const email of alertEmails) {
        const res = await this.emailService.sendSystemAlertEmail(email, subject, bodyText);
        if (res.success) anySent = true;
        else if (res.error) this.lastAlertError = res.error;
      }
    }

    if (anySent) {
      this.alertsSentCount += 1;
      this.lastAlertAt = new Date().toISOString();
      this.lastAlertError = null;
    }
    return anySent;
  }

  private formatPlainTextAlert(entry: SystemErrorEntry): string {
    const lines = [
      `🚨 แจ้งเตือนระบบขัดข้อง (${entry.service} / ${entry.environment})`,
      `ระดับ: ${entry.level.toUpperCase()}`,
      `แหล่งที่มา: ${entry.source}`,
      `เวลา: ${entry.timestamp}`,
    ];
    if (entry.method || entry.path) {
      lines.push(`เส้นทาง: ${entry.method || ''} ${entry.path || ''} (HTTP ${entry.statusCode ?? 500})`);
    }
    lines.push(`ข้อความ: ${entry.message}`);
    if (entry.stack) {
      lines.push('', 'Stack Trace:', entry.stack.slice(0, 1000));
    }
    return lines.join('\n');
  }

  private async sendWebhookAlert(webhookUrl: string, entry: SystemErrorEntry): Promise<boolean> {
    try {
      const text = this.formatPlainTextAlert(entry).slice(0, 1900);
      const lowerUrl = webhookUrl.toLowerCase();
      let payload: Record<string, unknown>;

      if (lowerUrl.includes('discord.com/api/webhooks') || lowerUrl.includes('discordapp.com/api/webhooks')) {
        payload = { content: text };
      } else if (lowerUrl.includes('hooks.slack.com')) {
        payload = { text };
      } else {
        payload = {
          service: entry.service,
          environment: entry.environment,
          level: entry.level,
          source: entry.source,
          message: entry.message,
          method: entry.method,
          path: entry.path,
          statusCode: entry.statusCode,
          stack: entry.stack?.slice(0, 1000),
          timestamp: entry.timestamp,
        };
      }

      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        this.lastAlertError = `Webhook returned HTTP ${response.status}`;
        this.logger.warn(`Alert webhook failed: HTTP ${response.status}`);
        return false;
      }
      return true;
    } catch (err) {
      this.lastAlertError = (err as Error).message;
      this.logger.warn(`Alert webhook error: ${(err as Error).message}`);
      return false;
    }
  }
}

/**
 * ส่งแจ้งเตือนฉุกเฉินกรณีเซิร์ฟเวอร์ล่มตั้งแต่ตอน Start (ก่อน Nest DI พร้อม)
 */
export async function reportStartupCrash(err: unknown): Promise<void> {
  const monitor = new SystemMonitorService();
  const error = err instanceof Error ? err : new Error(String(err));
  await monitor.reportCrash({
    level: 'fatal',
    source: 'startup_crash',
    message: error.message,
    stack: error.stack,
  });
}
