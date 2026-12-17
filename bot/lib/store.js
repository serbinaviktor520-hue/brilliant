// Дані в Redis:
//   u:{id}            — хеш користувача: id, name, username, source, createdAt, freebie, starterAt, courseAt, owner, blocked
//   due               — sorted set запланованих повідомлень: score = київський день, member = "{id}|{chain}|{step}"
//   inv:{invoiceId}   — JSON рахунку (userId, product, amount), 30 днів
//   paid:{invoiceId}  — позначка, що оплату вже оброблено (mono може надіслати webhook кілька разів)
//   st:{week}:{name}  — лічильники для /stats
import { r, toObj } from './redis.js';
import { kyivDay, weekKey } from './time.js';

export async function getUser(id) {
  const u = toObj(await r('HGETALL', `u:${id}`));
  return u.id ? u : null;
}

export async function saveUser(id, fields) {
  const flat = Object.entries(fields).filter(([, v]) => v != null).flat();
  if (flat.length) await r('HSET', `u:${id}`, ...flat);
}

export const hasCourse = (u) => !!(u && (u.courseAt || u.owner));
export const hasStarter = (u) => !!(u && u.starterAt);

export const schedule = (id, chain, step, day) => r('ZADD', 'due', day, `${id}|${chain}|${step}`);
export const dueUntil = (day) => r('ZRANGEBYSCORE', 'due', '-inf', day, 'LIMIT', 0, 500);
export const unschedule = (member) => r('ZREM', 'due', member);

export async function saveInvoice(invoiceId, data) {
  await r('SET', `inv:${invoiceId}`, JSON.stringify(data), 'EX', 30 * 86400);
}
export async function getInvoice(invoiceId) {
  const v = await r('GET', `inv:${invoiceId}`);
  return v ? JSON.parse(v) : null;
}
// true — якщо цю оплату ще не обробляли (і тепер вона позначена).
export const claimPayment = async (invoiceId) => (await r('SET', `paid:${invoiceId}`, '1', 'NX', 'EX', 90 * 86400)) === 'OK';
export const releasePayment = (invoiceId) => r('DEL', `paid:${invoiceId}`);

export const stat = (name, by = 1, day = kyivDay()) => r('INCRBY', `st:${weekKey(day)}:${name}`, by);
export async function stats(week) {
  const keys = await r('KEYS', `st:${week}:*`);
  const out = {};
  for (const k of keys || []) out[k.slice(`st:${week}:`.length)] = Number(await r('GET', k));
  return out;
}
