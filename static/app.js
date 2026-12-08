const $ = (id) => document.getElementById(id);

// ================================================================ constants

// Segment order is part of the colorblind-safety check: neighbours stay distinguishable.
const STATUS_ORDER = ["Concluído", "Em andamento", "Bloqueado", "Não iniciado", "Não definido"];
const STATUS_COLOR = {
  "Concluído": "var(--c-done)",
  "Em andamento": "var(--c-progress)",
  "Bloqueado": "var(--c-blocked)",
  "Não iniciado": "var(--c-notstarted)",
  "Não definido": "var(--c-undefined)",
};
const PRIORITY_ORDER = ["Urgente", "Importante", "Média", "Baixa"];
const PRIORITY_LEVEL = { Urgente: 3, Importante: 3, Média: 2, Baixa: 1 };
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const PAGE_SIZE = 50;

// ================================================================ state

let dash = null;
let history = [];
let allTasks = [];
const filters = { quick: "", status: "", priority: "", assignee: "", bucket: "", q: "" };
let sort = { key: "due_date", dir: 1 };
let shown = PAGE_SIZE;

// ================================================================ helpers

function esc(value) {
  const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value ?? "").replace(/[&<>"']/g, (c) => map[c]);
}

function parseIso(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const d = new Date(iso.slice(0, 10) + "T12:00:00");
  return Number.isNaN(d.getTime()) ? null : d;
}

function dateLabel(iso) {
  const d = parseIso(iso);
  return d ? d.toLocaleDateString("pt-BR") : iso ? esc(iso) : "Sem prazo";
}

function shortDate(iso) {
  const d = parseIso(iso);
  return d ? `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}` : "";
}

function daysFromToday(iso) {
  const d = parseIso(iso);
  const today = parseIso(dash?.as_of);
  return d && today ? Math.round((d - today) / 86400000) : null;
}

function relativeDue(iso) {
  const n = daysFromToday(iso);
  if (n === null) return "";
  if (n === 0) return "vence hoje";
  if (n === 1) return "vence amanhã";
  if (n === -1) return "venceu ontem";
  return n < 0 ? `venceu há ${-n} dias` : `vence em ${n} dias`;
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function pct(part, total) {
  return total ? Math.round((part / total) * 100) : 0;
}

function countBy(items, keyFn) {
  const out = new Map();
  for (const it of items) {
    const k = keyFn(it);
    out.set(k, (out.get(k) || 0) + 1);
  }
  return out;
}

function priorityRank(p) {
  const i = PRIORITY_ORDER.indexOf(p);
  return i === -1 ? PRIORITY_ORDER.length : i;
}

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 3200);
}

// ================================================================ badges

function statusPill(status) {
  const s = status || "Não definido";
  return `<span class="pill"><i style="background:${STATUS_COLOR[s] || "var(--c-undefined)"}"></i>${esc(s)}</span>`;
}

function priorityBadge(priority) {
  const p = priority || "Não definida";
  const level = PRIORITY_LEVEL[p] || 0;
  const bars = [1, 2, 3].map((i) => `<i class="${i <= level ? "on" : ""}"></i>`).join("");
  return `<span class="prio ${p === "Urgente" ? "prio-urgent" : ""}"><span class="bars">${bars}</span>${esc(p)}</span>`;
}

function dateCell(t) {
  const cls = t.overdue ? "late-date" : t.due_soon ? "soon-date" : "";
  const sub = t.completed ? "" : relativeDue(t.due_date);
  return `<span class="${cls}">${dateLabel(t.due_date)}</span>${sub ? `<div class="task-sub">${sub}</div>` : ""}`;
}

// ================================================================ tooltip (one for the whole page)

const tip = $("tooltip");

