// Час рахуємо за Києвом: ланцюжок іде календарними днями, дедлайн — північ за Києвом.
export const now = () => globalThis.__NOW ?? Date.now();

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' });

// Номер дня (від 1970-01-01) за київським календарем.
export function kyivDay(ts = now()) {
  const [y, m, d] = fmt.format(new Date(ts)).split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 864e5);
}

// 'DD.MM' для дня за номером.
export function dayLabel(day) {
  const d = new Date(day * 864e5);
  return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

// ISO-тиждень ('2027-W04') для дня за номером.
export function weekKey(day = kyivDay()) {
  const d = new Date(day * 864e5);
  const wd = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - wd);
  const y = d.getUTCFullYear();
  const w = Math.ceil(((d - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

// Перший день (понеділок) тижня, що містить day.
export const weekStart = (day) => day - ((new Date(day * 864e5).getUTCDay() + 6) % 7);
