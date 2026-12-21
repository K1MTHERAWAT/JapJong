import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';

// โครงสร้างผลลัพธ์การส่งรหัส OTP
export interface SendOtpResult {
  success: boolean;  // สำเร็จหรือไม่ (true/false)
  id?: string;       // รหัสอ้างอิงอีเมล (Message ID) จาก SMTP (ถ้าส่งสำเร็จ)
  error?: string;    // ข้อความแจ้งเตือนข้อผิดพลาด (ถ้าส่งไม่สำเร็จ)
}

// ตัวเลือกเสริมสำหรับการส่งรหัส OTP ยืนยันการลงนาม
export interface SendSignOtpOptions {
  isDemo?: boolean;  // กำหนดว่าต้องการบังคับส่งในโหมดเดโม (Mock Dispatch) หรือไม่
}

/**
 * ฟังก์ชันตรวจสอบว่าเป็นอีเมลจำลองของสภาพแวดล้อมทดสอบ/เดโม หรือไม่
 * @param email อีเมลที่ต้องการตรวจสอบ
 * @returns true หากเป็นอีเมลจำลองของระบบ, false หากเป็นอีเมลจริงภายนอก
 */
export function isDemoEmail(email?: string | null): boolean {
  // หากไม่มีอีเมลส่งเข้ามา ให้ถือว่าเป็นจำลองทันที
  if (!email) return false;
  // ตัดช่องว่างหน้าหลังและแปลงเป็นตัวพิมพ์เล็กเพื่อความแม่นยำในการเปรียบเทียบ
  const lower = email.trim().toLowerCase();
  // ตรวจสอบนามสกุลโดเมนตัวอย่างทั้งหมดที่ใช้สำหรับระบบเดโม
  return (
    lower.endsWith('@namcham.go.th') ||  // โดเมน อบต.น้ำชำ จำลองใน Demo
    lower.endsWith('@example.com') ||    // โดเมนตัวอย่าง RFC
    lower.endsWith('@example.org') ||    // โดเมนตัวอย่าง RFC
    lower.endsWith('@test.com') ||       // โดเมนสำหรับทดสอบ
    lower.endsWith('@demo.local') ||     // โดเมนโลคอลเดโม
    lower.endsWith('.local')             // นามสกุลเครือข่ายโลคอลภายใน
  );
}

@Injectable()
export class EmailService {
  // สร้าง Logger สำหรับบันทึกข้อความลง Console/Log ของ NestJS
  private readonly logger = new Logger(EmailService.name);
  // ตัวแปรเก็บ Nodemailer SMTP Transporter instance (ค่าเริ่มต้นเป็น null)
  private transporter: Transporter | null = null;

  constructor() {
    // กำหนดค่าเริ่มต้นและเตรียม SMTP Transporter ทันทีที่ Service ถูกสร้าง
    this.ensureTransporter();
  }

  /**
   * ฟังก์ชันสร้างและเตรียมความพร้อมของ Nodemailer Transporter แบบ Singleton
   * หากสร้างไว้แล้วจะคืนค่าเดิมทันที หรือโหลดจาก SMTP_* ใน Environment
   */
  private ensureTransporter(): Transporter | null {
    if (this.transporter) return this.transporter;

    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();
    const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
    const parsedPort = Number(process.env.SMTP_PORT?.trim() || '465');
    const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 465;

    if (user && pass) {
      try {
        this.transporter = nodemailer.createTransport({
          host,
          port,
          secure: port === 465,
          auth: { user, pass },
        });
        this.logger.log(`SMTP transporter initialized (${host}:${port} as ${user}).`);
      } catch (err) {
        this.logger.error('Failed to initialize SMTP transporter:', err);
      }
    } else {
      this.logger.warn(
        'SMTP_USER / SMTP_PASS is not set. OTP emails will be logged to console in demo/development mode.',
      );
    }

    return this.transporter;
  }