function showTip(html, x, y) {
  tip.innerHTML = html;
  tip.hidden = false;
  const pad = 14;
  const { width, height } = tip.getBoundingClientRect();
  let left = x + pad;
  let top = y + pad;
  if (left + width > innerWidth - 8) left = x - width - pad;
  if (top + height > innerHeight - 8) top = y - height - pad;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function hideTip() {
  tip.hidden = true;
}

document.addEventListener("mousemove", (e) => {
  const el = e.target.closest?.("[data-tip]");
  if (el) showTip(el.dataset.tip, e.clientX, e.clientY);
  else if (!e.target.closest?.(".line-svg")) hideTip();
});
document.addEventListener("scroll", hideTip, { passive: true });

// ================================================================ summary: health + insights

function healthLevel(d) {
  const overdueShare = d.active ? d.overdue / d.active : 0;
  if (overdueShare >= 0.25 || d.blocked >= 3) return ["bad", "Crítico"];
  if (overdueShare >= 0.1 || d.blocked >= 1) return ["warn", "Atenção"];
  return ["ok", "No caminho"];
}

function buildInsights(d) {
  const items = [];
  const prev = history.length > 1 ? history[history.length - 2] : null;
  let trend = "";
  if (prev) {
    const delta = d.completion_pct - prev.completion_pct;
    const sign = delta > 0 ? "+" : "";
    trend = delta === 0
      ? ` — igual ao retrato de ${shortDate(prev.date)}`
      : ` — <b>${sign}${delta} p.p.</b> desde ${shortDate(prev.date)}`;
  }
  items.push({
    tone: "info",
    html: `<b>${d.completed} de ${d.total}</b> tarefas concluídas (<b>${d.completion_pct}%</b>)${trend}.`,
  });

  const late = allTasks.filter((t) => t.overdue).sort((a, b) => a.due_date.localeCompare(b.due_date));
  if (late.length) {
    const oldest = late[0];
    items.push({
      tone: "bad",
      html: `<b>${plural(late.length, "tarefa atrasada", "tarefas atrasadas")}</b>. A mais antiga é
             “${esc(oldest.title)}”, que ${relativeDue(oldest.due_date)}.`,
    });
  } else {
    items.push({ tone: "ok", html: "Nenhuma tarefa atrasada. Bom sinal!" });
  }

  const blocked = allTasks.filter((t) => t.normalized_status === "Bloqueado");
  if (blocked.length) {
    const names = blocked.slice(0, 2).map((t) => `“${esc(t.title)}”`).join(" e ");
    items.push({
      tone: "warn",
      html: `<b>${plural(blocked.length, "bloqueio", "bloqueios")}</b> pedindo ação: ${names}${blocked.length > 2 ? " e outros" : ""}.`,
    });
  }

  const lateBy = countBy(late, (t) => t.assignee || "Sem responsável");
  const [topLate] = [...lateBy.entries()].sort((a, b) => b[1] - a[1]);
  if (topLate && late.length > 1 && topLate[1] > 1) {
    items.push({
      tone: "warn",
      html: `<b>${esc(topLate[0])}</b> concentra ${topLate[1]} das ${late.length} tarefas atrasadas — vale conversar sobre prioridades.`,
    });
  } else {
    const openBy = countBy(allTasks.filter((t) => !t.completed), (t) => t.assignee || "Sem responsável");
    const [topOpen] = [...openBy.entries()].sort((a, b) => b[1] - a[1]);
    if (topOpen) items.push({ tone: "info", html: `<b>${esc(topOpen[0])}</b> tem a maior carga em aberto: ${plural(topOpen[1], "tarefa", "tarefas")}.` });
  }

  if (d.due_soon) {
    items.push({ tone: "info", html: `<b>${plural(d.due_soon, "tarefa vence", "tarefas vencem")}</b> nos próximos 7 dias.` });
  }
  return items;
}

function renderSummary(d) {
  const [level, label] = healthLevel(d);
  $("health").dataset.level = level;
  $("health-label").textContent = label;
  $("insights").innerHTML = buildInsights(d)
    .map((i) => `<li data-tone="${i.tone}"><span>${i.html}</span></li>`)
    .join("");

  $("kpi-total").textContent = d.total;
  $("kpi-active").textContent = d.active;
  $("kpi-completed").textContent = d.completed;
  $("kpi-completion-pct").textContent = `${d.completion_pct}% do total`;
  $("completion-bar").style.width = `${d.completion_pct}%`;
  $("kpi-overdue").textContent = d.overdue;
  $("kpi-blocked").textContent = d.blocked;
  $("kpi-soon").textContent = d.due_soon;
}

// ================================================================ breakdown charts

function renderStatus() {
  const counts = countBy(allTasks, (t) => t.normalized_status);
  const total = allTasks.length;
  const order = [...STATUS_ORDER, ...[...counts.keys()].filter((k) => !STATUS_ORDER.includes(k))];
  const entries = order.filter((s) => counts.get(s)).map((s) => [s, counts.get(s)]);
  $("status-total").textContent = plural(total, "tarefa", "tarefas");
  $("status-bar").innerHTML = entries
    .map(([s, n]) => {
      const t = `<b>${esc(s)}</b>${plural(n, "tarefa", "tarefas")} · ${pct(n, total)}%`;
      return `<button class="stack-seg" type="button" data-status="${esc(s)}" data-tip="${esc(t)}"
                style="flex-grow:${n};background:${STATUS_COLOR[s] || "var(--c-undefined)"}" aria-label="${esc(s)}: ${n}"></button>`;
    })
    .join("");
  $("status-legend").innerHTML =
    entries
      .map(
        ([s, n]) => `<button class="legend-row" type="button" data-status="${esc(s)}">
          <i style="background:${STATUS_COLOR[s] || "var(--c-undefined)"}"></i>
          <span>${esc(s)}</span><strong>${n}</strong><span>${pct(n, total)}%</span>
        </button>`,
      )
      .join("") || '<div class="empty-state">Sem dados.</div>';
}

function renderPriority() {
  const open = allTasks.filter((t) => !t.completed);
  const counts = countBy(open, (t) => t.priority || "Não definida");
  const entries = [...counts.entries()].sort((a, b) => priorityRank(a[0]) - priorityRank(b[0]));
  const max = Math.max(1, ...entries.map(([, n]) => n));
  $("priority-chart").innerHTML =
    entries
      .map(
        ([p, n]) => `<button class="hbar" type="button" data-priority="${esc(p)}"
            data-tip="${esc(`<b>${esc(p)}</b>${plural(n, "tarefa em aberto", "tarefas em aberto")}`)}">
          <span class="hbar-name">${priorityBadge(p)}</span>
          <span class="hbar-plot">
            <span class="hbar-track"><span class="hbar-fill" style="width:${(n / max) * 100}%"></span></span>
            <span class="hbar-num">${n}</span>
          </span>
        </button>`,
      )
      .join("") || '<div class="empty-state">Nenhuma tarefa em aberto. 🎉</div>';
}

function renderWorkload() {
  const people = new Map();
  for (const t of allTasks) {
    const name = t.assignee || "Sem responsável";
    const p = people.get(name) || { done: 0, ok: 0, late: 0 };
    if (t.completed) p.done++;
    else if (t.overdue) p.late++;
    else p.ok++;
    people.set(name, p);
  }
  const rows = [...people.entries()]
    .map(([name, p]) => ({ name, ...p, total: p.done + p.ok + p.late, open: p.ok + p.late }))
    .sort((a, b) => b.open - a.open || b.late - a.late || a.name.localeCompare(b.name, "pt-BR"))
    .slice(0, 10);
  const max = Math.max(1, ...rows.map((r) => r.total));
  const seg = (n, color, label, r) =>
    n
      ? `<span class="seg" style="width:${(n / max) * 100}%;background:${color}"
           data-tip="${esc(`<b>${esc(r.name)}</b>${label}: ${n}`)}"></span>`
      : "";
  $("workload-chart").innerHTML =
    rows
      .map(
        (r) => `<button class="hbar" type="button" data-assignee="${esc(r.name)}">
          <span class="hbar-name">${esc(r.name)}<small>${plural(r.open, "em aberto", "em aberto")}${r.late ? ` · ${r.late} atrasada${r.late > 1 ? "s" : ""}` : ""}</small></span>
          <span class="hbar-plot">
            <span class="hbar-track">${seg(r.done, "var(--c-done)", "Concluídas", r)}${seg(r.ok, "var(--c-progress)", "Em aberto no prazo", r)}${seg(r.late, "var(--c-late)", "Atrasadas", r)}</span>
            <span class="hbar-num">${r.total}</span>
          </span>
        </button>`,
      )
      .join("") || '<div class="empty-state">Sem responsáveis.</div>';
}

function renderBuckets() {
  const buckets = new Map();
  for (const t of allTasks) {
    const name = t.bucket || "Sem categoria";
    const b = buckets.get(name) || { done: 0, total: 0 };
    b.total++;
    if (t.completed) b.done++;
    buckets.set(name, b);
  }
  const rows = [...buckets.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 10);
  $("bucket-chart").innerHTML =
    rows
      .map(([name, b]) => {
        const p = pct(b.done, b.total);
        return `<button class="hbar" type="button" data-bucket="${esc(name)}"
            data-tip="${esc(`<b>${esc(name)}</b>${b.done} de ${b.total} concluídas`)}">
          <span class="hbar-name">${esc(name)}<small>${b.done} de ${b.total} concluídas</small></span>
          <span class="hbar-plot">
            <span class="hbar-track with-bg"><span class="hbar-fill" style="width:${p}%;background:var(--c-done)"></span></span>
            <span class="hbar-num">${p}%</span>
          </span>
        </button>`;
      })
      .join("") || '<div class="empty-state">Sem categorias.</div>';
}

// ================================================================ agenda

function agendaItem(t) {
  const d = parseIso(t.due_date);
  return `<button class="agenda-item" type="button" data-task="${esc(t.task_id)}">
    <span class="date-chip"><b>${d.getDate()}</b><small>${MONTHS[d.getMonth()]}</small></span>
    <span>
      <span class="title">${esc(t.title)}</span>
      <span class="meta">${esc(t.assignee || "Sem responsável")} · ${relativeDue(t.due_date)}</span>
    </span>
  </button>`;
}

function renderAgenda() {
  const open = allTasks.filter((t) => !t.completed && parseIso(t.due_date));
  const byDate = (a, b) => a.due_date.localeCompare(b.due_date) || priorityRank(a.priority) - priorityRank(b.priority);
  const groups = {
    late: { items: open.filter((t) => t.overdue).sort(byDate), quick: "overdue" },
    soon: { items: open.filter((t) => t.due_soon).sort(byDate), quick: "soon" },
    later: {
      items: open.filter((t) => { const n = daysFromToday(t.due_date); return n > 7 && n <= 30; }).sort(byDate),
      quick: "later",
    },
  };
  const empty = { late: "Nada atrasado. 👏", soon: "Nenhum prazo nesta semana.", later: "Nada previsto." };
  for (const [key, g] of Object.entries(groups)) {
    $(`agenda-${key}-count`).textContent = g.items.length;
    const more = g.items.length > 5
      ? `<button class="agenda-more" type="button" data-quick="${g.quick}">Ver todas as ${g.items.length} →</button>`
      : "";
    $(`agenda-${key}`).innerHTML = g.items.length
      ? g.items.slice(0, 5).map(agendaItem).join("") + more
      : `<div class="agenda-empty">${empty[key]}</div>`;
  }
}

// ================================================================ SVG time charts

const SVG_NS = "http://www.w3.org/2000/svg";

function niceTicks(max) {
  if (max <= 0) return [0, 1];
  const step = max <= 5 ? 1 : max <= 10 ? 2 : max <= 25 ? 5 : max <= 50 ? 10 : Math.ceil(max / 50) * 10;
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  return ticks;
}

function chartFrame(el, ticks, fmt) {
  const w = el.clientWidth;
  const h = el.clientHeight;
  const m = { l: 40, r: 44, t: 18, b: 28 };
  const iw = w - m.l - m.r;
  const ih = h - m.t - m.b;
  const top = ticks[ticks.length - 1];
  const y = (v) => m.t + ih - (v / top) * ih;
  let grid = "";
  for (const v of ticks) {
    const cls = v === 0 ? "baseline" : "gridline";
    grid += `<line class="${cls}" x1="${m.l}" x2="${m.l + iw}" y1="${y(v)}" y2="${y(v)}"/>`;
    grid += `<text class="tick" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
  }
  return { w, h, m, iw, ih, y, grid };
}

function emptyChart(el, msg) {
  el.innerHTML = `<div class="chart-empty">${msg}</div>`;
}

function lineChart(el, points, { color, fmt, yMax, tipFn }) {
  if (!points.length) return emptyChart(el, "Ainda não há retratos salvos.");
  const ticks = yMax ? [0, 25, 50, 75, 100] : niceTicks(Math.max(...points.map((p) => p.y)));
  const f = chartFrame(el, ticks, fmt);
  const n = points.length;
  const x = (i) => (n === 1 ? f.m.l + f.iw / 2 : f.m.l + (i / (n - 1)) * f.iw);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${f.y(p.y)}`).join("");
  const area = `${line}L${x(n - 1)},${f.y(0)}L${x(0)},${f.y(0)}Z`;
  const labelEvery = Math.ceil(n / Math.max(1, Math.floor(f.iw / 56)));
  const xLabels = points
    .map((p, i) => (i % labelEvery === 0 || i === n - 1
      ? `<text class="tick" x="${x(i)}" y="${f.h - 8}" text-anchor="middle">${shortDate(p.date)}</text>` : ""))
    .join("");
  const last = points[n - 1];
  el.innerHTML = `<svg class="line-svg" viewBox="0 0 ${f.w} ${f.h}" role="img" aria-label="${esc(el.getAttribute("aria-label") || "")}">
    ${f.grid}
    ${n > 1 ? `<path d="${area}" style="fill:${color};opacity:.1"/>` : ""}
    ${n > 1 ? `<path d="${line}" style="fill:none;stroke:${color};stroke-width:2;stroke-linejoin:round;stroke-linecap:round"/>` : ""}
    <line class="crosshair" y1="${f.m.t}" y2="${f.y(0)}" x1="0" x2="0" visibility="hidden"/>
    <circle class="hover-dot" r="5" cx="0" cy="0" visibility="hidden" style="fill:${color};stroke:var(--surface);stroke-width:2"/>
    <circle r="5" cx="${x(n - 1)}" cy="${f.y(last.y)}" style="fill:${color};stroke:var(--surface);stroke-width:2"/>
    <text class="value-label" x="${x(n - 1) + 9}" y="${f.y(last.y) + 4}">${fmt(last.y)}</text>
    ${xLabels}
    <rect x="${f.m.l - 10}" y="0" width="${f.iw + 20}" height="${f.h}" style="fill:transparent"/>
  </svg>`;
  if (n === 1) {
    el.insertAdjacentHTML("beforeend", '<div class="task-sub" style="text-align:center;margin-top:-6px">Só há um retrato. Importe de novo na próxima semana para ver a tendência.</div>');
  }
  const svg = el.querySelector("svg");
  const cross = svg.querySelector(".crosshair");
  const dot = svg.querySelector(".hover-dot");
  svg.addEventListener("mousemove", (e) => {
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * f.w;
    const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - f.m.l) / f.iw) * (n - 1))));
    cross.setAttribute("visibility", "visible");
    dot.setAttribute("visibility", "visible");
    cross.setAttribute("x1", x(i));
    cross.setAttribute("x2", x(i));
    dot.setAttribute("cx", x(i));
    dot.setAttribute("cy", f.y(points[i].y));
    showTip(tipFn(points[i]), e.clientX, e.clientY);
  });
  svg.addEventListener("mouseleave", () => {
    cross.setAttribute("visibility", "hidden");
    dot.setAttribute("visibility", "hidden");
    hideTip();
  });
}

