import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type AiConfigDocument = AiConfig & Document;

/** Singleton holding the Anthropic API key an admin saved from the panel (encrypted at rest). */
@Schema({ timestamps: true, collection: 'ai_config' })
export class AiConfig {
  @Prop({ required: true, unique: true, default: 'global' })
  singleton_key: string;

  /** AES-256-GCM payload: base64(iv).base64(tag).base64(ciphertext) */
  @Prop({ default: '' })
  api_key_enc: string;

  /** Last 4 characters of the key, for display only */
  @Prop({ default: '' })
  api_key_last4: string;

  @Prop({ default: '' })
  updated_by_name: string;

  // ── Gemini key for the website chat assistant (read by the separate `ai` service, never returned by any API) ──
  /** AES-256-GCM payload, same format as api_key_enc but keyed from the database URI (see encryptForChatbot) */
  @Prop({ default: '' })
  gemini_key_enc: string;

  @Prop({ default: '' })
  gemini_key_last4: string;

  @Prop({ default: '' })
  gemini_updated_by_name: string;

  @Prop({ type: Date, default: null })
  gemini_updated_at: Date | null;
}

export const AiConfigSchema = SchemaFactory.createForClass(AiConfig);
