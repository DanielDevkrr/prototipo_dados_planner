import type { Task } from "../types";
import { NO_BUCKET } from "./constants";
import { addDays, daysBetween, parseIso, MONTHS } from "./dates";

export interface TimelineBar {
  task: Task;
  /** Bar position as fractions (0–1) of the visible window. */
  x0: number;
  x1: number;
  /** Overdue stretch from the deadline to today, when the task is late. */
  late?: { x0: number; x1: number };
  clippedLeft: boolean;
  clippedRight: boolean;
}

export interface TimelineModel {
  from: string;
  to: string;
  todayX: number;
  ticks: Array<{ x: number; label: string; month: boolean }>;
  groups: Array<{ bucket: string; bars: TimelineBar[] }>;
  hidden: number;
}

/**
 * Lay out tasks on a window around today. A bar runs from the start date (or creation
 * date, or a week before the deadline) to the deadline — or to the completion date for
 * finished tasks.
 */
export function buildTimeline(
  tasks: Task[],
  today: string,
  { before = 28, after = 42, openOnly = false } = {},
): TimelineModel {
  const from = addDays(today, -before);
  const to = addDays(today, after);
  const span = before + after;
  const x = (iso: string) => (daysBetween(from, iso) ?? 0) / span;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));

  const groups = new Map<string, TimelineBar[]>();
  let hidden = 0;
  for (const t of tasks) {
    if (openOnly && t.completed) continue;
    const startIso = [t.start_date, t.created_at, t.due_date && addDays(t.due_date, -7)].find((d) => parseIso(d)) || "";
    const endIso = (t.completed && parseIso(t.completed_at) ? t.completed_at : t.due_date) || (startIso && addDays(startIso, 7));
    if (!startIso || !endIso) {
      hidden++;
      continue;
    }
    const [s, e] = startIso <= endIso ? [startIso, endIso] : [endIso, startIso];
    const lateEnd = t.overdue ? today : "";
    const lastIso = lateEnd && lateEnd > e ? lateEnd : e;
    if (lastIso < from || s > to) {
      hidden++;
      continue;
    }
    const bar: TimelineBar = {
      task: t,
      x0: clamp(x(s)),
      x1: clamp(x(addDays(e, 1))),
      clippedLeft: s < from,
      clippedRight: e > to,
    };
    if (lateEnd && t.due_date) bar.late = { x0: clamp(x(addDays(t.due_date, 1))), x1: clamp(x(addDays(today, 1))) };
    const key = t.bucket || NO_BUCKET;
    groups.set(key, [...(groups.get(key) ?? []), bar]);
  }

  // Month starts win; a Monday tick too close to one is dropped so labels never overlap.
  const days = Array.from({ length: span + 1 }, (_, i) => parseIso(addDays(from, i))!);
  const monthIdx = days.flatMap((d, i) => (d.getDate() === 1 ? [i] : []));
  const ticks = days.flatMap((d, i): TimelineModel["ticks"] => {
    if (d.getDate() === 1) return [{ x: i / span, label: MONTHS[d.getMonth()], month: true }];
    if (d.getDay() === 1 && !monthIdx.some((m) => Math.abs(m - i) <= 2)) return [{ x: i / span, label: String(d.getDate()), month: false }];
    return [];
  });

  return {
    from,
    to,
    todayX: x(today) + 0.5 / span,
    ticks,
    groups: [...groups.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], "pt-BR"))
      .map(([bucket, bars]) => ({ bucket, bars: bars.sort((a, b) => a.x0 - b.x0 || a.x1 - b.x1) })),
    hidden,
  };
}
