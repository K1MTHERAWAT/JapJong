'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/icons';
import { GovIcon } from '@/components/gov-center-modal';
import { buildGovCenterRegisterUrl } from '@/lib/sso-config';

/**
 * หน้าลงทะเบียนผู้ใช้งาน — ส่งต่อไปยังหน้าสมัครสมาชิกของ Gov Center โดยตรง
 */
export default function RegisterPage() {
  const isRegistrationOpen = process.env.NEXT_PUBLIC_REGISTRATION_OPEN !== 'false';
  const [targetUrl, setTargetUrl] = useState('');

  useEffect(() => {
    if (!isRegistrationOpen || typeof window === 'undefined') return;
    const { registerUrl } = buildGovCenterRegisterUrl();
    setTargetUrl(registerUrl);
    window.location.replace(registerUrl);
  }, [isRegistrationOpen]);

  if (!isRegistrationOpen) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 sm:p-8 bg-[#f6f5f0] dark:bg-bg">
        <div className="w-full max-w-[440px] jw-card overflow-hidden flex flex-col">
          <div className="jw-header text-white h-14 px-4 flex items-center gap-3 font-bold text-[16px]">
            <Link href="/login" className="p-1 -ml-1 rounded-full hover:bg-white/15">
              <Icon name="chevron-left" className="w-5 h-5" />
            </Link>
            <span>ลงทะเบียน</span>
          </div>
          <div className="p-6 flex flex-col gap-4">
            <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 px-3.5 py-3 text-[13px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <Icon name="shield-check" className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <b>ปิดรับการลงทะเบียนด้วยตนเองชั่วคราว</b>
                <p className="text-[12px] text-amber-800 dark:text-amber-300 mt-0.5">
                  กรุณาติดต่อเจ้าหน้าที่เพื่อสร้างบัญชีผ่านจุดบริการ (Walk-in)
                </p>
              </div>
            </div>
            <Link href="/login" className="jw-btn text-center">
              กลับหน้าเข้าสู่ระบบ
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f6f5f0] dark:bg-bg">
      <div className="w-full max-w-[420px] jw-card p-7 flex flex-col items-center text-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-[#0b6b5c]/10 dark:bg-brand/20 text-[#0b6b5c] dark:text-brand flex items-center justify-center">
          <GovIcon className="w-6 h-6" />
        </div>
        <div className="w-8 h-8 border-3 border-brand/25 border-t-brand rounded-full animate-spin" />
        <h1 className="text-[18px] font-bold text-ink">กำลังพาไปยังหน้าลงทะเบียน Gov Center</h1>
        <p className="text-[13px] text-ink-mute leading-relaxed">
          กรุณารอสักครู่ ระบบกำลังส่งต่อไปยังพอร์ทัลกลาง Gov Center...
        </p>
        {targetUrl && (
          <a
            href={targetUrl}
            className="text-[13px] font-semibold text-brand hover:underline"
          >
            คลิกที่นี่หากหน้าเว็บไม่เปลี่ยนอัตโนมัติ
          </a>
        )}
        <Link href="/login" className="text-[12.5px] text-ink-mute hover:underline mt-1">
          กลับหน้าเข้าสู่ระบบ
        </Link>
      </div>
    </div>
  );
}
