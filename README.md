# Devices Móveis — Piloto de dashboard executivo

Aplicação demonstrativa com API em **Python + FastAPI + SQLite** e interface em **React + TypeScript** (Vite). A base inicial contém somente dados sintéticos, sem informações reais da empresa.

## O que o piloto faz

- Mostra KPIs de tarefas, conclusão, atrasos, itens bloqueados e prazos próximos.
- Lista tarefas com busca e filtros por status, prioridade e responsável.
- Importa a exportação padrão do Planner em Excel.
- Mantém um retrato semanal da base para comparação histórica.
- Permite exportar a visão atual para CSV.
- Exibe o histórico das importações e alertas de qualidade.

## Requisitos

- Python 3.11 ou superior recomendado.
- Windows, macOS ou Linux.

## Executar localmente

No terminal, entre na pasta do projeto e execute:

```bash
python -m venv .venv
```

Windows:
```powershell
.venv\Scripts\Activate.ps1
```

macOS/Linux:
```bash
source .venv/bin/activate
```

Instale as dependências e inicie:
```bash
pip install -r requirements.txt
uvicorn app:app --reload
```

Abra `http://127.0.0.1:8000`.

Na primeira execução, o app cria `data/devices_projects.db` com dez tarefas sintéticas de demonstração. Os dados são apenas ilustrativos.

## O que tem na tela

- **Destaque principal**: uma frase-resumo do plano, anel de progresso animado e selo de **Saúde do plano** (No caminho / Atenção / Crítico).
- **Resumo automático**: frases geradas a partir dos números (tendência, atrasos, bloqueios, quem está sobrecarregado).
- **Indicadores com comparação**: cada card mostra a variação contra o retrato anterior (▲/▼) e um minigráfico da tendência. Clicar filtra a lista.
- **Andamento, prioridades, carga por responsável e conclusão por categoria**: barras clicáveis que filtram a lista.
- **Linha do tempo (Gantt)**: cada tarefa do início ao prazo, agrupada por bucket, com a linha de hoje e o atraso destacado.
- **Agenda de prazos**: atrasadas, próximos 7 dias e de 8 a 30 dias.
- **Evolução**: taxa de conclusão e atrasos por retrato salvo.
- **Atividades** em **Lista** (busca, filtros, ordenação) ou **Quadro** (Kanban por status), com painel de detalhes ao clicar.
- **Tema claro/escuro** (botão na barra lateral ou `?theme=dark` na URL), versão para imprimir/PDF e atalho <kbd>/</kbd> para buscar.

A base de demonstração tem 18 tarefas fictícias e 6 semanas de histórico, reconstruído a partir das datas das próprias tarefas. Tudo isso é apagado na primeira importação real.

## Compartilhar com quem não tem acesso ao app

O botão **Exportar relatório** baixa um único arquivo `.html` com a página inteira e os dados do momento embutidos (CSS, JavaScript e dados no mesmo arquivo, sem nada externo). Envie por e-mail ou Teams: abre com dois cliques em qualquer navegador, sem servidor nem instalação. Gráficos, filtros, linha do tempo, Kanban e detalhes funcionam; importar e exportar CSV ficam ocultos. Também dá para usar **Imprimir / PDF** dentro do relatório.

É uma fotografia: gere um novo arquivo a cada atualização. Trate o arquivo como o próprio plano — quem o recebe vê todas as tarefas.

## Importar o Excel do Planner

1. Exporte o plano do Planner para Excel.
2. Na aplicação, clique em **Importar Excel do Planner**.
3. Selecione o arquivo `.xlsx`.
4. Confira a mensagem de importação e os avisos de qualidade.

A aplicação tenta ler a aba `Tarefas` (ou `Tasks`); se ela não existir, usa `Dados Consolidados`, ou a primeira aba disponível. A coluna `Nome da tarefa` é obrigatória. Os cabeçalhos são reconhecidos sem diferenciar maiúsculas, em português e inglês: por exemplo, o status vem de `Progresso` ou `Status`, e a categoria de `Nome do Bucket`, `Bucket` ou `Categoria`. A lista completa está em `COLUMN_ALIASES`, em `app.py`.

