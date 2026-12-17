// Webhook Monobank: статус рахунку. Підпис X-Sign перевіряється за публічним ключем mono.
import { verifyWebhook } from '../lib/mono.js';
import { handlePayment } from '../lib/flows.js';

export async function POST(request) {
  const body = await request.text();
  if (!(await verifyWebhook(body, request.headers.get('x-sign')))) return new Response('bad sign', { status: 400 });
  try {
    const result = await handlePayment(JSON.parse(body));
    return Response.json({ ok: true, result });
  } catch (e) {
    console.error('mono webhook', e);
    return new Response('error', { status: 500 }); // mono повторить
  }
}
