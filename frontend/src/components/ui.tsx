import type { ReactNode } from "react";
import { motion } from "motion/react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { PRIORITY_LEVEL, NO_PRIORITY, statusColor } from "../lib/constants";
import { shortDate } from "../lib/dates";
import type { Rich } from "../lib/stats";
import { useCountUp } from "../hooks/hooks";

export function Card({ id, className = "", children }: { id?: string; className?: string; children: ReactNode }) {
  return (
    <motion.section
      id={id}
      className={`card ${className}`}
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.section>
  );
}

export function CardHead({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <div className="card-head">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const s = status || "Não definido";
  return (
    <span className="pill">
      <i style={{ background: statusColor(s) }} />
      {s}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: string }) {
  const p = priority || NO_PRIORITY;
  const level = PRIORITY_LEVEL[p] ?? 0;
  return (
    <span className={`prio ${p === "Urgente" ? "prio-urgent" : ""}`}>
      <span className="bars" aria-hidden>
        {[1, 2, 3].map((i) => (
          <i key={i} className={i <= level ? "on" : ""} />
        ))}
      </span>
      {p}
    </span>
  );
}

const AVATAR_TINTS = ["#7200a8", "#1b64be", "#00806a", "#b0491c", "#9c2a6a", "#4a3ab3", "#5c6b00", "#a8323e"];

export function Avatar({ name, size = 26 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      className="avatar"
      title={name}
      style={{ width: size, height: size, fontSize: size * 0.4, background: AVATAR_TINTS[hash % AVATAR_TINTS.length] }}
    >
      {initials}
    </span>
  );
}

export function RichText({ parts }: { parts: Rich }) {
  return (
    <>
      {parts.map((p, i) => (typeof p === "string" ? <span key={i}>{p}</span> : <b key={i}>{p.b}</b>))}
    </>
  );
}

export function AnimatedNumber({ value, suffix = "" }: { value: number; suffix?: string }) {
  const n = useCountUp(value);
  return (
    <>
      {n}
      {suffix}
    </>
  );
}

/** Small trend line for a KPI tile. Single series: no legend, the tile title names it. */
export function Sparkline({ values, color, width = 96, height = 30 }: { values: number[]; color: string; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  const pad = 4;
  const pts = values.map((v, i) => [
    pad + (i / (values.length - 1)) * (width - pad * 2),
    pad + (1 - (v - min) / range) * (height - pad * 2),
  ]);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg className="sparkline" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <motion.path
        d={`${d}L${lx},${height}L${pts[0][0]},${height}Z`}
        style={{ fill: color, opacity: 0.1 }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.1 }}
        transition={{ delay: 0.5 }}
      />
      <motion.path
        d={d}
        style={{ fill: "none", stroke: color, strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }}
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1, ease: "easeOut" }}
      />
      <circle cx={lx} cy={ly} r={3.5} style={{ fill: color, stroke: "var(--surface)", strokeWidth: 2 }} />
    </svg>
  );
}

/**
 * Change against the previous snapshot. `goodWhen` says which direction is good news,
 * so the color carries meaning — always paired with an arrow and text.
 */
export function Delta({ value, since, goodWhen }: { value: number; since: string; goodWhen: "up" | "down" | "none" }) {
  const tone = value === 0 || goodWhen === "none" ? "neutral" : (value > 0) === (goodWhen === "up") ? "good" : "bad";
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : Minus;
  return (
    <span className={`delta delta-${tone}`} title={`Comparado ao retrato de ${shortDate(since)}`}>
      <Icon size={13} strokeWidth={2.5} />
      {value > 0 ? `+${value}` : value}
      <small> vs {shortDate(since)}</small>
    </span>
  );
}

export function ProgressRing({ value, size = 168, stroke = 14 }: { value: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const shown = useCountUp(value, 1.2);
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} style={{ fill: "none", stroke: "var(--c-track)", strokeWidth: stroke }} />
        {/* Driven by the same count-up as the label, so ring and number always agree. */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          style={{ fill: "none", stroke: "url(#ring-gradient)", strokeWidth: stroke, strokeLinecap: "round" }}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - shown / 100)}
        />
        <defs>
          <linearGradient id="ring-gradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--c-done)" />
            <stop offset="100%" stopColor="var(--ring-end)" />
          </linearGradient>
        </defs>
      </svg>
      <div className="ring-center">
        <strong>{shown}%</strong>
        <span>concluído</span>
      </div>
    </div>
  );
}
