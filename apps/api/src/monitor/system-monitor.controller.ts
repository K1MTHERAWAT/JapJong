import { Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/auth.guard';
import { SystemMonitorService } from './system-monitor.service';

@ApiTags('Admin')
@ApiBearerAuth('bearer')
@Controller('admin/system-errors')
export class SystemMonitorController {
  constructor(private readonly monitor: SystemMonitorService) {}

  @Roles('ADMIN')
  @Get()
  @ApiOperation({ summary: 'ดูประวัติ Error ล่าสุดและสถานะระบบแจ้งเตือนเมื่อระบบขัดข้อง' })
  getSystemErrors(@Query('limit') limit?: string) {
    const parsedLimit = limit ? Number(limit) : 50;
    return {
      status: this.monitor.getStatus(),
      errors: this.monitor.getRecentErrors(Number.isFinite(parsedLimit) ? parsedLimit : 50),
    };
  }

  @Roles('ADMIN')
  @Post('test-alert')
  @ApiOperation({ summary: 'ทดสอบส่งการแจ้งเตือนระบบขัดข้องไปยัง Webhook / Email / Admin' })
  async sendTestAlert() {
    const entry = await this.monitor.sendTestAlert();
    return {
      ok: true,
      entry,
      status: this.monitor.getStatus(),
    };
  }
}
