import { cfg } from './config.js';

export class TgError extends Error {
  constructor(method, j) { super(`${method}: ${j.error_code} ${j.description}`); this.code = j.error_code; }
}

export async function tg(method, params = {}) {
  const res = await fetch(`https://api.telegram.org/bot${cfg.botToken}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  });
  const j = await res.json();
  if (!j.ok) throw new TgError(method, j);
  return j.result;
}

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Клавіатура: [[['Текст', 'callback'], ['Текст', {url}]], …]
export const kb = (rows) => ({
  inline_keyboard: rows.map((row) => row.map(([text, v]) => (typeof v === 'string' ? { text, callback_data: v } : { text, ...v }))),
});

export const send = (chatId, text, buttons) =>
  tg('sendMessage', {
    chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
    ...(buttons ? { reply_markup: kb(buttons) } : {}),
  });

// Копія поста з каналу-складу: ref = "chatId:messageId".
export async function copyPost(chatId, ref) {
  const i = ref.lastIndexOf(':');
  if (i < 1) return false;
  await tg('copyMessage', { chat_id: chatId, from_chat_id: ref.slice(0, i), message_id: Number(ref.slice(i + 1)) });
  return true;
}

// Одноразове посилання в приватний канал: 1 людина, 24 години.
export async function inviteLink(chat, userId) {
  const l = await tg('createChatInviteLink', {
    chat_id: chat, member_limit: 1, name: `u${userId}`.slice(0, 32),
    expire_date: Math.floor(Date.now() / 1000) + 86400,
  });
  return l.invite_link;
}

export async function isMember(chat, userId) {
  try {
    const m = await tg('getChatMember', { chat_id: chat, user_id: userId });
    if (['creator', 'administrator', 'member'].includes(m.status)) return true;
    return m.status === 'restricted' && !!m.is_member;
  } catch { return false; }
}
