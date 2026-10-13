# Devices Móveis — Piloto de dashboard executivo

Aplicação demonstrativa em **Python + FastAPI + SQLite**, com interface web em HTML/CSS/JavaScript. A base inicial contém somente dados sintéticos, sem informações reais da empresa.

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

## Importar o Excel do Planner

1. Exporte o plano do Planner para Excel.
2. Na aplicação, clique em **Importar Excel do Planner**.
3. Selecione o arquivo `.xlsx`.
4. Confira a mensagem de importação e os avisos de qualidade.

A aplicação tenta ler a aba `Tarefas`; se ela não existir, usa `Dados Consolidados`, ou a primeira aba disponível. A coluna `Nome da tarefa` é obrigatória. Os campos opcionais são mapeados conforme os cabeçalhos padrão vistos no mock.

**Atenção:** cada importação substitui a tabela de estado atual porque o arquivo é tratado como exportação completa de um plano. O histórico das fotografias anteriores permanece. Antes de importar vários planos para a mesma instância, é necessário incluir um identificador de plano no modelo.

## Regras de negócio do piloto

- Uma tarefa é considerada concluída quando o status indica conclusão ou há data de conclusão registrada.
- Uma tarefa está atrasada quando não está concluída e a `Data de conclusão` (prazo no export) é anterior à data de referência.
- “Bloqueado” é reconhecido se o status contém termos como “bloqueado” ou “impedido”.
- A taxa de conclusão é tarefas concluídas / total de tarefas importadas.
- Itens “Em risco” não são inferidos; o piloto destaca atrasos, bloqueios e vencimentos nos próximos sete dias.

Confirme os significados dos campos e os status reais antes de usar indicadores em uma apresentação executiva. Se o campo `Data de conclusão` tiver significado diferente no seu export, ajuste o mapeamento.

## Arquitetura

```text
Planner Excel -> FastAPI import endpoint -> validação/normalização -> SQLite
                                                       |-> dashboard web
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
