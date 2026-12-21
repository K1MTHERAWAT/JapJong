import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { SystemMonitorService } from './system-monitor.service';

describe('SystemMonitorService', () => {
  const originalEnv = { ...process.env };
  let tempLogDir: string;

  beforeEach(() => {
    tempLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'japjong-monitor-test-'));
    process.env.LOG_DIR = tempLogDir;
    process.env.ALERT_COOLDOWN_MS = '60000';
    delete process.env.ALERT_WEBHOOK_URL;
    delete process.env.ALERT_EMAIL_TO;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
    fs.rmSync(tempLogDir, { recursive: true, force: true });
  });

  it('records errors in memory ring buffer and daily JSONL log file', async () => {
    const mockDb: any = {
      dbAvailable: true,
      log: vi.fn().mockResolvedValue(undefined),
      notifyRole: vi.fn().mockResolvedValue(undefined),
    };
    const monitor = new SystemMonitorService(mockDb);

    const entry = await monitor.reportCrash({
      level: 'error',
      source: 'http_5xx',
      message: 'Database query failed',
      method: 'GET',
      path: '/api/requests',
      statusCode: 500,
    });

    expect(entry.id).toMatch(/^err_/);
    expect(monitor.getRecentErrors(10)).toHaveLength(1);
    expect(monitor.getRecentErrors(10)[0].message).toBe('Database query failed');

    const dateStr = entry.timestamp.slice(0, 10);
    const logFile = path.join(tempLogDir, `error-${dateStr}.log`);
    expect(fs.existsSync(logFile)).toBe(true);
    const lines = fs.readFileSync(logFile, 'utf-8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]).source).toBe('http_5xx');

    expect(mockDb.log).toHaveBeenCalledTimes(1);
    expect(mockDb.notifyRole).toHaveBeenCalledWith(
      'ADMIN',
      expect.stringContaining('ระบบขัดข้อง'),
      expect.stringContaining('Database query failed'),
      '/admin',
    );
  });

  it('sends webhook alert formatted for Discord and deduplicates within cooldown', async () => {
    process.env.ALERT_WEBHOOK_URL = 'https://discord.com/api/webhooks/123456/abcdef';
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));

    const monitor = new SystemMonitorService();

    const first = await monitor.reportCrash({
      level: 'fatal',
      source: 'db_down',
      message: 'Connection refused',
    });
    const second = await monitor.reportCrash({
      level: 'fatal',
      source: 'db_down',
      message: 'Connection refused',
    });

    expect(first.alerted).toBe(true);
    expect(second.alerted).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://discord.com/api/webhooks/123456/abcdef');
    const body = JSON.parse(String(init?.body));
    expect(body.content).toContain('Connection refused');
    expect(monitor.getStatus().alertsSentCount).toBe(1);
  });

  it('sendTestAlert bypasses cooldown and sends alert', async () => {
    process.env.ALERT_WEBHOOK_URL = 'https://example.com/webhook';
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('ok', { status: 200 }));

    const monitor = new SystemMonitorService();
    const res1 = await monitor.sendTestAlert();
    const res2 = await monitor.sendTestAlert();

    expect(res1.alerted).toBe(true);
    expect(res2.alerted).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

describe('AllExceptionsFilter', () => {
  const createHost = () => {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const req = { method: 'POST', originalUrl: '/api/test', ip: '127.0.0.1' };
    const host: any = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => req,
      }),
    };
    return { host, status, json };
  };

  it('reports 500 errors to SystemMonitorService', () => {
    const mockMonitor: any = { reportCrash: vi.fn().mockResolvedValue(undefined) };
    const filter = new AllExceptionsFilter(mockMonitor);
    const { host, status, json } = createHost();

    filter.catch(new InternalServerErrorException('Boom'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalled();
    expect(mockMonitor.reportCrash).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'error',
        source: 'http_5xx',
        statusCode: 500,
        path: '/api/test',
      }),
    );
  });

  it('does not report 4xx client errors as system crashes', () => {
    const mockMonitor: any = { reportCrash: vi.fn() };
    const filter = new AllExceptionsFilter(mockMonitor);
    const { host, status } = createHost();

    filter.catch(new BadRequestException('Invalid input'), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(mockMonitor.reportCrash).not.toHaveBeenCalled();
  });
});
