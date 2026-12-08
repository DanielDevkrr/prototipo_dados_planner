import { Card, CardHead } from "./ui";

const ITEMS = [
  ["De onde vêm os dados?", "Da exportação do Microsoft Planner em Excel (menu do plano → Exportar plano para Excel). Cada importação substitui a lista atual e salva um retrato do dia para o gráfico de evolução."],
  ["O que conta como “atrasada”?", "Uma tarefa não concluída cuja Data de conclusão (o prazo, no Planner) é anterior a hoje. Tarefas sem prazo nunca contam como atrasadas."],
  ["E “bloqueada”?", "O Planner não tem esse status. Por isso usamos o rótulo: se a tarefa tem um rótulo com “Bloqueado” ou “Impedido”, ela aparece como bloqueada. Combine esse rótulo com a equipe."],
  ["Como é a taxa de conclusão?", "Tarefas concluídas ÷ total de tarefas importadas. Ela sobe quando tarefas são concluídas e pode cair quando entram tarefas novas no plano."],
  ["O que são as setas nos indicadores?", "A diferença em relação ao retrato anterior (normalmente a semana passada). Verde é boa notícia, vermelho pede atenção — a seta e o número sempre acompanham a cor."],
  ["Como ler a linha do tempo?", "Cada barra vai da data de início ao prazo. A linha roxa é hoje. Um trecho vermelho depois da barra mostra há quanto tempo a tarefa está atrasada."],
  ["O que é a “Saúde do plano”?", "Um sinal rápido: No caminho, Atenção ou Crítico, conforme a proporção de atrasos e a quantidade de bloqueios. Passe o mouse sobre o selo para ver a regra exata."],
  ["Posso levar os números para o Power BI?", "Sim: Exportar CSV gera um arquivo separado por ponto e vírgula, já com as colunas calculadas (concluída, atrasada, vence em breve)."],
] as const;

export function Help() {
  return (
    <Card id="help" className="help">
      <CardHead title="Como ler este painel" subtitle="Um guia rápido dos termos e das regras usadas nos cálculos" />
      <div className="help-grid">
        {ITEMS.map(([q, a], i) => (
          <details key={q} open={i === 0}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
      <p className="hint">Atalhos: <kbd>/</kbd> busca uma atividade · <kbd>Esc</kbd> fecha janelas.</p>
    </Card>
  );
}
