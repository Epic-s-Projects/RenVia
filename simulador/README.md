# Simulador de dispositivos do RenVia

Gera leituras **sintéticas** de lixeiras e as envia pela **mesma API HTTP** que o ESP32 usará
(`docs/api/contrato-telemetria.md`). Serve para desenvolver o dashboard e analisar estratégias de coleta
sem depender do hardware.

O simulador **não pode**, e não faz:

- acessar o PostgreSQL;
- calcular `ocupacao_pct` ou `peso_kg` (são derivados do backend; o simulador envia só dado bruto);
- contornar a autenticação nem usar rota ou formato diferente dos do ESP32.

O que ele gera continua separado das medições físicas: todo dado simulado vem de um dispositivo com
`dispositivos.tipo = 'simulado'`, e a REN-001 (ESP32-001, real) nunca é tocada.

## Requisitos

Python **3.11 ou mais novo** (testado na 3.14). **Sem dependências**: só biblioteca padrão. Não há venv nem
`requirements.txt`. (Na máquina de referência `requests` existe só na 3.13, e `python` é a 3.14; sem
dependência externa o resultado não depende de qual interpretador for chamado.)

## Passo a passo

```bash
# 1. No backend: criar lixeira(s) e dispositivo(s) simulados e as credenciais (uma vez).
cd backend
php artisan renvia:provisionar-simulados --ate=2        # só REN-002/SIM-002. Depois: --ate=6, 11, 20

# 2. No simulador: copiar a configuração e conferir.
cd ../simulador
cp config.exemplo.toml config.toml
python -m renvia_sim verificar --dispositivos SIM-002

# 3. API no ar (outro terminal): cd backend && php artisan serve

# 4. Gerar dados.
python -m renvia_sim continuo --dispositivos SIM-002 --intervalo 20 --ciclos 3   # demonstração
python -m renvia_sim historico --dispositivos SIM-002 --dias 7
python -m renvia_sim historico --todos --dias 30
python -m renvia_sim continuo --todos                                             # tempo real, até Ctrl-C
```

`--sem-enviar` gera e mostra sem usar a rede nem gravar estado. Códigos de saída: `0` ok, `1` configuração,
`2` leitura rejeitada pela API (bug do simulador), `3` falha de envio ou credencial.

Testes (sem rede externa, sem banco): `python -m unittest discover -s tests -t .`

## Estrutura

```
simulador/
├── config.exemplo.toml    versionado; copie para config.toml (ignorado pelo Git)
├── renvia_sim/
│   ├── __main__.py        linha de comando
│   ├── config.py          lê config.toml
│   ├── credenciais.py     lê o JSON gerado pelo Laravel; recusa tipo != 'simulado'
│   ├── perfis.py          corredor, sala_aula, refeitorio: tabelas de números
│   ├── mundo.py           nível da lixeira em cada instante (função pura)
│   ├── sensor.py          amostras, mediana, desvio, rssi
│   ├── estado.py          boot_count, campanhas, cobertura, trava de processo
│   ├── cliente_api.py     HTTP (urllib), tempo de cada requisição
│   └── emissor.py         lotes, ritmo, 429, retentativas, interpretação das respostas
└── tests/                 unittest; o emissor roda contra uma API falsa com idempotência
```

Credenciais, estado e configuração ficam **fora do Git** (`.gitignore` desta pasta). Os tokens vêm de
`backend/storage/app/private/simulador-credenciais.json`, que o simulador só lê.

## Como os dados são gerados

O **nível** da lixeira, `f(t)` (fração do volume preenchida, de 0 a 1), é uma função pura de
`(semente, perfil, geometria, início da instalação, t)`: a cada minuto sorteia depósitos (Poisson) e, nas
**rondas** agendadas por perfil, esvazia a lixeira (10 % das rondas são puladas, então ela às vezes passa de 90 %).
Mesma entrada, mesma série: histórico e tempo real são contínuos e uma retomada regenera os mesmos valores.