  /**
   * ส่งอีเมลรหัส OTP สำหรับยืนยันตัวตนการลงนามเอกสารราชการ
   * @param toEmail อีเมลผู้รับปลายทาง
   * @param otpCode รหัสตัวเลข OTP 6 หลัก
   * @param recipientName ชื่อผู้รับ / ผู้มีอำนาจลงนาม
   * @param options ตัวเลือกเสริม เช่น บังคับโหมดเดโม
   */
  async sendSignOtpEmail(
    toEmail: string,
    otpCode: string,
    recipientName?: string,
    options?: SendSignOtpOptions,
  ): Promise<SendOtpResult> {
    // กำหนดหัวข้ออีเมล (Subject)
    const subject = `รหัส OTP สำหรับยืนยันการลงนามเอกสาร: ${otpCode} (อบต.)`;

    // ตรวจสอบว่าต้องทำงานในโหมดเดโมหรือไม่ (ดูจาก options หรือโดเมนอีเมลจำลอง)
    const isDemo = Boolean(options?.isDemo || isDemoEmail(toEmail));

    // โหมดเดโม: ข้ามการส่งอีเมลจริง เพื่อป้องกันการส่งออกไปยังอีเมลจำลอง
    if (isDemo) {
      this.logger.log(
        `\n========================================\n` +
        `📨 [DEMO EMAIL DISPATCH (โหมดเดโม)]\n` +
        `To: ${toEmail} (${recipientName || 'User'})\n` +
        `Subject: ${subject}\n` +
        `OTP CODE: >>> ${otpCode} <<<\n` +
        `Expires in: 5 minutes\n` +
        `หมายเหตุ: จำลองการส่งสำเร็จสำหรับโหมดเดโมตามเดิม\n` +
        `========================================\n`,
      );
      // คืนค่าสำเร็จพร้อมระบุ id เป็น demo-mock-dispatch
      return { success: true, id: 'demo-mock-dispatch' };
    }

    // สภาพแวดล้อม Unit Test (Vitest): ข้ามการยิง Network ออกภายนอกเพื่อความรวดเร็วและไม่ใช้โควต้า
    if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
      return { success: true, id: 'mock-local-dispatch' };
    }

    // กำหนดชื่อและอีเมลผู้ส่ง (ดึงจาก SMTP_FROM หรือใช้ SMTP_USER)
    const smtpUser = process.env.SMTP_USER?.trim() || 'noreply@gmail.com';
    const fromAddress =
      process.env.SMTP_FROM?.trim() || `"JapJong อบต." <${smtpUser}>`;

