import 'server-only';
import { createHash } from 'node:crypto';
/** A stable request key (UUID-shaped) derived from a parent key, so retries never duplicate. */
export function derivedKey(...parts: string[]): string {
  const h = createHash('sha256').update(parts.join(':')).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
