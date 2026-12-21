'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/icons';
import { GovCenterAuthPanel, GovIcon } from '@/components/gov-center-modal';

/**
 * หน้าลงทะเบียนผู้ใช้งานด้วย Gov Center (IAM-GOV SSO)
 */
export default function RegisterPage() {
  const [pdpa, setPdpa] = useState(true);
  const [error, setError] = useState('');

  // ตรวจสอบตัวแปรสภาพแวดล้อมว่าเปิดให้ประชาชนลงทะเบียนด้วยตนเองหรือไม่
  const isRegistrationOpen = process.env.NEXT_PUBLIC_REGISTRATION_OPEN !== 'false';

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-8 bg-[#f6f5f0] dark:bg-bg">
      <div className="w-full max-w-[440px] jw-card overflow-hidden flex flex-col">
        {/* แถบส่วนหัวด้านบนพร้อมปุ่มย้อนกลับไปหน้า Login */}
        <div className="jw-header text-white h-14 px-4 flex items-center gap-3 font-bold text-[16px]">
          <Link href="/login" className="p-1 -ml-1 rounded-full hover:bg-white/15">
            <Icon name="chevron-left" className="w-5 h-5" />
          </Link>
          <span>ลงทะเบียน</span>
        </div>

        <div className="p-5 sm:p-6 flex flex-col gap-4">
          {/* โลโก้และหัวเรื่อง */}
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#0b6b5c]/10 dark:bg-brand/20 text-[#0b6b5c] dark:text-brand flex items-center justify-center shrink-0">
              <GovIcon className="w-6 h-6" />
            </div>
            <div>
              <b className="text-[16px] text-ink">สร้างบัญชีด้วย Gov Center</b>
              <div className="text-[13px] text-ink-mute">
                เชื่อมต่อบัญชีราชการกลาง (IAM-GOV SSO)
              </div>
            </div>
          </div>

          {/* กล่องแจ้งเตือนกรณีระบบปิดรับสมัครด้วยตนเอง */}
          {!isRegistrationOpen && (
            <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 px-3.5 py-3 text-[13px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <Icon name="shield-check" className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <b>ปิดรับการลงทะเบียนด้วยตนเองชั่วคราว</b>
                <p className="text-[12px] text-amber-800 dark:text-amber-300 mt-0.5">
                  กรุณาติดต่อเจ้าหน้าที่เพื่อสร้างบัญชีผ่านจุดบริการ (Walk-in)
                </p>
              </div>
            </div>
          )}

          {/* ฟอร์มลงทะเบียนด้วย Gov Center (LINE Direct + Email/Password) */}
          <GovCenterAuthPanel
            mode="register"
            pdpa={pdpa}
            disabled={!isRegistrationOpen}
            onRequirePdpa={() => setError('กรุณายินยอมนโยบาย PDPA ก่อนลงทะเบียน')}
          />

          {/* กล่องเลือกความยินยอมนโยบาย PDPA */}
          <div
            onClick={() => {
              setPdpa((v) => {
                const next = !v;
                if (next) setError('');
                return next;
              });
            }}
            className="border border-line rounded-2xl p-3 flex items-start gap-2.5 cursor-pointer select-none bg-white dark:bg-surface-muted"
          >
            <div
              className={`w-[22px] h-[22px] rounded-[6px] border-[1.5px] flex items-center justify-center shrink-0 mt-0.5 ${
                pdpa ? 'bg-brand border-brand text-white' : 'bg-white dark:bg-surface border-[#7A7A7A] dark:border-line'
              }`}
            >
              {pdpa && <Icon name="check" className="w-3.5 h-3.5" strokeWidth={3} />}
            </div>
            <div className="text-[13px] text-ink-mute leading-relaxed">
              ยินยอมให้เก็บ ใช้ และเปิดเผยข้อมูลส่วนบุคคลตามนโยบาย PDPA{' '}
              <u className="text-ink font-medium">อ่านประกาศความเป็นส่วนตัว</u>
            </div>
          </div>

          {/* ข้อความแจ้งเตือนเมื่อเกิดข้อผิดพลาด */}
          {error && (
            <div className="rounded-2xl bg-[#FDE8E8] dark:bg-red-950/40 border border-[#f9b4b4] dark:border-red-900/50 px-3 py-2 text-[13px] text-[#7a1010] dark:text-red-300 flex items-center gap-2">
              <Icon name="x" className="w-4 h-4 text-status-crit shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* ส่วนท้ายกลับหน้าเข้าสู่ระบบ */}
        <div className="p-4 bg-white dark:bg-surface border-t border-line text-center text-[13.5px] text-ink-mute">
          มีบัญชี Gov Center อยู่แล้ว?{' '}
          <Link href="/login" className="font-bold text-brand hover:underline">
            เข้าสู่ระบบ
          </Link>
        </div>
      </div>
    </div>
  );
}
