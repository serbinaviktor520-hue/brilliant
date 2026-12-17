// Повний прогін бота без мережі: підробні Telegram, mono і Redis.
// Запуск: cd bot && node test/simulate.mjs
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';

Object.assign(process.env, {
  BOT_TOKEN: 'T', BOT_USERNAME: 'test_bot', TG_WEBHOOK_SECRET: 'sec', MONO_TOKEN: 'M',
  BASE_URL: 'https://bot.test', ADMIN_ID: '1', STARTER_CHAT_ID: '-100111', COURSE_CHAT_ID: '-100222',
  CRON_SECRET: 'cron', KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 'R',
  FREEBIE_TYSHA: '-100999:5', FREEBIE_CLAUDE: '-100999:6', CLIP_LESSON1: '-100999:7',
});

// ---- підробний Redis ----
const kv = new Map(), hashes = new Map(), zset = new Map();
const redis = (c) => {
  const [cmd, ...a] = c;
  switch (cmd) {
    case 'GET': return kv.get(a[0]) ?? null;
    case 'SET': if (a.includes('NX') && kv.has(a[0])) return null; kv.set(a[0], a[1]); return 'OK';
    case 'DEL': return kv.delete(a[0]) ? 1 : 0;
    case 'INCRBY': { const v = Number(kv.get(a[0]) || 0) + Number(a[1]); kv.set(a[0], String(v)); return v; }
    case 'KEYS': { const p = a[0].replace('*', ''); return [...kv.keys()].filter((k) => k.startsWith(p)); }
    case 'HSET': { const h = hashes.get(a[0]) || {}; for (let i = 1; i < a.length; i += 2) h[a[i]] = a[i + 1]; hashes.set(a[0], h); return 1; }
    case 'HGETALL': return Object.entries(hashes.get(a[0]) || {}).flat();
    case 'ZADD': zset.set(a[2], Number(a[1])); return 1;
    case 'ZRANGEBYSCORE': return [...zset].filter(([, s]) => s <= Number(a[2])).sort((x, y) => x[1] - y[1]).map(([m]) => m);
    case 'ZREM': return zset.delete(a[1]) ? 1 : 0;
  }
  throw new Error('redis cmd ' + cmd);
};

// ---- підробні Telegram і mono ----
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pubB64 = Buffer.from(publicKey.export({ type: 'spki', format: 'pem' })).toString('base64');
const sent = [], invoices = [];
const members = new Set(['-100222:777']); // 777 уже купував лекції раніше
let invN = 0;

globalThis.fetch = async (url, opts = {}) => {
  const body = opts.body ? JSON.parse(opts.body) : null;
  const json = (j, status = 200) => ({ ok: status < 300, status, json: async () => j });
  if (url.startsWith('https://redis.test')) return json({ result: redis(body) });
  if (url.startsWith('https://api.monobank.ua')) {
    if (url.endsWith('/pubkey')) return json({ key: pubB64 });
    const id = `inv${++invN}`;
    invoices.push({ id, ...body });
    return json({ invoiceId: id, pageUrl: `https://pay.mbnk.biz/${id}` });
  }
  const method = url.split('/').pop();
  if (method === 'getChatMember') return json({ ok: true, result: { status: members.has(`${body.chat_id}:${body.user_id}`) ? 'member' : 'left' } });
  if (method === 'createChatInviteLink') return json({ ok: true, result: { invite_link: `https://t.me/+${body.chat_id}_${body.name}` } });
  sent.push({ method, ...body });
  return json({ ok: true, result: {} });
};

const { POST: tgHook } = await import('../api/telegram.js');
const { POST: monoHook } = await import('../api/mono.js');
const { GET: cron } = await import('../api/cron.js');

const DAY = 864e5;
const T0 = Date.parse('2027-01-20T10:00:00Z');
globalThis.__NOW = T0;
const at = (days) => { globalThis.__NOW = T0 + days * DAY; };

const tgReq = (update, secret = 'sec') => tgHook(new Request('https://bot.test/api/telegram', {
  method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify(update),
}));
const from = (id) => ({ id, first_name: `U${id}`, username: `u${id}` });
const start = (id, payload = '') => tgReq({ message: { from: from(id), chat: { id, type: 'private' }, text: `/start ${payload}`.trim() } });
const tap = (id, data) => tgReq({ callback_query: { id: 'q', from: from(id), data } });
const pay = (inv, status = 'success', badSign = false) => {
  const body = JSON.stringify({ invoiceId: inv.id, status, amount: inv.amount, finalAmount: inv.amount, reference: inv.merchantPaymInfo.reference });
  const s = createSign('SHA256'); s.update(badSign ? body + 'x' : body);
  return monoHook(new Request('https://bot.test/api/mono', { method: 'POST', headers: { 'x-sign': s.sign(privateKey).toString('base64') }, body }));
};
const runCron = async () => (await cron(new Request('https://bot.test/api/cron', { headers: { authorization: 'Bearer cron' } }))).json();
const to = (id) => sent.filter((m) => String(m.chat_id) === String(id));
const last = (id) => to(id).at(-1);
const texts = (id) => to(id).map((m) => m.text || `[copy ${m.from_chat_id}:${m.message_id}]`);

