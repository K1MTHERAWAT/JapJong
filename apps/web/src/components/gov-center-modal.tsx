'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '@/components/auth-context';
import { roleHomePath } from '@/components/shell';
import { Icon } from '@/components/icons';
import { setStoredAuth } from '@/lib/api';
import {
  buildGovCenterLineAuthorizeUrl,
  GovConsentRequiredError,
  loginGovCenterWithPassword,
  logGovSsoDiagnostic,
} from '@/lib/sso-config';

/**
 * ไอคอนสัญลักษณ์ LINE SVG Component
 */
export function LineIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M19.365 9.863c.349.002.63.285.63.631 0 .348-.281.63-.63.63h-2.12v1.341h2.12c.349 0 .63.283.63.631 0 .348-.281.63-.63.63h-2.752a.63.63 0 0 1-.63-.63V7.868c0-.348.281-.63.63-.63h2.752c.349 0 .63.282.63.63 0 .348-.281.63-.63.63h-2.12v1.365h2.12zm-4.704 3.232c0 .348-.282.63-.63.63a.628.628 0 0 1-.504-.254l-2.023-2.775v2.4c0 .347-.282.629-.63.629a.63.63 0 0 1-.631-.63V7.868c0-.348.282-.63.631-.63a.63.63 0 0 1 .504.254l2.023 2.776V7.868c0-.348.281-.63.63-.63.348 0 .63.282.63.63v5.227zm-5.864 0c0 .348-.282.63-.63.63a.63.63 0 0 1-.631-.63V7.868c0-.348.282-.63.631-.63.348 0 .63.282.63.63v5.227zM6.55 10.494h-2.12v2.601c0 .348-.282.63-.63.63a.63.63 0 0 1-.63-.63V7.868c0-.348.281-.63.63-.63.348 0 .63.282.63.63v2.626h2.12c.349 0 .63.282.63.63 0 .348-.281.63-.63.63zM12 2C6.477 2 2 5.925 2 10.767c0 4.398 3.668 8.082 8.618 8.683.336.073.792.222.908.51.104.258.068.663.033.924l-.145.875c-.044.267-.206 1.043.914.569 1.12-.474 6.046-3.56 8.249-6.096C21.65 14.07 22 12.482 22 10.767 22 5.925 17.523 2 12 2z" />
    </svg>
  );
}

/**
 * ไอคอนสัญลักษณ์หน่วยงานราชการ Gov SVG Component
 */
export function GovIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M3 21h18" />
      <path d="M5 21V10l7-5 7 5v11" />
      <path d="M9 21v-4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v4" />
      <line x1="10" y1="10" x2="14" y2="10" />
    </svg>
  );
}

interface GovCenterAuthPanelProps {
  mode?: 'login' | 'register';
  pdpa?: boolean;
  disabled?: boolean;
  onRequirePdpa?: () => void;
  onSuccess?: () => void;
  onCancel?: () => void;
}

/**
 * ฟอร์มยืนยันตัวตนผ่าน Gov Center (IAM-GOV SSO)
 * รองรับทั้งการเชื่อมต่อผ่าน LINE Direct Flow และอีเมล/รหัสผ่านของ Gov Center
 */
