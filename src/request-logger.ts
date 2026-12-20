import type { NextFunction, Request, Response } from 'express';
import type { Connection } from 'mongoose';

/**
 * Keeps a record of who called the API: one row per request in the `request_logs` collection.
 *  - every write (POST/PUT/PATCH/DELETE) by anyone, including failed logins/401s
 *  - every request made by a logged-in user (staff or customer)
 *  - anonymous GETs (public storefront traffic) are skipped — nginx already records those
 * Only the NAMES of body fields are stored, never their values (passwords, tokens, API keys stay out),
 * except the metal/purity rates on PUT /settings, which are plain numbers and are exactly what needs auditing.
 * Rows are buffered and written in batches, and expire after 180 days.
 */
const COLLECTION = 'request_logs';
const RETENTION_DAYS = 180;
const FLUSH_MS = 5000;
const MAX_BUFFER = 2000;

export function requestLogger(connection: Connection) {
  const col = connection.collection(COLLECTION);
  let buffer: Record<string, unknown>[] = [];

  col.createIndex({ ts: 1 }, { expireAfterSeconds: RETENTION_DAYS * 86400 }).catch(() => undefined);
  col.createIndex({ 'user.id': 1, ts: -1 }).catch(() => undefined);
  col.createIndex({ path: 1, ts: -1 }).catch(() => undefined);

  const flush = async () => {
    if (!buffer.length) return;
    const batch = buffer;
    buffer = [];
    try {
      await col.insertMany(batch, { ordered: false });
    } catch (err: any) {
      console.error('[request-logger] write failed:', err?.message);
    }
  };
  setInterval(flush, FLUSH_MS).unref();
  process.once('beforeExit', () => void flush());

  return (req: Request, res: Response, next: NextFunction) => {
    const started = Date.now();
    res.on('finish', () => {
      try {
        const [path, qs = ''] = req.originalUrl.split('?');
        if (req.method === 'OPTIONS' || path.startsWith('/static')) return;
        const user: any = (req as any).user;
        const isWrite = !['GET', 'HEAD'].includes(req.method);
        if (!isWrite && !user) return;

        const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
        const body: any = req.body && typeof req.body === 'object' ? req.body : null;
        const row: Record<string, unknown> = {
          ts: new Date(),
          method: req.method,
          path,
          query_keys: qs ? [...new URLSearchParams(qs).keys()] : [],
          status: res.statusCode,
          ms: Date.now() - started,
          ip: fwd || req.ip || req.socket?.remoteAddress || '',
          ua: String(req.headers['user-agent'] ?? '').slice(0, 200),
          user: user
            ? {
                id: String(user._id ?? user.sub ?? user.id ?? ''),
                name: user.name ?? user.fullName ?? '',
                email: user.email ?? '',
                role: user.role ?? '',
              }
            : null,
        };
        if (isWrite && body) {
          row.body_keys = Object.keys(body).slice(0, 60);
          if (req.method === 'PUT' && path.replace(/\/+$/, '') === '/settings' && res.statusCode < 400) {
            row.rates = { metal_rates: body.metal_rates ?? null, purity_rates: body.purity_rates ?? null };
          }
        }
        if (buffer.length < MAX_BUFFER) buffer.push(row);
      } catch {
        /* logging must never affect a request */
      }
    });
    next();
  };
}