O sensor trabalha em **distância**, como o HC-SR04: vazia = `altura_util_mm`, cheia = `zona_morta_mm`.

```
distancia = altura_util − f × (altura_util − zona_morta)        # 40 % cheia, 260/20 mm → 164 mm
```

Cada ciclo tira 5 amostras com ruído, envia a mediana, `distancia_desvio_mm` e `leituras_rejeitadas`,
com falhas ocasionais de amostra e de sensor. Todos os números (taxas, ruído, rondas) são **palpites
iniciais**, para serem ajustados olhando os dados; não vêm de medição real, e o comportamento do firmware
é uma hipótese até ele existir.

## Campanhas: por que nada é descartado em silêncio

A chave de idempotência do banco é `(instalacao_id, boot_count, sequencia)`. Se uma chave for reaproveitada para
**outro instante**, a API responde `200 duplicada` e **descarta a leitura nova** sem erro nenhum
(contrato §8, regra 4). O simulador impede isso por construção (`renvia_sim/estado.py` explica por inteiro):

- **Campanha** = `(dispositivo, boot_count, instante_inicial, intervalo_s)`. Dentro dela
  `sequencia = (instante − instante_inicial) / intervalo_s`: mesma chave, mesmo instante.
- **Cada campanha tem `boot_count` próprio**, que nunca é reutilizado. Ele é `max(último + 1, segundos desde
  2026-01-01)`: cresce com o relógio **mesmo se o arquivo de estado for apagado**. (O ESP32 real conta de 1 a cada
  boot; aqui um contador pequeno seria uma armadilha.) É gravado antes do primeiro envio.
- **Cobertura:** o que a API já confirmou fica registrado, e o simulador só gera os instantes que faltam.
  `historico --dias 30` seguido de `--dias 60` envia só os 30 dias que faltam. O banco não tem unicidade em
  `(instalacao_id, medido_em)`, então isto é o que evita duplicar o período sobreposto.
- **Retomada:** uma campanha interrompida continua **a mesma** (mesmo `boot_count`) se a grade for a mesma. Antes de
  cada envio o lote é registrado como "em voo"; se o processo cair sem saber se a API gravou, o próximo início
  reenvia exatamente aquele lote, com as mesmas chaves (a `duplicada` que voltar é esperada).
- Cada execução de `continuo` é um boot novo, como um reset do ESP32.
- Uma **trava** (`estado/simulador.lock`) impede dois simuladores ao mesmo tempo. Se o simulador cair sem limpá-la,
  a mensagem diz qual arquivo apagar.

**Limite conhecido:** se o estado local for perdido, o simulador não sabe o que já foi enviado e repete o período com
chaves novas. Nada é perdido, mas o período fica **duplicado** no banco. Corrija com
`php artisan renvia:limpar-simulados --confirmar` e `python -m renvia_sim resetar-estado --confirmar`.

## Limpar e refazer

```bash
cd backend
php artisan renvia:limpar-simulados                    # mostra o que seria apagado
php artisan renvia:limpar-simulados --confirmar        # apaga SÓ leituras de dispositivos simulados
cd ../simulador
python -m renvia_sim resetar-estado --todos --confirmar
```

O comando só roda em ambiente local, recusa qualquer dispositivo que não seja `simulado`, confere quem referencia
leituras antes de apagar (`alertas.leitura_abertura_id`; use `--incluir-alertas` para apagar também os alertas
abertos por essas leituras) e não usa `CASCADE`. Pare o simulador antes de limpar.

### Regenerar o histórico com alertas

Desde a Etapa 17 os alertas de nível nascem na ingestão (`CLAUDE.md` §12.1), e uma leitura só avalia alertas se o
`medido_em` dela for posterior ao maior `medido_em` já gravado da lixeira (contrato §5.4, regra "c").

A regeneração incremental (`--dias 1 → 2 → 7 → 30`) pode produzir um histórico de alertas incompleto ou
cronologicamente inconsistente, porque as campanhas posteriores inserem leituras anteriores à fronteira temporal
já processada, e essas leituras não são avaliadas para novas transições.

