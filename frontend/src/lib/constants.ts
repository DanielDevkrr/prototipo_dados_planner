// Data colors live in CSS variables (styles.css) so light and dark themes swap in one place.
// Segment order is part of the colorblind-safety check: neighbours stay distinguishable.
export const STATUS_ORDER = ["Concluído", "Em andamento", "Bloqueado", "Não iniciado", "Não definido"] as const;

export const STATUS_COLOR: Record<string, string> = {
  "Concluído": "var(--c-done)",
  "Em andamento": "var(--c-progress)",
  "Bloqueado": "var(--c-blocked)",
  "Não iniciado": "var(--c-notstarted)",
  "Não definido": "var(--c-undefined)",
};

export const statusColor = (s: string) => STATUS_COLOR[s] ?? "var(--c-undefined)";

/** Planner's own priority scale, most urgent first. */
export const PRIORITY_ORDER = ["Urgente", "Importante", "Média", "Baixa"] as const;

export const PRIORITY_LEVEL: Record<string, number> = { Urgente: 3, Importante: 3, Média: 2, Baixa: 1 };

export const priorityRank = (p: string) => {
  const i = (PRIORITY_ORDER as readonly string[]).indexOf(p);
  return i === -1 ? PRIORITY_ORDER.length : i;
};

export const statusRank = (s: string) => {
  const i = (STATUS_ORDER as readonly string[]).indexOf(s);
  return i === -1 ? STATUS_ORDER.length : i;
};

export const NO_ASSIGNEE = "Sem responsável";
export const NO_BUCKET = "Sem categoria";
export const NO_PRIORITY = "Não definida";
