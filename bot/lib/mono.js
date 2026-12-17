// Monobank-еквайринг (plata by mono): рахунок і перевірка підпису webhook.
// Документація: https://api.monobank.ua/docs/acquiring.html
import { createVerify } from 'node:crypto';
import { cfg } from './config.js';
import { r } from './redis.js';

const API = 'https://api.monobank.ua';

async function mono(path, body) {
  const res = await fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Token': cfg.monoToken, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`mono ${path}: ${res.status} ${j.errText || j.errCode || ''}`);
  return j;
}

// amount — у гривнях; mono приймає копійки.
export function createInvoice({ amount, reference, destination }) {
  return mono('/api/merchant/invoice/create', {
    amount: Math.round(amount * 100),
    ccy: 980,
    merchantPaymInfo: { reference, destination },
    redirectUrl: cfg.botUsername ? `https://t.me/${cfg.botUsername}` : undefined,
    webHookUrl: `${cfg.baseUrl}/api/mono`,
    validity: 86400,
  });
}

async function pubKey(fresh = false) {
  if (!fresh) {
    const cached = await r('GET', 'mono:pubkey');
    if (cached) return cached;
  }
  const { key } = await mono('/api/merchant/pubkey');
  await r('SET', 'mono:pubkey', key);
  return key;
}

const check = (body, sign, key) => {
  const v = createVerify('SHA256');
  v.update(body);
  v.end();
  return v.verify(Buffer.from(key, 'base64').toString('utf8'), Buffer.from(sign, 'base64'));
};

// X-Sign — ECDSA-підпис сирого тіла запиту. Якщо mono змінив ключ, беремо новий і пробуємо ще раз.
export async function verifyWebhook(body, sign) {
  if (!sign) return false;
  try {
    if (check(body, sign, await pubKey())) return true;
    return check(body, sign, await pubKey(true));
  } catch {
    return false;
  }
}
