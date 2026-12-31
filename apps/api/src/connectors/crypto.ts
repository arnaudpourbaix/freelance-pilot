import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** Clé de 32 octets en base64 (CONNECTORS_KEY) ; null si elle manque ou n'a pas la bonne taille. */
export function parseKey(raw: string | undefined): Buffer | null {
  const key = Buffer.from(raw?.trim() ?? '', 'base64');
  return key.length === 32 ? key : null;
}

/**
 * Chiffre un secret (AES-256-GCM). context lie le résultat à son propriétaire : copié sur la
 * ligne d'un autre utilisateur, il ne se déchiffre pas.
 */
export function encrypt(key: Buffer, text: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}

/** Erreur si la clé ou le contexte ne sont pas ceux du chiffrement. */
export function decrypt(key: Buffer, secret: string, context: string): string {
  const [iv, tag, data] = secret.split('.').map((p) => Buffer.from(p, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
    .setAAD(Buffer.from(context))
    .setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
