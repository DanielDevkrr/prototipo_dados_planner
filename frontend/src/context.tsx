import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Dashboard, Filters, HistoryPoint } from "./types";

// ------------------------------------------------------------------ app context

export interface AppContextValue {
  dash: Dashboard;
  history: HistoryPoint[];
  today: string;
  filters: Filters;
  /** Merge a filter change; by default also scrolls to the task list. */
  setFilter: (patch: Partial<Filters>, scroll?: boolean) => void;
  openTask: (taskId: string) => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside <AppContext.Provider>");
  return ctx;
}

// ------------------------------------------------------------------ tooltip (one for the page)

interface TipState {
  content: ReactNode;
  x: number;
  y: number;
}

interface TooltipApi {
  show: (content: ReactNode, x: number, y: number) => void;
  hide: () => void;
}

const TooltipContext = createContext<TooltipApi>({ show: () => {}, hide: () => {} });

export const useTooltip = () => useContext(TooltipContext);

export function TooltipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<TipState | null>(null);
  const show = useCallback((content: ReactNode, x: number, y: number) => setTip({ content, x, y }), []);
  const hide = useCallback(() => setTip(null), []);
  const api = useRef<TooltipApi>({ show, hide }).current;
  return (
    <TooltipContext.Provider value={api}>
      {children}
      {tip && <FloatingTip {...tip} />}
    </TooltipContext.Provider>
  );
}

function FloatingTip({ content, x, y }: TipState) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x + 14, top: y + 14 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const left = x + 14 + width > innerWidth - 8 ? x - width - 14 : x + 14;
    const top = y + 14 + height > innerHeight - 8 ? y - height - 14 : y + 14;
    setPos({ left, top });
  }, [x, y, content]);
  return (
    <div className="tooltip" role="tooltip" ref={ref} style={pos}>
      {content}
    </div>
  );
}

/** Event props that attach a tooltip to any element on hover (safe to use inside loops). */
export function tipOn(api: TooltipApi, content: ReactNode) {
  return {
    onMouseMove: (e: React.MouseEvent) => api.show(content, e.clientX, e.clientY),
    onMouseLeave: api.hide,
  };
}
