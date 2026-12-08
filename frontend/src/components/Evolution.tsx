import { useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { useApp, useTooltip } from "../context";
import { fmtDate, shortDate } from "../lib/dates";
import { plural } from "../lib/stats";
import { useWidth } from "../hooks/hooks";
import type { HistoryPoint } from "../types";
import { Card, CardHead } from "./ui";

const H = 230;
const M = { l: 40, r: 46, t: 20, b: 28 };

function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const step = max <= 5 ? 1 : max <= 10 ? 2 : max <= 25 ? 5 : max <= 50 ? 10 : Math.ceil(max / 50) * 10;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}

function Frame({ width, ticks, fmt, children }: { width: number; ticks: number[]; fmt: (v: number) => string; children: (geo: Geo) => ReactNode }) {
  const iw = Math.max(10, width - M.l - M.r);
  const ih = H - M.t - M.b;
  const top = ticks[ticks.length - 1];
  const y = (v: number) => M.t + ih - (v / top) * ih;
  return (
    <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} className="chart-svg">
      {ticks.map((v) => (
        <g key={v}>
          <line className={v === 0 ? "baseline" : "gridline"} x1={M.l} x2={M.l + iw} y1={y(v)} y2={y(v)} />
          <text className="tick" x={M.l - 8} y={y(v) + 4} textAnchor="end">{fmt(v)}</text>
        </g>
      ))}
      {children({ iw, ih, y })}
    </svg>
  );
}

interface Geo {
  iw: number;
  ih: number;
  y: (v: number) => number;
}

function xLabelStep(n: number, iw: number) {
  return Math.ceil(n / Math.max(1, Math.floor(iw / 56)));
}

function CompletionChart({ history }: { history: HistoryPoint[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const tip = useTooltip();
  const n = history.length;
  return (
    <div className="chart" ref={ref}>
      {width > 0 && (
        <Frame width={width} ticks={[0, 25, 50, 75, 100]} fmt={(v) => `${v}%`}>
          {({ iw, y }) => {
            const x = (i: number) => (n === 1 ? M.l + iw / 2 : M.l + (i / (n - 1)) * iw);
            const line = history.map((h, i) => `${i ? "L" : "M"}${x(i)},${y(h.completion_pct)}`).join("");
            const area = `${line}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`;
            const step = xLabelStep(n, iw);
            const last = history[n - 1];
            const onMove = (e: React.MouseEvent<SVGRectElement>) => {
              const box = e.currentTarget.getBoundingClientRect();
              const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((e.clientX - box.left) / box.width) * (n - 1))));
              setHover(i);
              const h = history[i];
              tip.show(<><b>{fmtDate(h.date)}</b>{h.completion_pct}% concluído<br />{h.completed} de {h.total} tarefas</>, e.clientX, e.clientY);
            };
            return (
              <>
                {n > 1 && (
                  <>
                    <motion.path d={area} style={{ fill: "url(#area-gradient)" }} initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} transition={{ delay: 0.6, duration: 0.6 }} />
                    <motion.path
                      d={line}
                      style={{ fill: "none", stroke: "var(--c-done)", strokeWidth: 2, strokeLinejoin: "round", strokeLinecap: "round" }}
                      initial={{ pathLength: 0 }}
                      whileInView={{ pathLength: 1 }}
                      viewport={{ once: true }}
                      transition={{ duration: 1.1, ease: "easeInOut" }}
                    />
                  </>
                )}
                <defs>
                  <linearGradient id="area-gradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--c-done)" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="var(--c-done)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                {history.map((h, i) => (i % step === 0 || i === n - 1) && (
                  <text key={h.date} className="tick" x={x(i)} y={H - 8} textAnchor="middle">{shortDate(h.date)}</text>
                ))}
                {hover !== null && (
                  <>
                    <line className="crosshair" x1={x(hover)} x2={x(hover)} y1={M.t} y2={y(0)} />
                    <circle cx={x(hover)} cy={y(history[hover].completion_pct)} r={5} style={{ fill: "var(--c-done)", stroke: "var(--surface)", strokeWidth: 2 }} />
                  </>
                )}
                <circle cx={x(n - 1)} cy={y(last.completion_pct)} r={5} style={{ fill: "var(--c-done)", stroke: "var(--surface)", strokeWidth: 2 }} />
                <text className="value-label" x={x(n - 1) + 10} y={y(last.completion_pct) + 4}>{last.completion_pct}%</text>
                <rect x={M.l - 10} y={0} width={iw + 20} height={H} style={{ fill: "transparent" }} onMouseMove={onMove} onMouseLeave={() => { setHover(null); tip.hide(); }} />
              </>
            );
          }}
        </Frame>
      )}
      {n === 1 && <div className="hint center">Só há um retrato. Importe de novo na próxima semana para ver a tendência.</div>}
    </div>
  );
}

function OverdueChart({ history }: { history: HistoryPoint[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const tip = useTooltip();
  const n = history.length;
  return (
    <div className="chart" ref={ref}>
      {width > 0 && (
        <Frame width={width} ticks={niceTicks(Math.max(...history.map((h) => h.overdue)))} fmt={String}>
          {({ iw, y }) => {
            const band = iw / n;
            const bw = Math.min(24, band * 0.6);
            const step = xLabelStep(n, iw);
            return history.map((h, i) => {
              const cx = M.l + band * i + band / 2;
              const x0 = cx - bw / 2;
              const top = y(h.overdue);
              const base = y(0);
              const r = Math.min(4, base - top);
              const d = base - top > 0
                ? `M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${base}Z`
                : "";
              return (
                <g
                  key={h.date}
                  onMouseMove={(e) => tip.show(<><b>{fmtDate(h.date)}</b>{plural(h.overdue, "tarefa atrasada", "tarefas atrasadas")}{h.blocked ? <><br />{plural(h.blocked, "bloqueada", "bloqueadas")}</> : null}</>, e.clientX, e.clientY)}
                  onMouseLeave={tip.hide}
                >
                  <rect x={cx - band / 2} y={M.t} width={band} height={H - M.t - M.b} style={{ fill: "transparent" }} />
                  {d && (
                    <motion.path
                      d={d}
                      style={{ fill: "var(--c-late)", originY: 1, transformBox: "fill-box" }}
                      initial={{ scaleY: 0 }}
                      whileInView={{ scaleY: 1 }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.6, delay: i * 0.06, ease: [0.16, 1, 0.3, 1] }}
                    />
                  )}
                  {(h.overdue > 0 || i === n - 1) && <text className="value-label" x={cx} y={top - 7} textAnchor="middle">{h.overdue}</text>}
                  {(i % step === 0 || i === n - 1) && <text className="tick" x={cx} y={H - 8} textAnchor="middle">{shortDate(h.date)}</text>}
                </g>
              );
            });
          }}
        </Frame>
      )}
    </div>
  );
}

export function Evolution() {
  const { history } = useApp();
  return (
    <Card id="history">
      <CardHead
        title="Evolução"
        subtitle="Um retrato é salvo a cada dia com importação. Importe toda semana para acompanhar a tendência."
        right={<span className="tag">{plural(history.length, "retrato", "retratos")}</span>}
      />
      {history.length === 0 ? (
        <div className="chart-empty">Ainda não há retratos salvos.</div>
      ) : (
        <div className="grid-2 inner">
          <div>
            <h3>Taxa de conclusão</h3>
            <CompletionChart history={history} />
          </div>
          <div>
            <h3>Tarefas atrasadas</h3>
            <OverdueChart history={history} />
          </div>
        </div>
      )}
    </Card>
  );
}