Procedimento correto:

1. `php artisan renvia:limpar-simulados --confirmar`, com `--incluir-alertas` a partir da segunda vez. Depois que
   existem alertas, a FK `RESTRICT` de `alertas.leitura_abertura_id` impede apagar as leituras que os abriram, e o
   comando recusa sem apagar nada.
2. `python -m renvia_sim resetar-estado --todos --confirmar`. Sem isso, o simulador acha que o período já está
   coberto e não envia nada.
3. `python -m renvia_sim historico --todos --dias 30`, numa passada cronológica única. Cada dispositivo envia do
   dia mais antigo para o mais recente, então toda leitura chega depois da fronteira e é avaliada.
4. Conferir os alertas: `cd backend`, depois `php scripts/alertas/exportar_leituras_alertas.php` e
   `python scripts/alertas/reconstruir_alertas.py` (acrescente `--log historico.log` se a saída do `historico` foi
   redirecionada para um arquivo, para relatar os lotes com timeout). A reconstrução recalcula os episódios a partir das
   leituras gravadas e compara com `alertas`; termina com código 0 se forem idênticos. Detalhes, e o que ela **não**
   prova, no cabeçalho de `backend/scripts/alertas/reconstruir_alertas.py`.

## Timeouts, retentativas e idempotência

Esta seção registra o que apareceu na regeneração do histórico de 30 dias (2026-11-02, `historico --todos --dias 30`,
19 dispositivos) e como interpretar o resumo do simulador.

### O que aconteceu

O `php artisan serve` é de processo único e atendia 19 dispositivos (`concorrencia = 3`, `timeout_s = 10`). A latência
das requisições que responderam foi de 2,0 s em média, 3,7 s no p95 e 9,8 s no máximo, contra o timeout de 10 s.
Onze requisições estouraram o timeout: **uma por dispositivo**, em SIM-002 a SIM-011 (no 2º lote, `sequencia 50..99`) e em
SIM-016 (no 1º lote, `sequencia 0..49`). O que se observou foi isto:

```
cliente envia → servidor persiste a requisição → resposta não chega a tempo
              → cliente retenta, com as mesmas chaves → API responde "duplicada"
```

Em todos os 11 casos a retentativa voltou com `aceitas=0` e `duplicadas=N` (de 48 a 50 itens): o lote já estava gravado,
e o simulador só não recebeu a resposta. É por isso que o resumo final mostra 48 a 50 `duplicadas` nesses dispositivos
numa execução que partiu de um banco limpo.

**Leitura correta:** nesta execução, as duplicatas foram associadas aos timeouts. Os mesmos 11 dispositivos tiveram timeout e
lote duplicado, e não houve outro aviso no log. Isso descreve esta execução; não significa que toda `duplicada`
resulte de timeout (um reenvio deliberado, uma retomada de lote em voo ou outra falha de rede também produzem uma).
`duplicadas > 0` após um `historico` não é erro, e sim a idempotência do contrato §8 funcionando.

É o primeiro caso registrado em que o reenvio idempotente foi exercitado **sem ter sido provocado de propósito**, em
condições parecidas com as de uma conexão instável do ESP32 (a resposta se perde, o cliente reenvia). Ressalva: é um
reenvio dentro da mesma execução, não uma fila guardada durante uma queda de Wi-Fi; o que se comprova é o mecanismo
comum aos dois (reenviar com as mesmas chaves).

### Duas verificações, com finalidades diferentes

Depois de uma campanha com retentativas, convém rodar as duas. Nesta execução as duas deram **0**.

