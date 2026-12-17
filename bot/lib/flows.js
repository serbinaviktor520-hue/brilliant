import { cfg, freebieKeys } from './config.js';
import { tg, send, copyPost, inviteLink, isMember, esc, TgError } from './tg.js';
import { createInvoice } from './mono.js';
import {
  getUser, saveUser, hasCourse, hasStarter, schedule, dueUntil, unschedule,
  saveInvoice, getInvoice, claimPayment, releasePayment, stat, stats,
} from './store.js';
import { now, kyivDay, dayLabel, weekKey, weekStart } from './time.js';
import { t, btn, grn } from './texts.js';

// ---------- ціни ----------

const creditUntil = (u) => (u && u.starterAt ? kyivDay(Number(u.starterAt)) + cfg.creditDays : -1);
const creditActive = (u) => kyivDay() <= creditUntil(u);
export const coursePrice = (u) => (creditActive(u) ? cfg.price.course - cfg.price.credit : cfg.price.course);

const menu = (u) => {
  const rows = [];
  if (!hasStarter(u) && !hasCourse(u)) rows.push([[btn.starter, 'buy:starter']]);
  if (!hasCourse(u)) rows.push([[creditActive(u) ? btn.courseCredit : btn.course, 'buy:course']]);
  if (hasStarter(u) || hasCourse(u)) rows.push([[btn.newLink, 'link']]);
  return rows;
};
const courseBtn = (u) => [[[creditActive(u) ? btn.courseCredit : btn.course, 'buy:course']]];

// ---------- вхідні оновлення Telegram ----------

export async function handleUpdate(up) {
  if (up.message) return onMessage(up.message);
  if (up.callback_query) return onCallback(up.callback_query);
}

async function ensureUser(from, source) {
  let u = await getUser(from.id);
  if (!u) {
    u = { id: String(from.id), name: from.first_name || '', username: from.username || '', source: source || 'direct', createdAt: String(now()) };
    await saveUser(from.id, u);
    await stat('starts');
    await stat(`src:${u.source}`);
  }
  // Хто вже в каналі лекцій (купив у листопаді чи на Новий рік) — нічого не продаємо.
  if (!hasCourse(u) && cfg.courseChat && (await isMember(cfg.courseChat, from.id))) {
    u.owner = '1';
    await saveUser(from.id, { owner: '1' });
  }
  return u;
}

async function onMessage(m) {
  if (!m.from || m.chat.type !== 'private') return;
  const text = (m.text || '').trim();
  const isAdmin = cfg.adminId && String(m.from.id) === cfg.adminId;

  if (text.startsWith('/start')) {
    const payload = text.split(/\s+/)[1] || '';
    const u = await ensureUser(m.from, payload);
    const key = freebieKeys.find((k) => payload === k || payload.endsWith(`_${k}`));
    if (key) return giveFreebie(u, key);
    if (hasCourse(u)) return send(u.id, t.owner, [[[btn.newLink, 'link']]]);
    return send(u.id, t.welcome, menu(u));
  }
  if (isAdmin && text.startsWith('/stats')) return send(m.from.id, await statsText());

  const u = (await getUser(m.from.id)) || (await ensureUser(m.from, 'direct'));
  return send(u.id, t.fallback, menu(u));
}

async function giveFreebie(u, key) {
  const ref = cfg.freebies[key];
  if (!ref) return send(u.id, t.freebieMissing);
  await send(u.id, t.freebie[key]);
  await copyPost(u.id, ref);
  const first = !u.freebie;
  await saveUser(u.id, { freebie: key });
  if (first) {
    await stat(`lead:${key}`);
    if (!hasStarter(u) && !hasCourse(u)) {
      const d = kyivDay();
      await schedule(u.id, 'L', 1, d + 1);
      await schedule(u.id, 'L', 3, d + 3);
    }
  }
  return hasCourse(u) ? null : send(u.id, t.freebieAfter);
}

