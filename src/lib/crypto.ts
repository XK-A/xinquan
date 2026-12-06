import crypto from "crypto";

function deriveAesKey(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

function getIdentityVaultKey(): Buffer {
  const secret =
    process.env.IDENTITY_VAULT_KEY ||
    "dev-campus-agora-identity-vault-key-2026-change-in-prod";
  return deriveAesKey(secret);
}

function getWechatVaultKey(): Buffer {
  const secret =
    process.env.WECHAT_VAULT_KEY ||
    "dev-campus-agora-wechat-vault-key-2026-change-in-prod";
  return deriveAesKey(secret);
}

function getIdentitySalt(): string {
  return (
    process.env.IDENTITY_HASH_SALT ||
    "dev-campus-agora-identity-hash-salt-2026-change-in-prod"
  );
}

/**
 * AES-256-GCM 认证加密
 */
function encryptWithKey(plaintext: string, key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

function decryptWithKey(payload: string, key: Buffer): string {
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted payload format");
  }
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function encryptRealIdentity(realIdentity: string): string {
  return encryptWithKey(realIdentity, getIdentityVaultKey());
}

export function decryptRealIdentity(ciphertext: string): string {
  return decryptWithKey(ciphertext, getIdentityVaultKey());
}

export function hashRealIdentity(normalizedIdentity: string): string {
  return crypto
    .createHmac("sha256", getIdentitySalt())
    .update(normalizedIdentity.trim().toLowerCase(), "utf8")
    .digest("hex");
}

export function encryptWechatId(wechatId: string): string {
  return encryptWithKey(wechatId.trim(), getWechatVaultKey());
}

export function decryptWechatId(ciphertext: string): string {
  return decryptWithKey(ciphertext, getWechatVaultKey());
}

export function hashVisitorIp(ip: string, dateKey: string): string {
  return crypto
    .createHash("sha256")
    .update(`${ip}:${dateKey}:${getIdentitySalt()}`, "utf8")
    .digest("hex")
    .slice(0, 24);
}
