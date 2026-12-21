import { Global, Module } from '@nestjs/common';
import { EmailService } from '../auth/email.service';
import { SystemMonitorController } from './system-monitor.controller';
import { SystemMonitorService } from './system-monitor.service';

@Global()
@Module({
  controllers: [SystemMonitorController],
  providers: [SystemMonitorService, EmailService],
  exports: [SystemMonitorService],
})
export class SystemMonitorModule {}
