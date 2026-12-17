// Одноразове налаштування: відкрити в браузері https://<проєкт>.vercel.app/api/setup?key=<TG_WEBHOOK_SECRET>
// Підключає webhook Telegram і перевіряє, чи бот — адмін в обох каналах.
import { cfg } from '../lib/config.js';
import { tg } from '../lib/tg.js';

export async function GET(request) {
  const key = new URL(request.url).searchParams.get('key');
  if (!cfg.tgSecret || key !== cfg.tgSecret) return new Response('forbidden', { status: 403 });

  const report = {};
  const missing = ['BOT_TOKEN', 'BOT_USERNAME', 'TG_WEBHOOK_SECRET', 'MONO_TOKEN', 'BASE_URL', 'STARTER_CHAT_ID', 'COURSE_CHAT_ID', 'CRON_SECRET']
    .filter((k) => !process.env[k]);
  if (!(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)) missing.push('KV_REST_API_URL (Upstash)');
  report.missing_env = missing;

  try {
    const me = await tg('getMe');
    report.bot = `@${me.username}`;
    await tg('setWebhook', {
      url: `${cfg.baseUrl}/api/telegram`, secret_token: cfg.tgSecret,
      allowed_updates: ['message', 'callback_query'], drop_pending_updates: true,
    });
    report.webhook = `${cfg.baseUrl}/api/telegram`;
    await tg('setMyCommands', { commands: [{ command: 'start', description: 'Набір і лекції' }] });
    for (const [name, chat] of [['starter_channel', cfg.starterChat], ['course_channel', cfg.courseChat]]) {
      if (!chat) { report[name] = 'не задано'; continue; }
      try {
        const m = await tg('getChatMember', { chat_id: chat, user_id: me.id });
        report[name] = m.status === 'administrator' && m.can_invite_users ? 'ok' : `бот має бути адміном з правом запрошувати (зараз: ${m.status})`;
      } catch (e) { report[name] = `немає доступу: ${e.message}`; }
    }
  } catch (e) {
    report.error = e.message;
  }
  return Response.json(report);
}
