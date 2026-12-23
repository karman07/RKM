import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

/** One row per settings save: who changed what (old → new), when, from which IP. */
@Schema({ timestamps: false, collection: 'settings_audit' })
export class SettingsAudit {
  @Prop({ default: () => new Date(), index: true })
  at: Date;

  @Prop({ type: Object })
  user: { id: string; name: string; email: string; role: string };

  @Prop() ip: string;
  @Prop() user_agent: string;

  /** Top-level setting names touched in this save. */
  @Prop({ type: [String] }) fields: string[];

  /** Only fields whose value really changed: { field, old, new }. */
  /** Gold/silver/etc. rate changes, flattened: one entry per metal/purity that moved. */
  @Prop({ type: [Object] }) rate_changes: Array<{ metal: string; purity: string; old: number | null; new: number | null; diff: number; pct: number | null }>;

  @Prop({ type: [Object] }) changes: Array<{ field: string; old: unknown; new: unknown }>;
}
export type SettingsAuditDocument = SettingsAudit & Document;
export const SettingsAuditSchema = SchemaFactory.createForClass(SettingsAudit);
SettingsAuditSchema.index({ at: -1 });
