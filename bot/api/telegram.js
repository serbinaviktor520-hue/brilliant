// Webhook Telegram: сюди приходять усі повідомлення і натискання кнопок.
import { cfg } from '../lib/config.js';
import { handleUpdate } from '../lib/flows.js';

export async function POST(request) {
  if (request.headers.get('x-telegram-bot-api-secret-token') !== cfg.tgSecret) return new Response('forbidden', { status: 403 });
  try {
    await handleUpdate(await request.json());
  } catch (e) {
    // Відповідаємо 200, щоб Telegram не засипав повторами; помилка лишається в логах Vercel.
    console.error('telegram update', e);
  }
  return new Response('ok');
}
