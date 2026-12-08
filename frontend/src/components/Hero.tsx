import { useState } from "react";
import { motion } from "motion/react";
import { AlertTriangle, CheckCircle2, Info, Sparkles, X, XCircle } from "lucide-react";
import { useApp } from "../context";
import { longDate } from "../lib/dates";
import { headline, health, insights } from "../lib/stats";
import { ProgressRing, RichText } from "./ui";

const HEALTH_ICON = { ok: CheckCircle2, warn: AlertTriangle, bad: XCircle };

export function DemoBanner({ onImport }: { onImport: () => void }) {
  const [hidden, setHidden] = useState(() => sessionStorage.getItem("banner-dismissed") === "1");
  if (hidden) return null;
  return (
    <motion.div className="demo-banner" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
      <Info size={20} />
      <div>
        <strong>Você está vendo dados de demonstração</strong>
        <span>
          Tudo aqui é fictício.{" "}
          <button className="link" type="button" onClick={onImport}>Importe uma exportação do Planner</button> para ver o seu plano.
        </span>
      </div>
      <button
        type="button"
        aria-label="Fechar aviso"
        onClick={() => {
          sessionStorage.setItem("banner-dismissed", "1");
          setHidden(true);
        }}
      >
        <X size={18} />
      </button>
    </motion.div>
  );
}

export function Hero() {
  const { dash, history } = useApp();
  const h = health(dash);
  const Icon = HEALTH_ICON[h.level];
  const list = insights(dash, history);
  return (
    <section className="hero" id="overview">
      <div className="hero-glow" aria-hidden />
      <div className="hero-main">
        <div className="eyebrow">Acompanhamento executivo · {longDate(dash.as_of)}</div>
        <h1>
          <RichText parts={headline(dash)} />
        </h1>
        <div className="insight-title">
          <Sparkles size={15} /> Resumo automático
        </div>
        <ul className="insights">
          {list.map((it, i) => (
            <motion.li
              key={i}
              data-tone={it.tone}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 + i * 0.08 }}
            >
              <span>
                <RichText parts={it.text} />
              </span>
            </motion.li>
          ))}
        </ul>
      </div>
      <div className="hero-side">
        <ProgressRing value={dash.completion_pct} />
        <div className="hero-count">
          <b>{dash.completed}</b> de <b>{dash.total}</b> tarefas concluídas
        </div>
        <div className={`health health-${h.level}`} tabIndex={0}>
          <Icon size={18} />
          <span>
            Saúde do plano: <b>{h.label}</b>
          </span>
          <div className="health-tip" role="tooltip">
            <strong>Como calculamos</strong>
            <span><b>Crítico</b>: 25% ou mais das tarefas em aberto estão atrasadas, ou há 3+ bloqueios.</span>
            <span><b>Atenção</b>: 10% ou mais em atraso, ou ao menos 1 bloqueio.</span>
            <span><b>No caminho</b>: nenhuma das condições acima.</span>
          </div>
        </div>
      </div>
    </section>
  );
}
