// Cifrado AES-256-GCM con una clave propia de cada técnico (Mi taller y peticiones de cita).
import crypto from 'node:crypto';

const clave = uid => crypto.createHmac('sha256', process.env.SESSION_SECRET).update('taller:' + uid).digest();
export function cifrar(uid, buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', clave(uid), iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}
export function descifrar(uid, buf) {
  const d = crypto.createDecipheriv('aes-256-gcm', clave(uid), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
}
