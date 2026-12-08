import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

/** Key material comes from AI_CONFIG_SECRET if set, else JWT_SECRET. */
function secretKey(): Buffer {
  const secret = process.env.AI_CONFIG_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET (or AI_CONFIG_SECRET) must be set to store the API key securely');
  return createHash('sha256').update(secret).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secretKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}

export function decryptSecret(payload: string): string {
  const [iv, tag, enc] = payload.split('.').map(p => Buffer.from(p, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', secretKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

/**
 * The website chat assistant runs as a separate Python service that reads the same database. To let it read the key
 * WITHOUT handing it the JWT secret (it is a public-facing service), this key is derived from the database URI both
 * services already share. Payload format matches encryptSecret: base64(iv).base64(tag).base64(ciphertext).
 */
export function encryptForChatbot(plain: string): string {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI must be set to store the chatbot key securely');
  const key = createHash('sha256').update(`rkm-chatbot-key:${uri}`).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