async function onCallback(q) {
  const id = q.from.id;
  await tg('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
  const u = (await getUser(id)) || (await ensureUser(q.from, 'direct'));
  const data = q.data || '';

  if (data === 'buy:starter') {
    if (hasStarter(u) || hasCourse(u)) return send(id, hasCourse(u) ? t.alreadyCourse : t.alreadyStarter, [[[btn.newLink, 'link']]]);
    return issueInvoice(u, 'starter', cfg.price.starter);
  }
  if (data === 'buy:course') {
    if (hasCourse(u)) return send(id, t.alreadyCourse, [[[btn.newLink, 'link']]]);
    return issueInvoice(u, 'course', coursePrice(u));
  }
  if (data === 'link') return sendLinks(u);
  if (data === 's1:ok') return send(id, t.s1ok, hasCourse(u) ? null : courseBtn(u));
  if (data === 's1:stuck') return send(id, t.s1stuck);
  return send(id, t.welcome, menu(u));
}

async function issueInvoice(u, product, amount) {
  try {
    const reference = `${u.id}-${product}-${now()}`;
    const inv = await createInvoice({ amount, reference, destination: `Vitya Brilliant: ${t.what[product]}` });
    await saveInvoice(inv.invoiceId, { userId: u.id, product, amount });
    return send(u.id, t.invoice(t.what[product], amount), [[['Оплатити', { url: inv.pageUrl }]]]);
  } catch (e) {
    console.error('invoice', e);
    return send(u.id, t.invoiceFail);
  }
}

async function sendLinks(u) {
  const rows = [];
  if (hasCourse(u) && cfg.courseChat) rows.push([['Канал лекцій', { url: await inviteLink(cfg.courseChat, u.id) }]]);
  if (hasStarter(u) && cfg.starterChat) rows.push([['Канал набору', { url: await inviteLink(cfg.starterChat, u.id) }]]);
  if (!rows.length) return send(u.id, t.noAccess, menu(u));
  return send(u.id, t.linkFresh, rows);
}

// ---------- оплата (webhook mono) ----------

// payload — тіло webhook mono (вже з перевіреним підписом).
export async function handlePayment(payload) {
  if (payload.status !== 'success') return 'ignored';
  const inv = await getInvoice(payload.invoiceId);
  if (!inv) { console.error('unknown invoice', payload.invoiceId); return 'unknown'; }
  if (!(await claimPayment(payload.invoiceId))) return 'duplicate';
  try {
    await grant(inv.userId, inv.product, Number(payload.finalAmount ?? payload.amount) / 100 || inv.amount);
  } catch (e) {
    await releasePayment(payload.invoiceId); // хай mono повторить webhook
    throw e;
  }
  return 'granted';
}

export async function grant(userId, product, amount) {
  const u = (await getUser(userId)) || { id: String(userId) };
  const today = kyivDay();
  let kind = '';

  if (product === 'starter') {
    await saveUser(userId, { starterAt: String(now()) });
    u.starterAt = String(now());
    await stat('starter');
    const link = await inviteLink(cfg.starterChat, userId);
    await send(userId, t.starterAccess(dayLabel(creditUntil(u))), [[['Відкрити канал', { url: link }]], [[btn.newLink, 'link']]]);
    for (const step of [1, 2, 4, 6, 7, 10]) await schedule(userId, 'S', step, today + step);
  } else {
    kind = hasStarter(u) ? (amount < cfg.price.course ? 'доплата' : 'після набору') : 'одразу';
    await saveUser(userId, { courseAt: String(now()) });
    await stat(hasStarter(u) ? 'course:upgrade' : 'course:direct');
    const link = await inviteLink(cfg.courseChat, userId);
    await send(userId, t.courseAccess, [[['Відкрити канал', { url: link }]], [[btn.newLink, 'link']]]);
  }
  await stat('revenue', Math.round(amount));
  if (cfg.adminId) await send(cfg.adminId, esc(t.adminSale(u, product, amount, kind))).catch(() => {});
}

// ---------- ланцюжок (cron раз на день) ----------

export async function runCron() {
  const today = kyivDay();
  const items = (await dueUntil(today)) || [];
  let sent = 0, skipped = 0;
  for (const member of items) {
    const [id, chain, stepS] = member.split('|');
    try {
      const u = await getUser(id);
      if (u && !u.blocked && (await sendStep(u, chain, Number(stepS)))) sent++;
      else skipped++;
    } catch (e) {
      if (e instanceof TgError && e.code === 403) { await saveUser(id, { blocked: '1' }); skipped++; }
      else { console.error('cron', member, e); continue; } // лишаємо в черзі, спробуємо завтра
    }
    await unschedule(member);
  }
  return { sent, skipped, total: items.length };
}

// true — повідомлення надіслано; false — пропущено (вже купив тощо).
async function sendStep(u, chain, step) {
  if (hasCourse(u)) return false;

  if (chain === 'L') {
    if (hasStarter(u)) return false;
    const text = step === 1 ? t.lead1(t.leadWhat[u.freebie] || 'файл') : t.lead3;
    await send(u.id, text, [[[btn.starter, 'buy:starter']]]);
    return true;
  }

  if (chain === 'S') {
    switch (step) {
      case 1: await send(u.id, t.s1, [[['Так', 's1:ok'], ['Застряг', 's1:stuck']]]); return true;
      case 2:
        if (cfg.clipLesson1) await copyPost(u.id, cfg.clipLesson1);
        await send(u.id, t.s2, courseBtn(u)); return true;
      case 4:
        if (cfg.proofPost) await copyPost(u.id, cfg.proofPost);
        else await send(u.id, t.s4);
        await send(u.id, 'Лекції зі знижкою для тебе:', courseBtn(u)); return true;
      case 6: if (!creditActive(u)) return false; await send(u.id, t.s6, courseBtn(u)); return true;
      case 7: if (!creditActive(u)) return false; await send(u.id, t.s7, courseBtn(u)); return true;
      case 10: await send(u.id, t.s10, courseBtn(u)); return true;
    }
  }
  return false;
}

// ---------- /stats для тебе ----------

async function statsText() {
  const lines = ['<b>Статистика по тижнях</b> (пн–нд, Київ)'];
  const start = weekStart(kyivDay());
  for (let i = 0; i < 4; i++) {
    const day = start - 7 * i;
    const s = await stats(weekKey(day));
    const leads = Object.entries(s).filter(([k]) => k.startsWith('lead:')).reduce((a, [, v]) => a + v, 0);
    const up = s['course:upgrade'] || 0, direct = s['course:direct'] || 0, starter = s.starter || 0;
    const conv = leads ? ` (${Math.round((starter / leads) * 100)}% лідів)` : '';
    lines.push(
      '',
      `<b>${dayLabel(day)}–${dayLabel(day + 6)}</b>`,
      `Нових у боті: ${s.starts || 0} · забрали безкоштовне: ${leads}`,
      `Набір: ${starter}${conv}`,
      `Лекції: ${up + direct} (після набору ${up}, одразу ${direct})`,
      `Виручка: ${grn(s.revenue || 0)}`,
    );
    const src = Object.entries(s).filter(([k]) => k.startsWith('src:')).map(([k, v]) => `${esc(k.slice(4))} ${v}`);
    if (src.length) lines.push(`Джерела: ${src.join(', ')}`);
  }
  return lines.join('\n');
}