    // เทมเพลตเนื้อหาอีเมล HTML แบบทางการ สวยงาม อ่านง่ายบนมือถือและคอมพิวเตอร์
    const htmlContent = `
<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <title>รหัส OTP ยืนยันการลงนามเอกสารราชการ</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f4f6f8; margin: 0; padding: 24px; color: #1e293b; }
    .card { max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05); }
    .header { text-align: center; margin-bottom: 24px; border-bottom: 1px solid #f1f5f9; padding-bottom: 20px; }
    .title { font-size: 18px; font-weight: 700; color: #0f172a; margin: 0 0 6px 0; }
    .subtitle { font-size: 13px; color: #64748b; margin: 0; }
    .greeting { font-size: 14px; margin-bottom: 16px; color: #334155; }
    .otp-box { background: #f0fdf4; border: 2px dashed #16a34a; border-radius: 12px; padding: 24px; text-align: center; margin: 24px 0; }
    .otp-code { font-size: 36px; font-weight: 800; letter-spacing: 8px; color: #15803d; font-family: monospace; margin: 0; }
    .otp-timer { font-size: 12px; color: #166534; margin-top: 8px; font-weight: 500; }
    .info { font-size: 13px; line-height: 1.6; color: #475569; background: #f8fafc; border-radius: 8px; padding: 14px 16px; margin-bottom: 20px; }
    .warning { font-size: 12px; color: #dc2626; margin-top: 16px; }
    .footer { text-align: center; font-size: 11px; color: #94a3b8; margin-top: 32px; border-top: 1px solid #f1f5f9; padding-top: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1 class="title">องค์การบริหารส่วนตำบล (อบต.)</h1>
      <p class="subtitle">ระบบบริการออนไลน์และลงนามเอกสารอิเล็กทรอนิกส์ (จับจอง - JapJong)</p>
    </div>

    <div class="greeting">
      เรียนคุณ <strong>${recipientName || 'ผู้ลงนาม'}</strong>,
    </div>

    <p style="font-size: 14px; line-height: 1.6; color: #334155;">
      มีคำขอรหัส OTP สำหรับยืนยันตัวตนเพื่อลงนามในเอกสารราชการขององค์การบริหารส่วนตำบล โปรดใช้รหัส OTP ด้านล่างนี้เพื่อดำเนินการ:
    </p>

    <div class="otp-box">
      <div class="otp-code">${otpCode}</div>
      <div class="otp-timer">⏱️ รหัสนี้มีอายุการใช้งาน 5 นาที (ใช้ได้ครั้งเดียว)</div>
    </div>

    <div class="info">
      <div>🔒 <strong>การรักษาความปลอดภัย:</strong></div>
      <ul style="margin: 6px 0 0 0; padding-left: 20px;">
        <li>ระบบจำกัดการกรอกผิดพลาดได้ไม่เกิน 5 ครั้ง</li>
        <li>เมื่อยืนยันสำเร็จ คุณจะสามารถลงนามเอกสารในคิวได้ต่อเนื่องโดยไม่ต้องขอ OTP ซ้ำตลอดเซสชัน (30 นาที)</li>
        <li>ห้ามส่งต่อหรือเปิดเผยรหัสนี้แก่ผู้อื่นโดยเด็ดขาด</li>
      </ul>
    </div>

    <div class="warning">
      ⚠️ หากคุณไม่ได้เป็นผู้ทำรายการลงนามเอกสาร กรุณาติดต่อผู้ดูแลระบบ อบต. ทันที
    </div>

    <div class="footer">
      องค์การบริหารส่วนตำบล (อบต.)<br>
      ข้อความนี้เป็นการแจ้งเตือนอัตโนมัติ กรุณาอย่าตอบกลับอีเมลนี้
    </div>
  </div>
</body>
</html>
    `.trim();

    // ดึง instance ของ Nodemailer SMTP Transporter
    const transporter = this.ensureTransporter();
    if (transporter) {
      try {
        // ส่งอีเมลผ่าน Gmail SMTP (Nodemailer)
        const info = await transporter.sendMail({
          from: fromAddress,
          to: toEmail,
          subject,
          html: htmlContent,
        });

        this.logger.log(`SMTP email delivered successfully to ${toEmail} (ID: ${info.messageId})`);
        return { success: true, id: info.messageId };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.error(`Failed to dispatch email via SMTP to ${toEmail}:`, err);
        return { success: false, error: msg };
      }
    }

    // กรณีไม่มีการตั้งค่า SMTP_USER / SMTP_PASS ให้แสดง OTP ลงใน Console Log แทน
    this.logger.log(
      `\n========================================\n` +
      `📨 [DEMO / DEV EMAIL DISPATCH (NO SMTP CONFIG)]\n` +
      `To: ${toEmail} (${recipientName || 'User'})\n` +
      `Subject: ${subject}\n` +
      `OTP CODE: >>> ${otpCode} <<<\n` +
      `Expires in: 5 minutes\n` +
      `========================================\n`,
    );

    return { success: true, id: 'mock-local-dispatch' };
  }

  /**
   * ส่งอีเมลแจ้งเตือนผู้ดูแลระบบเมื่อเกิดข้อผิดพลาดร้ายแรงหรือระบบล่ม
   */
  async sendSystemAlertEmail(
    toEmail: string,
    subject: string,
    bodyText: string,
  ): Promise<SendOtpResult> {
    const transporter = this.ensureTransporter();
    if (!transporter) {
      return { success: false, error: 'SMTP is not configured' };
    }

    const fromAddress =
      process.env.SMTP_FROM?.trim() ||
      process.env.SMTP_USER?.trim() ||
      'noreply@japjong.local';

    try {
      const info = await transporter.sendMail({
        from: fromAddress,
        to: toEmail,
        subject,
        text: bodyText,
      });
      this.logger.log(`System alert email delivered to ${toEmail} (ID: ${info.messageId})`);
      return { success: true, id: info.messageId };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to send system alert email to ${toEmail}:`, err);
      return { success: false, error: msg };
    }
  }
}



