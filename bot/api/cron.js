// Щоденний запуск ланцюжка (Vercel Cron, розклад у vercel.json).
import { cfg } from '../lib/config.js';
import { runCron } from '../lib/flows.js';

export async function GET(request) {
  if (!cfg.cronSecret || request.headers.get('authorization') !== `Bearer ${cfg.cronSecret}`) return new Response('forbidden', { status: 403 });
  const result = await runCron();
  console.log('cron', result);
  return Response.json(result);
}