| Verificação | O que garante | Consulta (resultado esperado: 0) |
|---|---|---|
| **Chave de idempotência** `(instalacao_id, boot_count, sequencia)` | É a garantia real do contrato §8: o mesmo envio nunca vira duas linhas. O banco a impõe (`uq_leituras_idempotencia`), então a consulta confirma o que a constraint já exige. | `SELECT count(*) FROM (SELECT 1 FROM leituras GROUP BY instalacao_id, boot_count, sequencia HAVING count(*) > 1) x;` |
| **Sobreposição temporal** `(instalacao_id, medido_em)` | Verificação **complementar**, não é a chave. Pega o que a chave não pega: o mesmo instante gravado duas vezes com outro `boot_count` (o período repetido que a seção "Campanhas" descreve). O banco **não** tem unicidade aqui. | `SELECT count(*) FROM (SELECT 1 FROM leituras GROUP BY instalacao_id, medido_em HAVING count(*) > 1) x;` |

A primeira pode passar com a segunda falhando (período repetido com outro `boot_count`); é essa combinação que a
segunda existe para detectar.

### Os alertas do lote com timeout

"Leitura sem alerta" **não** é sintoma de falha: com debounce N = 3 a esmagadora maioria das leituras não gera alerta
(54.450 leituras produziram 244 episódios). O sintoma é **transição esperada sem registro correspondente**.

Como o log traz o intervalo de `sequencia` de cada lote e o banco tem a série completa, foi possível reconstruir:

1. a partir das leituras gravadas, em ordem de `medido_em`, por lixeira, aplicou-se a regra de `CLAUDE.md` §12.1
   (histerese, N = 3 para abrir e para fechar) e obtiveram-se os episódios esperados;
2. comparou-se com os `alertas` persistidos nos quatro campos que definem um episódio (`aberto_em`, `resolvido_em`,
   `valor_disparo`, `leitura_abertura_id`).

Resultado: **244 episódios esperados, 244 persistidos, os 244 idênticos; 0 transições sem registro e 0 registros sem
transição.** Os 11 intervalos afetados pelos timeouts (2026-10-03/04, de 7h30 a 19h45 UTC em 10 deles e de 19h00 a 7h15 no
de SIM-016) **não continham nenhuma transição**; em SIM-005 e SIM-009 há episódios que atravessam o intervalo (abertos antes,
fechados depois) e estão corretos.

Limites desta verificação: a regra foi reimplementada a partir do documento, em Python
(`backend/scripts/alertas/reconstruir_alertas.py`, ver o passo 4 da seção "Regenerar o histórico com alertas"); ela confere
a implementação contra a especificação, mas não é um oráculo independente da especificação. O script cobriu a campanha
inteira, não só o intervalo afetado.

### Como evitar os timeouts

- No `config.toml`, reduzir `concorrencia` (1 ou 2) e/ou aumentar `timeout_s` é o que está ao alcance do simulador.
- Para o servidor, `PHP_CLI_SERVER_WORKERS=N php artisan serve` põe vários processos para atender, e é uma alternativa de
  desenvolvimento. **Não é suportado no Windows**, então nesta máquina de referência não é opção; só vale para quem
  rodar o servidor fora do Windows. Não foi testado aqui.
- O resultado dos dados não depende disso: com ou sem timeouts a idempotência produz o mesmo banco.

## Notas e desvios registrados

- **Coordenadas (decisão D4).** As lixeiras simuladas ficam numa grade de 0,0005° ao redor de `0,0`, o ponto
  sentinela da REN-001. Isso as marca como fictícias, mas o mapa do dashboard mostrará pontos no Atlântico e uma
  otimização de rotas não terá geografia. Lixeiras simuladas são fictícias, então coordenadas plausíveis não
  enganariam ninguém: a distinção real/simulada vem de `dispositivos.tipo`. Se isso atrapalhar, trocar depois é um
  `UPDATE` em `lixeiras.latitude/longitude`.
- **`erro_sensor` (decisão D13).** O contrato §13.3 pede eventos `erro_sensor` nas falhas de sensor. Como
  `POST /api/v1/eventos` ainda não existe, o simulador só omite a leitura e deixa um buraco na `sequencia`
  (como o firmware, contrato §12.2). **É um desvio temporário do contrato.** O endpoint passou a existir na
  Etapa 20, mas o simulador ainda **não** foi alterado para enviar `erro_sensor` nem `boot`: pendência registrada.
