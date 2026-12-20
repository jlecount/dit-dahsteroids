// Responsibility: the one-way hash under which session, reset and confirmation tokens are stored. Only the hash is kept.
import { createHash } from 'node:crypto';

/** The SHA-256 digest of the text, as lowercase hex. */
export const sha256Hex = (text) => createHash('sha256').update(text).digest('hex');