export function GovCenterAuthPanel({
  mode = 'login',
  pdpa = true,
  disabled = false,
  onRequirePdpa,
  onSuccess,
  onCancel,
}: GovCenterAuthPanelProps) {
  const router = useRouter();
  const { refreshMe } = useAuth();

  const [govEmail, setGovEmail] = useState('');
  const [govPassword, setGovPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [govError, setGovError] = useState('');
  const [govSubmitting, setGovSubmitting] = useState(false);

  const isRegister = mode === 'register';
  const submitLabel = isRegister ? 'ลงทะเบียน' : 'เข้าสู่ระบบ';
  const isBusy = disabled || govSubmitting;

  const handleGovCenterLineRedirect = () => {
    if (!pdpa) {
      onRequirePdpa?.();
      return;
    }
    setGovError('');
    setGovSubmitting(true);
    const actionLabel = isRegister
      ? 'ผู้ใช้กดปุ่ม "ลงทะเบียน Gov Center ด้วย LINE" (Direct Flow)'
      : 'ผู้ใช้กดปุ่ม "เข้าสู่ระบบ Gov Center ด้วย LINE" (Direct Flow)';
    const diag = logGovSsoDiagnostic(actionLabel);
    const { authorizeUrl, callbackWithState, lineRedirectUri } = buildGovCenterLineAuthorizeUrl();
    console.info('[GovSSO Trace] 🚀 กำลัง Redirect ไปยัง LINE OAuth ของ Gov Center:', {
      mode,
      authorizeUrl,
      lineRedirectUri,
      callbackWithState,
    });
    try {
      localStorage.setItem(
        'japjong_sso_last_attempt',
        JSON.stringify({
          timestamp: new Date().toISOString(),
          origin: window.location.origin,
          mode: isRegister ? 'gov_line_register_direct' : 'gov_line_direct',
          authorizeUrl,
          callbackWithState,
          diagnostic: diag,
        }),
      );
    } catch {
      // ป้องกันกรณีหน่วยความจำเต็ม
    }
    window.location.assign(authorizeUrl);
  };

  const handleGovCenterPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdpa) {
      onRequirePdpa?.();
      return;
    }
    if (!govEmail.trim() || !govPassword) {
      setGovError('กรุณากรอกอีเมลและรหัสผ่านของบัญชี Gov Center');
      return;
    }
    setGovError('');
    setGovSubmitting(true);
    try {
      const result = await loginGovCenterWithPassword(govEmail.trim(), govPassword);
      const token = result.token;
      const accountId = result.account?.id || result.user?.id;
      if (!token || !accountId) {
        throw new Error('ระบบไม่ได้ส่ง Token หรือรหัสบัญชีกลับมา');
      }
      setStoredAuth(token, accountId);
      await refreshMe();
      const role = (result.account?.role || result.user?.role || 'USER') as any;
      onSuccess?.();
      router.push(roleHomePath(role));
    } catch (err) {
      if (err instanceof GovConsentRequiredError) {
        window.location.href = err.consentUrl;
        return;
      }
      setGovError(
        (err as Error).message ||
          (isRegister
            ? 'ลงทะเบียนด้วยบัญชี Gov Center ไม่สำเร็จ'
            : 'เข้าสู่ระบบด้วยบัญชี Gov Center ไม่สำเร็จ'),
      );
      setGovSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        disabled={isBusy}
        onClick={handleGovCenterLineRedirect}
        className="h-[50px] w-full rounded-full lg:rounded-[14px] bg-[#06C755] hover:bg-[#05b34c] active:scale-[0.99] text-white font-semibold text-[15px] flex items-center justify-center gap-2.5 shadow-sm transition disabled:opacity-50 cursor-pointer"
      >
        <LineIcon className="w-5 h-5" />
        <span>เข้าสู่ระบบด้วย LINE</span>
      </button>

      <div className="flex items-center gap-3 text-[12px] text-ink-mute">
        <span className="flex-1 h-px bg-line" />
        <span>หรือใช้อีเมลและรหัสผ่าน Gov Center</span>
        <span className="flex-1 h-px bg-line" />
      </div>

      <form onSubmit={handleGovCenterPasswordSubmit} className="flex flex-col gap-3.5">
        <div>
          <label className="jw-lbl">อีเมลบัญชี</label>
          <input
            type="email"
            value={govEmail}
            onChange={(e) => setGovEmail(e.target.value)}
            placeholder="เช่น citizen@govcenter.co"
            className="jw-in"
            autoComplete="email"
          />
        </div>

        <div>
          <label className="jw-lbl">รหัสผ่าน</label>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              value={govPassword}
              onChange={(e) => setGovPassword(e.target.value)}
              placeholder="กรอกรหัสผ่าน"
              className="jw-in pr-11"
              autoComplete="current-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-full text-ink-mute hover:text-brand transition cursor-pointer"
              aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {govError && (
          <div className="rounded-2xl bg-[#FDE8E8] dark:bg-red-950/40 border border-[#f9b4b4] dark:border-red-900/50 px-3.5 py-2.5 text-[13px] text-[#7a1010] dark:text-red-300 flex items-center gap-2">
            <Icon name="x" className="w-4 h-4 text-status-crit shrink-0" />
            <span>{govError}</span>
          </div>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          {onCancel && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onCancel}
              className="h-[48px] px-4 rounded-full lg:rounded-[14px] border border-line text-[14px] font-medium text-ink hover:bg-gray-50 dark:hover:bg-hover transition cursor-pointer"
            >
              ยกเลิก
            </button>
          )}
          <button
            type="submit"
            disabled={isBusy}
            className="h-[50px] flex-1 rounded-full lg:rounded-[14px] bg-[#0b6b5c] hover:bg-[#095a4d] active:scale-[0.99] text-white font-semibold text-[15px] shadow-sm transition disabled:opacity-50 cursor-pointer"
          >
            {govSubmitting ? 'กำลังยืนยันตัวตน...' : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

interface GovCenterModalProps {
  open: boolean;
  onClose: () => void;
  mode?: 'login' | 'register';
}

/**
 * หน้าต่าง Modal สำหรับเข้าสู่ระบบหรือลงทะเบียนด้วย Gov Center (IAM-GOV SSO)
 */
export function GovCenterModal({ open, onClose, mode = 'login' }: GovCenterModalProps) {
  const [resetKey, setResetKey] = useState(0);

  useEffect(() => {
    if (open) {
      setResetKey((k) => k + 1);
    }
  }, [open]);

  if (!open) return null;

  const isRegister = mode === 'register';
  const titleText = isRegister ? 'ลงทะเบียนด้วย Gov Center' : 'เข้าสู่ระบบด้วย Gov Center';
  const subtitleText = isRegister
    ? 'เชื่อมต่อบัญชีราชการกลาง (IAM-GOV SSO) เพื่อสร้างบัญชีจับจองอัตโนมัติ'
    : 'ระบบยืนยันตัวตนกลางภาครัฐท้องถิ่น (IAM-GOV SSO)';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[440px] bg-white dark:bg-surface rounded-[24px] p-6 sm:p-7 shadow-xl border border-line flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#0b6b5c]/10 dark:bg-brand/20 text-[#0b6b5c] dark:text-brand flex items-center justify-center shrink-0">
              <GovIcon className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-[18px] font-bold text-ink">{titleText}</h2>
              <p className="text-[12.5px] text-ink-mute">{subtitleText}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-gray-100 dark:hover:bg-hover flex items-center justify-center text-ink-mute cursor-pointer"
            aria-label="ปิดหน้าต่าง"
          >
            <Icon name="x" className="w-4 h-4" />
          </button>
        </div>

        <GovCenterAuthPanel key={resetKey} mode={mode} onSuccess={onClose} onCancel={onClose} />
      </div>
    </div>
  );
}