// 1. Чужий секрет — відмова
assert.equal((await tgReq({}, 'wrong')).status, 403);

// 2. Кодове слово TYSHA: фрагмент + обіцянка, без продажу
await start(10, 'ig_tysha');
assert.deepEqual(texts(10), ['Тримай фрагмент розбору TYSHA.', '[copy -100999:5]', 'Завтра напишу, як із цього за вечір зробити свій перший сайт.']);

// 3. День 1: пропозиція набору. Купує.
at(1); let c = await runCron();
assert.equal(c.sent, 1);
assert.match(last(10).text, /Вчора ти забрав фрагмент розбору TYSHA/);
await tap(10, 'buy:starter');
assert.equal(invoices.at(-1).amount, 85000);
assert.match(last(10).text, /850 грн/);
assert.equal(last(10).reply_markup.inline_keyboard[0][0].url, 'https://pay.mbnk.biz/inv1');

// 4. Підпис невірний — 400; невдала оплата — нічого; успіх — доступ; повтор webhook — без дублю
assert.equal((await pay(invoices[0], 'success', true)).status, 400);
await pay(invoices[0], 'failure');
assert.doesNotMatch(last(10).text, /Тримай набір/);
await pay(invoices[0]);
assert.match(last(10).text, /Тримай набір/);
assert.match(last(10).text, /До 28\.01 включно/); // покупка 21.01 + 7 днів
assert.match(last(10).reply_markup.inline_keyboard[0][0].url, /-100111/);
const before = sent.length;
assert.equal((await (await pay(invoices[0])).json()).result, 'duplicate');
assert.equal(sent.length, before);
assert.match(last(1).text, /Продаж: набір · 850 грн/); // повідомлення тобі

// 5. День 3 ланцюжка лідів пропускається (вже купив); ланцюжок набору йде
at(2); c = await runCron();
assert.equal(last(10).text, 'Дійшов до своєї сторінки на Vercel?');
await tap(10, 's1:stuck'); assert.match(last(10).text, /Найчастіше застрягають/);
at(3); await runCron();
assert.deepEqual(texts(10).slice(-2), ['[copy -100999:7]', texts(10).at(-1)]);
assert.match(last(10).reply_markup.inline_keyboard[0][0].text, /Лекції за \$80/);
at(4); c = await runCron(); assert.equal(c.sent, 0); // L3 пропущено: набір уже є
assert.equal(zsetSize(), 4); // S4, S6, S7, S10

// 6. Доплата зі знижкою на день 5
at(5); await runCron();
await tap(10, 'buy:course');
assert.equal(invoices.at(-1).amount, 335000);
await pay(invoices.at(-1));
assert.match(last(10).text, /Тримай лекції/);
assert.match(last(10).reply_markup.inline_keyboard[0][0].url, /-100222/);
at(12); c = await runCron(); assert.equal(c.sent, 0); // далі тиша
assert.equal(zsetSize(), 0);

// 7. Людина з набором, яка не доплатила: дедлайн, потім ціна повна
await start(20); at(12); await tap(20, 'buy:starter'); await pay(invoices.at(-1)); // набір 01.02
for (let d = 13; d <= 22; d++) { at(d); await runCron(); }
const t20 = texts(20);
assert.ok(t20.some((x) => /Завтра останній день/.test(x)));
assert.ok(t20.some((x) => /До півночі/.test(x)));
assert.ok(t20.some((x) => /лишаються за \$100/.test(x)));
at(19); await tap(20, 'buy:course'); assert.equal(invoices.at(-1).amount, 335000); // 8.02 — ще знижка
at(20); await tap(20, 'buy:course'); assert.equal(invoices.at(-1).amount, 420000); // 9.02 — вже ні

// 8. Старий покупець (у каналі лекцій) — нічого не продаємо
await start(777, 'ig_tysha');
assert.deepEqual(texts(777), ['Тримай фрагмент розбору TYSHA.', '[copy -100999:5]']); // файл є, продажу нема
assert.ok(![...zset.keys()].some((m) => m.startsWith('777|')));
await start(777); assert.match(last(777).text, /Лекції в тебе вже є/);
await tap(777, 'buy:course'); assert.match(last(777).text, /Лекції в тебе вже є/);
await tap(777, 'link'); assert.match(last(777).reply_markup.inline_keyboard[0][0].url, /-100222/);

// 9. Прямо по лекції, без набору
await start(30, 'stories'); await tap(30, 'buy:course');
assert.equal(invoices.at(-1).amount, 420000);
await pay(invoices.at(-1));
assert.match(last(1).text, /лекції \(одразу\) · 4 200 грн/);

// 10. Будь-який текст — меню; /stats тобі
await tgReq({ message: { from: from(40), chat: { id: 40, type: 'private' }, text: 'привіт' } });
assert.match(last(40).text, /читаю лише кнопки/);
await tgReq({ message: { from: from(1), chat: { id: 1, type: 'private' }, text: '/stats' } });
console.log('\n' + last(1).text.replace(/<\/?b>/g, '') + '\n');

// 11. Cron без секрету — відмова
assert.equal((await cron(new Request('https://bot.test/api/cron'))).status, 403);

function zsetSize() { return zset.size; }
console.log('OK: усі перевірки пройдено');
