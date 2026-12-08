import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate, useReducedMotion } from "motion/react";
import { fetchDashboard, fetchHistory } from "../lib/api";
import type { Dashboard, HistoryPoint } from "../types";

export function useDashboardData() {
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [error, setError] = useState<string>("");

  const reload = useCallback(async () => {
    try {
      const [d, h] = await Promise.all([fetchDashboard(), fetchHistory()]);
      setDash(d);
      setHistory(h);
      setError("");
    } catch (e) {
      console.error(e);
      setError("Não foi possível carregar o painel. Verifique se a API está em execução.");
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { dash, history, error, reload };
}

export type Theme = "light" | "dark";

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme as Theme) || "light");
  const toggle = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("theme", next);
      return next;
    });
  }, []);
  return [theme, toggle];
}

/** Width of an element, kept up to date with a ResizeObserver (for SVG charts). */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** Animate a number from its previous value to `value` (respects reduced motion). */
export function useCountUp(value: number, duration = 0.9): number {
  const reduce = useReducedMotion();
  const [display, setDisplay] = useState(reduce ? value : 0);
  const from = useRef(reduce ? value : 0);
  useEffect(() => {
    if (reduce) {
      setDisplay(value);
      return;
    }
    const controls = animate(from.current, value, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => setDisplay(Math.round(v)),
    });
    from.current = value;
    // Printing must never catch a number mid-animation.
    const finish = () => {
      controls.stop();
      setDisplay(value);
    };
    addEventListener("beforeprint", finish);
    return () => {
      controls.stop();
      removeEventListener("beforeprint", finish);
    };
  }, [value, duration, reduce]);
  return display;
}

/** Index of the nav section currently in view. */
export function useActiveSection(ids: string[]): string {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    const onScroll = () => {
      let current = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < innerHeight * 0.35) current = id;
      }
      if (innerHeight + scrollY >= document.body.scrollHeight - 4) current = ids[ids.length - 1];
      setActive(current);
    };
    onScroll();
    addEventListener("scroll", onScroll, { passive: true });
    return () => removeEventListener("scroll", onScroll);
  }, [ids]);
  return active;
}
