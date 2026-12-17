// Upstash Redis через REST: без залежностей, працює у Vercel Functions.
// Підтримує назви змінних і від інтеграції Vercel (KV_REST_API_*), і від Upstash напряму.
const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export async function r(...args) {
  const res = await fetch(url(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
    body: JSON.stringify(args.map(String)),
  });
  const j = await res.json();
  if (j.error) throw new Error(`redis ${args[0]}: ${j.error}`);
  return j.result;
}

// HGETALL у REST повертає плаский масив [k1, v1, k2, v2, …]
export const toObj = (arr) => {
  const o = {};
  for (let i = 0; arr && i < arr.length; i += 2) o[arr[i]] = arr[i + 1];
  return o;
};
