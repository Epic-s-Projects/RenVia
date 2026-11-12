# Carga de demonstração (11/2026)

Preenche com dados **simulados** o intervalo que o histórico de 30 dias deixou em aberto (de
2026-11-02 18:45Z até o momento da carga) nas lixeiras **REN-002 a REN-015**, para que o dashboard, os
gráficos, os alertas, as coletas e a fila de prioridades apareçam com dados.

Não é uma ferramenta de produção nem um mecanismo novo: é um procedimento temporário que **reaproveita** o
simulador e os caminhos oficiais do Laravel.

## O que ela faz e o que nunca faz

| Faz | Nunca faz |
|---|---|
| Envia **só distância bruta** pelo `Emissor` do simulador a `POST /api/v1/telemetria`, com os tokens que já existiam | Escreve `ocupacao_pct`, alertas ou coletas por SQL |
| Deixa o Laravel calcular a ocupação e a máquina de estados abrir e fechar os alertas (histerese, N = 3) | Toca na REN-001 (ESP32 real), em dispositivo, coordenada, conta, token ou schema |
| Registra as coletas pelo serviço oficial `ColetaService::registrarManual`, entre os lotes, no instante certo | Apaga ou altera leitura existente |
| Mostra o plano e **prevê os alertas** antes de enviar (sem `--executar` não grava nada) | Cria rota, desliga autenticação ou valida de outro jeito |

REN-016 fica de fora de propósito (a instalação dela foi refeita à mão em 11/11) e REN-017 a REN-020 ficam
como estão (continuam offline, com a última leitura em 2026-11-02): servem de contraste online × offline.

## Como rodar

```bash
cd simulador
python demonstracao/carga_demo.py                  # só PLANEJA: leituras por lixeira e alertas previstos
python demonstracao/carga_demo.py --executar       # envia (precisa da API no ar, ver config.toml)
```

Opções: `--banco` e `--url` (para ensaiar num clone), `--estado` (outro diretório de estado), `--lixeiras`,
`--semente` (ruído do sensor simulado; o padrão `4` foi escolhido por planejamento), `--concorrencia`.

**Ensaio sem risco:** clone o banco (`createdb` + `pg_dump | psql`), suba a API apontando para ele e rode com
`DB_DATABASE=<clone> python demonstracao/carga_demo.py --executar --banco <clone> --url <api do clone> --estado <pasta de estado própria>`.
O auxiliar PHP recusa qualquer banco diferente de `--banco`.

## Repetir sem duplicar

- Na primeira execução a **âncora de tempo** (o "agora" da carga) e a semente ficam em
  `simulador/estado/demo-carga-2026-11.json` (fora do Git). Uma nova execução reaproveita os dois: mesma curva,
  mesmos instantes.
- O simulador registra o que a API confirmou (cobertura em `estado/SIM-0xx.json`) e só envia o que falta.
  Rodar de novo com a carga completa não envia nada.
- Antes de enviar, o script confere no banco (somente leitura) que cada lixeira ainda termina em
  2026-11-02 18:45Z ou, numa retomada, que o que existe vem desta carga. Se a carga já foi feita e o estado foi
  apagado, ele **aborta** em vez de duplicar.
- Coletas: o serviço deduplica numa janela de 60 s e o estado guarda as registradas.
- **Não use** `renvia:limpar-simulados` nem `resetar-estado` para "refazer": veja a seção abaixo.

## Como identificar o que a carga gerou

| O quê | Como |
|---|---|
| Leituras | `leituras.medido_em > '2026-11-02 18:45:30+00'` nas lixeiras REN-002..015 (tudo dispositivo `simulado`). A campanha tem `boot_count` próprio (lista no estado) |
| Alertas | `alertas.aberto_em > '2026-11-02 18:45:30+00'` |
| Coletas | tabela `coletas` inteira (não existiam antes); lista com id e instante em `estado/demo-carga-2026-11.json` |

A tabela `coletas` **não tem coluna de observação**: a marca de "demonstração" é a própria lixeira (simulada, com o
selo SIMULADO na tela). As coletas são atribuídas ao operador de demonstração já existente
(`operador@renvia.invalid`) porque a origem `manual` exige um autor. **Não são serviços físicos.**

## Desfazer

Não há reversão automática. O backup anterior à carga (`pg_dump -Fc`, fora do repositório) é o ponto de volta
completo; restaurar apaga **tudo** o que foi feito depois dele no banco. Uma reversão seletiva exigiria apagar
leituras, alertas e coletas desta carga, respeitando as FKs `RESTRICT` (`alertas.leitura_abertura_id`,
`alertas` antes de `leituras`); proponha o plano e confirme antes, em vez de improvisar com `DELETE`.
