import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Settings, SettingsSchema } from './schemas/settings.schema';
import { SettingsAudit, SettingsAuditSchema } from './schemas/settings-audit.schema';
import { SettingsService } from './settings.service';
import { SettingsController } from './settings.controller';

@Module({
  imports: [MongooseModule.forFeature([
      { name: Settings.name, schema: SettingsSchema },
      { name: SettingsAudit.name, schema: SettingsAuditSchema },
    ])],
  controllers: [SettingsController],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
