// Усі налаштування бота беруться зі змінних середовища Vercel (Settings → Environment Variables).
// Список і пояснення — у bot/README.md.
const env = process.env;
const num = (v, d) => (v != null && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);

export const cfg = {
  botToken: env.BOT_TOKEN,
  botUsername: env.BOT_USERNAME || '',
  tgSecret: env.TG_WEBHOOK_SECRET,
  monoToken: env.MONO_TOKEN,
  baseUrl: (env.BASE_URL || '').replace(/\/$/, ''),
  adminId: env.ADMIN_ID ? String(env.ADMIN_ID) : '',
  cronSecret: env.CRON_SECRET,

  starterChat: env.STARTER_CHAT_ID,
  courseChat: env.COURSE_CHAT_ID,

  // Ціни в гривнях. Кредит — скільки знімаємо з лекцій для покупців набору протягом creditDays.
  price: {
    starter: num(env.PRICE_STARTER, 850),
    course: num(env.PRICE_COURSE, 4200),
    credit: num(env.CREDIT, 850),
  },
  usd: { starter: 20, course: 100, courseCredit: 80 },
  creditDays: num(env.CREDIT_DAYS, 7),

  // Пости, які бот копіює людям: "chatId:messageId" (див. README).
  freebies: {
    tysha: env.FREEBIE_TYSHA || '',
    claude: env.FREEBIE_CLAUDE || '',
  },
  clipLesson1: env.CLIP_LESSON1 || '',
  proofPost: env.PROOF_POST || '',
};

export const freebieKeys = Object.keys(cfg.freebies);