Se a coluna `Identificação da tarefa` estiver ausente, vazia ou mascarada (valores repetidos), são gerados IDs de contingência a partir de título, criador, data de criação e bucket. Nesse caso, renomear uma tarefa faz com que ela apareça como nova no histórico.

**Atenção:** cada importação substitui a tabela de estado atual porque o arquivo é tratado como exportação completa de um plano. O histórico dos retratos anteriores permanece. Na primeira importação real, os dados e o histórico de demonstração são apagados. Antes de importar vários planos para a mesma instância, é necessário incluir um identificador de plano no modelo.

## Regras de negócio do piloto

- Uma tarefa é considerada concluída quando o status indica conclusão ou há data de conclusão registrada.
- Uma tarefa está atrasada quando não está concluída e a `Data de conclusão` (prazo no export) é anterior à data de referência.
- O Planner não tem status “Bloqueado”. Uma tarefa não concluída é considerada bloqueada quando o status **ou os rótulos** contêm “bloqueado” ou “impedido”. Combine com a equipe o uso de um rótulo `Bloqueado`.
- As prioridades seguem a escala do Planner: Urgente, Importante, Média e Baixa. “Alta” é tratada como Importante.
- A taxa de conclusão é tarefas concluídas / total de tarefas importadas.
- Itens “Em risco” não são inferidos; o piloto destaca atrasos, bloqueios e vencimentos nos próximos sete dias.

Confirme os significados dos campos e os status reais antes de usar indicadores em uma apresentação executiva. Se o campo `Data de conclusão` tiver significado diferente no seu export, ajuste o mapeamento.

## Interface (React + TypeScript)

O código da interface fica em `frontend/`. A versão já compilada fica em `web/` e é servida pelo FastAPI — por isso **não é preciso Node.js só para rodar o app**.

Para mudar a interface (requer Node.js 20+):

```bash
cd frontend
npm install
npm run dev     # abre em http://localhost:5173 com recarga instantânea (deixe o uvicorn rodando na porta 8010)
npm run build   # gera a pasta web/ que o FastAPI serve
```

Organização:

- `src/lib/` — regras puras (estatísticas, datas, linha do tempo), sem React, fáceis de testar.
- `src/components/` — uma seção da tela por arquivo.
- `src/styles.css` — tema claro/escuro em variáveis CSS. Para mudar a cor da marca, altere `--accent*` e `--brand-*`.

## Testes

```bash
pip install -r requirements-dev.txt
pytest                       # API e regras de negócio em Python

cd frontend && npm test      # regras da interface (resumo, deltas, filtros, linha do tempo)
```

Os testes Python cobrem as regras de negócio (status, prioridade, atraso, datas, mapeamento de colunas) e a API (importação, migração do banco, histórico e exportação CSV). Cada teste usa um banco SQLite temporário.

## Arquitetura

```text
Planner Excel -> FastAPI import endpoint -> validação/normalização -> SQLite
                                                       |-> dashboard React
                                                       |-> CSV para Power BI
                                                       |-> snapshots semanais
```

## Próximas evoluções sugeridas

1. Validar o piloto com uma exportação sanitizada.
2. Formalizar dicionário de dados, status, prioridades e política de rótulos.
3. Acrescentar dimensão `plan_id` caso existam vários planos.
4. Implementar agendamento semanal e autenticação corporativa.
5. Avaliar Microsoft Graph API e atualização agendada do Power BI.
6. Trocar SQLite por SQL Server/PostgreSQL se a aplicação for compartilhada em produção.

## Segurança

Este projeto é um protótipo local, sem autenticação nem autorização. Não o publique em uma rede corporativa nem importe dados confidenciais até integrar autenticação, controle de acesso, gestão de segredos, logs e hospedagem aprovados pela empresa.
