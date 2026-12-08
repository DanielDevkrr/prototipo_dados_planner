export const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const DAY = 86_400_000;

/** Parse "YYYY-MM-DD" at local noon, so timezones never shift the day. */
export function parseIso(iso: string | null | undefined): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(iso: string, days: number): string {
  const d = parseIso(iso);
  if (!d) return iso;
  d.setDate(d.getDate() + days);
  return toIso(d);
}

/** Whole days from `from` to `to` (positive when `to` is later); null if either is invalid. */
export function daysBetween(from: string, to: string): number | null {
  const a = parseIso(from);
  const b = parseIso(to);
  return a && b ? Math.round((b.getTime() - a.getTime()) / DAY) : null;
}

export function fmtDate(iso: string): string {
  const d = parseIso(iso);
  return d ? d.toLocaleDateString("pt-BR") : iso || "Sem prazo";
}

export function shortDate(iso: string): string {
  const d = parseIso(iso);
  return d ? `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}` : "";
}

export function longDate(iso: string): string {
  const d = parseIso(iso);
  return d
    ? d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : "";
}

export function relativeDue(due: string, today: string): string {
  const n = daysBetween(today, due);
  if (n === null) return "";
  if (n === 0) return "vence hoje";
  if (n === 1) return "vence amanhã";
  if (n === -1) return "venceu ontem";
  return n < 0 ? `venceu há ${-n} dias` : `vence em ${n} dias`;
}