function columnChart(el, points, { color, tipFn }) {
  if (!points.length) return emptyChart(el, "Ainda não há retratos salvos.");
  const ticks = niceTicks(Math.max(...points.map((p) => p.y)));
  const f = chartFrame(el, ticks, (v) => v);
  const n = points.length;
  const band = f.iw / n;
  const bw = Math.min(24, band * 0.6);
  const labelEvery = Math.ceil(n / Math.max(1, Math.floor(f.iw / 56)));
  let bars = "";
  points.forEach((p, i) => {
    const cx = f.m.l + band * i + band / 2;
    const x0 = cx - bw / 2;
    const top = f.y(p.y);
    const base = f.y(0);
    const h = base - top;
    const r = Math.min(4, h);
    const path = h > 0
      ? `M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${base}Z`
      : "";
    bars += `<g data-tip="${esc(tipFn(p))}">
      <rect x="${cx - band / 2}" y="${f.m.t}" width="${band}" height="${f.ih}" style="fill:transparent"/>
      ${path ? `<path d="${path}" style="fill:${color}"/>` : ""}
      ${p.y || i === n - 1 ? `<text class="value-label" x="${cx}" y="${top - 6}" text-anchor="middle">${p.y}</text>` : ""}
      ${i % labelEvery === 0 || i === n - 1 ? `<text class="tick" x="${cx}" y="${f.h - 8}" text-anchor="middle">${shortDate(p.date)}</text>` : ""}
    </g>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${f.w} ${f.h}" role="img">${f.grid}${bars}</svg>`;
}

function renderHistory() {
  $("history-count").textContent = plural(history.length, "retrato", "retratos");
  const pts = history.map((h) => ({ date: h.date, y: h.completion_pct, h }));
  lineChart($("completion-chart"), pts, {
    color: "var(--c-done)",
    yMax: 100,
    fmt: (v) => `${v}%`,
    tipFn: (p) => `<b>${dateLabel(p.date)}</b>${p.y}% concluído<br>${p.h.completed} de ${p.h.total} tarefas`,
  });
  columnChart($("overdue-chart"), history.map((h) => ({ date: h.date, y: h.overdue, h })), {
    color: "var(--c-late)",
    tipFn: (p) => `<b>${dateLabel(p.date)}</b>${plural(p.y, "tarefa atrasada", "tarefas atrasadas")}${p.h.blocked ? `<br>${plural(p.h.blocked, "bloqueada", "bloqueadas")}` : ""}`,
  });
}

// ================================================================ table + filters

const QUICK_LABEL = { open: "Em aberto", overdue: "Atrasadas", soon: "Vencem em 7 dias", later: "Vencem em 8–30 dias" };

function matchesQuick(t) {
  switch (filters.quick) {
    case "open": return !t.completed;
    case "overdue": return t.overdue;
    case "soon": return t.due_soon;
    case "later": { const n = daysFromToday(t.due_date); return !t.completed && n > 7 && n <= 30; }
    default: return true;
  }
}

function filteredTasks() {
  const q = filters.q.trim().toLocaleLowerCase("pt-BR");
  const rows = allTasks.filter(
    (t) =>
      matchesQuick(t) &&
      (!filters.status || t.normalized_status === filters.status) &&
      (!filters.priority || (t.priority || "Não definida") === filters.priority) &&
      (!filters.assignee || (t.assignee || "Sem responsável") === filters.assignee) &&
      (!filters.bucket || (t.bucket || "Sem categoria") === filters.bucket) &&
      (!q || [t.title, t.bucket, t.assignee, t.labels, t.notes, t.task_id].join(" ").toLocaleLowerCase("pt-BR").includes(q)),
  );
  const { key, dir } = sort;
  const val = (t) => {
    if (key === "priority") return priorityRank(t.priority);
    if (key === "normalized_status") return STATUS_ORDER.indexOf(t.normalized_status);
    if (key === "due_date") return t.due_date || "9999";
    return (t[key] || "").toLocaleLowerCase("pt-BR");
  };
  return rows.sort((a, b) => {
    if (key === "due_date" && a.completed !== b.completed) return a.completed ? 1 : -1;
    const va = val(a);
    const vb = val(b);
    const c = typeof va === "number" ? va - vb : va.localeCompare(vb, "pt-BR");
    return c * dir || a.title.localeCompare(b.title, "pt-BR");
  });
}

function renderChips() {
  const chips = [];
  if (filters.quick) chips.push(["quick", QUICK_LABEL[filters.quick]]);
  if (filters.status) chips.push(["status", `Status: ${filters.status}`]);
  if (filters.priority) chips.push(["priority", `Prioridade: ${filters.priority}`]);
  if (filters.assignee) chips.push(["assignee", `Responsável: ${filters.assignee}`]);
  if (filters.bucket) chips.push(["bucket", `Categoria: ${filters.bucket}`]);
  if (filters.q) chips.push(["q", `Busca: “${filters.q}”`]);
  $("active-chips").innerHTML = chips
    .map(([k, label]) => `<button class="chip" type="button" data-clear="${k}">${esc(label)}<span>×</span></button>`)
    .join("");
  document.querySelectorAll(".kpi").forEach((k) => {
    const active = filters.quick
      ? k.dataset.quick === filters.quick
      : !!filters.status && k.dataset.status === filters.status;
    k.classList.toggle("active", active);
  });
}

function renderTasks() {
  const rows = filteredTasks();
  const visible = rows.slice(0, shown);
  $("task-count").textContent = plural(rows.length, "registro", "registros");
  $("table-summary").textContent = `Exibindo ${visible.length} de ${rows.length} (total no plano: ${allTasks.length})`;
  $("show-more").hidden = rows.length <= shown;
  $("tasks-table").innerHTML = visible.length
    ? visible
        .map(
          (t) => `<tr data-task="${esc(t.task_id)}" tabindex="0">
            <td><div class="task-name" title="${esc(t.title)}">${esc(t.title)}</div>
                <div class="task-sub">${esc(t.labels || t.task_id || "")}</div></td>
            <td>${esc(t.bucket || "Sem categoria")}</td>
            <td>${esc(t.assignee || "Sem responsável")}</td>
            <td>${statusPill(t.normalized_status)}</td>
            <td>${dateCell(t)}</td>
            <td>${priorityBadge(t.priority)}</td>
          </tr>`,
        )
        .join("")
    : '<tr><td colspan="6"><div class="empty-state">Nenhuma atividade corresponde aos filtros.</div></td></tr>';
  document.querySelectorAll("th[data-sort]").forEach((th) => {
    th.classList.toggle("sorted", th.dataset.sort === sort.key);
    th.classList.toggle("desc", th.dataset.sort === sort.key && sort.dir === -1);
  });
  renderChips();
}

function syncControls() {
  $("search-input").value = filters.q;
  $("status-filter").value = filters.status;
  $("priority-filter").value = filters.priority;
  $("assignee-filter").value = filters.assignee;
  $("bucket-filter").value = filters.bucket;
}

function setFilter(patch, scroll = true) {
  Object.assign(filters, patch);
  shown = PAGE_SIZE;
  syncControls();
  renderTasks();
  if (scroll) $("tasks").scrollIntoView({ behavior: "smooth", block: "start" });
}

function fillOptions(id, values, label) {
  const el = $(id);
  const unique = [...new Set(values)].sort((a, b) =>
    id === "priority-filter" ? priorityRank(a) - priorityRank(b) : a.localeCompare(b, "pt-BR"));
  el.innerHTML = `<option value="">${label}</option>` + unique.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
}

// ================================================================ drawer

function openDrawer(taskId) {
  const t = allTasks.find((x) => x.task_id === taskId);
  if (!t) return;
  const row = (label, value) => (value ? `<dt>${label}</dt><dd>${value}</dd>` : "");
  const labels = (t.labels || "").split(/[;,]/).map((s) => s.trim()).filter(Boolean);
  $("drawer-body").innerHTML = `
    <div class="eyebrow">${esc(t.bucket || "Sem categoria")}</div>
    <h2 id="drawer-title">${esc(t.title)}</h2>
    <div class="drawer-pills">${statusPill(t.normalized_status)} ${priorityBadge(t.priority)}
      ${t.overdue ? '<span class="pill" style="color:var(--bad-ink)"><i style="background:var(--c-late)"></i>Atrasada</span>' : ""}</div>
    <dl>
      ${row("Responsável", esc(t.assignee || "Sem responsável"))}
      ${row("Prazo", `${dateLabel(t.due_date)}${!t.completed && t.due_date ? ` <span class="task-sub">(${relativeDue(t.due_date)})</span>` : ""}`)}
      ${row("Início", t.start_date && dateLabel(t.start_date))}
      ${row("Concluída em", t.completed_at && dateLabel(t.completed_at))}
      ${row("Concluída por", esc(t.completed_by))}
      ${row("Criada em", t.created_at && dateLabel(t.created_at))}
      ${row("Criada por", esc(t.created_by))}
      ${row("Recorrente", esc(t.is_recurring))}
      ${row("ID", `<span class="task-sub">${esc(t.task_id)}</span>`)}
    </dl>
    ${labels.length ? `<div class="block"><h3>Rótulos</h3>${labels.map((l) => `<span class="label-chip">${esc(l)}</span>`).join("")}</div>` : ""}
    ${t.description ? `<div class="block"><h3>Descrição</h3>${esc(t.description)}</div>` : ""}
    ${t.notes ? `<div class="block"><h3>Notas</h3>${esc(t.notes)}</div>` : ""}`;
  $("drawer").classList.add("open");
  $("drawer").setAttribute("aria-hidden", "false");
  $("drawer-backdrop").hidden = false;
  $("drawer-close").focus();
}

function closeDrawer() {
  $("drawer").classList.remove("open");
  $("drawer").setAttribute("aria-hidden", "true");
  $("drawer-backdrop").hidden = true;
}

// ================================================================ load

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

function renderAll() {
  renderSummary(dash);
  renderStatus();
  renderPriority();
  renderWorkload();
  renderBuckets();
  renderAgenda();
  renderHistory();
  renderTasks();
}

async function load() {
  try {
    [dash, history] = await Promise.all([fetchJson("/api/dashboard"), fetchJson("/api/history")]);
    allTasks = dash.tasks || [];
    const today = parseIso(dash.as_of);
    $("period-label").textContent = `Situação em ${today.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}`;
    const last = dash.imports?.[0];
    $("updated-label").textContent = last ? `Carga: ${new Date(last.imported_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : "—";
    $("data-source-label").textContent = dash.is_demo ? "Dados de demonstração" : "Dados importados";
    $("demo-banner").hidden = !dash.is_demo || sessionStorage.getItem("banner-dismissed") === "1";

    fillOptions("priority-filter", allTasks.map((t) => t.priority || "Não definida"), "Todas as prioridades");
    fillOptions("assignee-filter", allTasks.map((t) => t.assignee || "Sem responsável"), "Todos os responsáveis");
    fillOptions("bucket-filter", allTasks.map((t) => t.bucket || "Sem categoria"), "Todas as categorias");
    syncControls();
    renderAll();
  } catch (e) {
    console.error(e);
    toast("Não foi possível carregar o painel. Verifique se a API está em execução.");
  }
}

// ================================================================ import dialog

async function submitImport(e) {
  e.preventDefault();
  const file = $("file-input").files[0];
  if (!file) return;
  const btn = $("upload-submit");
  btn.disabled = true;
  btn.textContent = "Importando…";
  const box = $("upload-result");
  const form = new FormData();
  form.append("file", file);
  try {
    const response = await fetch("/api/import", { method: "POST", body: form });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || "Falha ao importar o arquivo.");
    const warnings = result.warnings || [];
    box.hidden = false;
    box.className = `upload-result ${warnings.length ? "warning" : "success"}`;
    box.innerHTML = `<strong>Pronto! ${result.rows_loaded} de ${result.rows_read} linhas carregadas.</strong>${
      warnings.length ? `<ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : " Nenhum aviso."}`;
    toast("Dados importados com sucesso.");
    Object.assign(filters, { quick: "", status: "", priority: "", assignee: "", bucket: "", q: "" });
    await load();
  } catch (err) {
    box.hidden = false;
    box.className = "upload-result error";
    box.textContent = err.message;
    toast("Falha na importação.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Importar dados";
  }
}

function setFile(file) {
  if (!file) return;
  const dt = new DataTransfer();
  dt.items.add(file);
  $("file-input").files = dt.files;
  $("file-label").textContent = file.name;
}

// ================================================================ wiring

function bindEvents() {
  // KPI help text doubles as tooltip.
  document.querySelectorAll(".kpi").forEach((k) => {
    k.dataset.tip = esc(k.dataset.help);
    k.addEventListener("click", () => {
      const { quick, status } = k.dataset;
      const isActive = k.classList.contains("active");
      setFilter(isActive || (!quick && !status)
        ? { quick: "", status: "" }
        : { quick: quick || "", status: status || "" });
    });
  });

  // Any element carrying a data-* filter (bars, legend rows, "ver todas") filters the table.
  document.addEventListener("click", (e) => {
    const task = e.target.closest("[data-task]");
    if (task) return openDrawer(task.dataset.task);
    const f = e.target.closest("[data-status], [data-priority], [data-assignee], [data-bucket], .agenda-more");
    if (f && !f.classList.contains("kpi")) {
      const d = f.dataset;
      if (d.status) setFilter({ status: d.status, quick: "" });
      else if (d.priority) setFilter({ priority: d.priority, quick: "open" });
      else if (d.assignee) setFilter({ assignee: d.assignee });
      else if (d.bucket) setFilter({ bucket: d.bucket });
      else if (d.quick) setFilter({ quick: d.quick, status: "" });
      return;
    }
    const chip = e.target.closest("[data-clear]");
    if (chip) setFilter({ [chip.dataset.clear]: "" }, false);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer();
    if (e.key === "Enter" && e.target.matches("tr[data-task]")) openDrawer(e.target.dataset.task);
  });

  $("search-input").addEventListener("input", (e) => setFilter({ q: e.target.value }, false));
  [["status-filter", "status"], ["priority-filter", "priority"], ["assignee-filter", "assignee"], ["bucket-filter", "bucket"]]
    .forEach(([id, key]) => $(id).addEventListener("change", (e) => setFilter({ [key]: e.target.value }, false)));
  $("clear-filters").addEventListener("click", () =>
    setFilter({ quick: "", status: "", priority: "", assignee: "", bucket: "", q: "" }, false));
  $("show-more").addEventListener("click", () => { shown += PAGE_SIZE; renderTasks(); });

  document.querySelectorAll("th[data-sort]").forEach((th) =>
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      sort = { key, dir: sort.key === key ? -sort.dir : 1 };
      renderTasks();
    }));

  $("drawer-close").addEventListener("click", closeDrawer);
  $("drawer-backdrop").addEventListener("click", closeDrawer);

  $("dismiss-banner").addEventListener("click", () => {
    $("demo-banner").hidden = true;
    sessionStorage.setItem("banner-dismissed", "1");
  });

  $("theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("theme", next);
    updateThemeLabel();
  });

  $("print-btn").addEventListener("click", () => window.print());

  // Import dialog + drag and drop
  $("import-open").addEventListener("click", () => {
    $("upload-result").hidden = true;
    $("import-dialog").showModal();
  });
  $("import-close").addEventListener("click", () => $("import-dialog").close());
  $("cancel-upload").addEventListener("click", () => $("import-dialog").close());
  $("file-input").addEventListener("change", () => {
    $("file-label").textContent = $("file-input").files[0]?.name || "Clique ou arraste o arquivo aqui";
  });
  $("upload-form").addEventListener("submit", submitImport);
  const zone = $("drop-zone");
  ["dragenter", "dragover"].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add("dragging"); }));
  ["dragleave", "drop"].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove("dragging"); }));
  zone.addEventListener("drop", (e) => setFile(e.dataTransfer.files[0]));

  // Charts are sized to their container: redraw on resize.
  let resizeTimer;
  addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => dash && renderHistory(), 150);
  });

  // Highlight the sidebar link of the last section whose top has passed 35% of the viewport.
  const links = [...document.querySelectorAll(".nav-item")];
  const sections = links.map((l) => document.querySelector(l.getAttribute("href")));
  const markActive = () => {
    let current = 0;
    sections.forEach((sec, i) => { if (sec && sec.getBoundingClientRect().top < innerHeight * 0.35) current = i; });
    if (innerHeight + scrollY >= document.body.scrollHeight - 4) current = sections.length - 1;
    links.forEach((l, i) => l.classList.toggle("active", i === current));
  };
  addEventListener("scroll", markActive, { passive: true });
  markActive();
}

function updateThemeLabel() {
  $("theme-label").textContent = document.documentElement.dataset.theme === "dark" ? "Tema claro" : "Tema escuro";
}

bindEvents();
updateThemeLabel();
load();