- **Histórico e `recebido_em`.** O histórico é gravado de uma vez, então o `recebido_em` de todas as linhas é o
  instante do envio, semanas depois do `medido_em`. Séries temporais devem usar `medido_em`.
- **Online/offline.** Depois de um histórico o dispositivo aparece online por um tempo mesmo sem o simulador rodando
  (`ultimo_contato_em` é "agora"). Para demonstrações, deixe o `continuo` ligado.
- **Limite da API:** 10 requisições por minuto por dispositivo, **compartilhadas entre todas as rotas** do
  dispositivo. Teste manual com `curl` do mesmo dispositivo consome o balde do simulador. O simulador espera pelo
  `Retry-After` do 429 e reenvia o mesmo lote.
- **Não implementado:** arquivo de "verdade" do modelo (nível real de cada leitura), perda de Wi-Fi com
  store-and-forward em tempo real e eventos.

## Pendência para etapa futura: coleta fixa × coleta por demanda

**Não faz parte da Etapa 16; será etapa própria e posterior.**

O modelo inclui rondas de coleta agendadas (perfis, `rondas`), então **as leituras gravadas no banco já contêm uma
política de coleta embutida** (a de coleta fixa). A comparação "coleta fixa × coleta por demanda" **não pode ser
feita a partir desses dados**: sob outra política os instantes de coleta mudam e, com eles, toda a série de níveis
seguinte.

A comparação precisa aplicar as duas políticas à **mesma sequência de depósitos** (a demanda gerada por `mundo.py`),
com semente fixa para ser reproduzível e **sem passar pela API**. O arquivo de "verdade" (`saida/verdade_*.csv`,
hoje não implementado) é a ponte para isso.

## Pendência para etapa futura: limiar da coleta inferida (`coletas.origem = 'inferida'`)

**Só registro; nada implementado.** O contrato prevê coletas inferidas por queda brusca de ocupação. O ruído
medido no simulador (F2, SIM-002) condiciona o limiar:

- **Ruído por leitura:** σ ≈ 2,6 p.p. (2,55 medido na madrugada, quando quase nada é depositado; teoria
  √(6² + 3²/5) / 240 mm ≈ 2,6). A diferença entre duas leituras consecutivas tem σ ≈ 3,7 p.p. (√2 × 2,6).
  Num histórico de 1 dia (99 intervalos) apareceu uma queda de 10 p.p. sem ronda: um limiar de 10 p.p. está a
  ~3,8σ do ruído **de uma leitura** e a ~2,7σ do ruído **da diferença**, que é o que uma queda entre duas
  leituras compara. Em 20 lixeiras × 30 dias isso geraria dezenas de coletas fantasma, e cada uma zera o ciclo
  de enchimento, corrompendo a análise de políticas.
- **Só subir o limiar não basta.** No histórico de 7 dias (673 leituras) houve 3 picos de eco isolados
  (`P_OUTLIER`), de 19 a 35 p.p. e **de uma leitura só** (ex.: 20 → 55 → 21, 26 → 7 → 22, 43 → 13 → 45). O banco
  confirma contra o nível verdadeiro do modelo: ele só tem as 2 quedas das rondas. Um limiar de 20–25 p.p. com
  critério de uma leitura ainda os aceitaria; só o critério **de queda sustentada por duas leituras** os descarta.
- **Recomendação a decidir na etapa própria:** exigir as duas coisas, limiar da ordem de 20–25 p.p. **e** queda
  sustentada por duas leituras (a segunda leitura também baixa). Validar contra o arquivo de "verdade".
- **Ressalva:** `P_OUTLIER = 0,3 %` e os demais ruídos são palpites do simulador, não medição de hardware real.
  A frequência real de ecos desviados do HC-SR04 só se conhece com o ESP32 funcionando.
