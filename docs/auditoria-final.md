# RenVia — Auditoria final (véspera da apresentação, 07/12/2026)

Auditoria técnica do sistema inteiro antes da apresentação de 08/12/2026, com foco em problemas **reais**.

**O que foi feito:**
- Código lido, testes executados e banco principal consultado **só em leitura**.
- Nada foi corrigido: código, firmware, `secrets.h`, calibração e banco ficaram intactos.
- Sem upload e sem commit.

**Como ler este documento:**
- **Comprovado:** visto no código, no banco ou num teste.
- **Risco não comprovado:** pode acontecer, mas não foi reproduzido.
- **Depende de inspeção física:** só olhando a placa.

---

## 1. Estado geral

O sistema está **funcionando de ponta a ponta**:

`ESP32-001 → Wi-Fi → POST /api/v1/telemetria → Laravel → PostgreSQL → React`

O banco principal (`renvia`, consulta somente leitura) comprova isso:

| O que | Evidência no banco |
|---|---|
| Telemetria real | ESP32-001 (`tipo = real`, firmware **0.2.0**) instalado na REN-001. **564 leituras reais**, 467 com temperatura. Última leitura em 06/12 19h33 (horário de Brasília): 118 mm, 0 %, 25,3 °C, −51 dBm |
| Ocupação calculada pelo Laravel | 0 leituras da REN-001 divergem da fórmula `(118 − d) × 100 / 98` |
| Alertas com hardware real | 2 alertas de **atenção** na REN-001 (77 % e 87 %), os dois encerrados por histerese |
| Coleta RFID | 2 coletas `origem = rfid`, cada uma com evento `rfid_lido`, UID e operador. 1 cartão vinculado (operador ativo da FHO) |
| REAL × SIMULADO | Nenhuma lixeira mistura leituras reais e simuladas. Nenhuma leitura real usa o `boot_count` reservado do simulador (≥ 2 bilhões) |
| Integridade | 0 instalações ativas duplicadas. 0 instalações cruzando organizações. 10 migrations, a última é a da Etapa 24 |
| Organizações e permissões | 4 organizações ativas, cada uma com 1 admin ativo. Nenhum usuário com senha pendente |

Nenhum problema **crítico de código** foi encontrado. Os pontos que exigem atenção são de **preparação**: rede, ordem de inicialização e roteiro.

---

## 2. Testes executados e resultados

| Teste | Resultado |
|---|---|
| Isolamento do Laravel conferido antes de rodar | `phpunit.xml` força `DB_DATABASE=renvia_test` (`force="true"`). Não há cache de configuração em `bootstrap/cache/`, nem `DB_URL` no `.env` |
| `php artisan test` (PHPUnit, `renvia_test`) | **950 testes, 13.975 asserções, todos passando** |
| `npx vitest run` | **63 arquivos, 1394 testes, todos passando** |
| `tsc -b` (TypeScript) | sem erros |
| `vite build` | ok (Recharts e Leaflet continuam em chunks separados) |
| `npm run lint` (oxlint) | 0 erros, 1 aviso antigo em `components/ui/button.tsx:68` (fast refresh; não afeta o uso) |
| `pio run` (firmware 0.2.0, flag RFID `true`) | **SUCCESS**. RAM 15,8 % (51.884 B), flash 67,2 % (880.481 B). 1 aviso em `temperatura_regras.h:66` (inofensivo, ver abaixo) |
| Segredos | `.env` e `secrets.h` ignorados pelo Git e **nunca** versionados (histórico conferido). O único token no repositório é fictício, de teste (`LoginTest.php:164`) |

Sobre o aviso do firmware: o compilador avisa que o texto pode ser truncado. O buffer tem 8 bytes, e o pior caso possível ("-3276.8") cabe.

**Passar nos testes não elimina os riscos abaixo.** Eles dependem de rede, hardware e procedimento, que os testes não cobrem.

---

## 3. Problemas comprovados

### 3.1 [CRÍTICO de preparação] O firmware gravado aponta para a rede de casa

- **O que está no `secrets.h`** (só a estrutura foi conferida, sem expor valores):
  - a rede ativa é a "de casa";
  - a do hotspot da faculdade está comentada;
  - `API_URL_BASE` é **um IP fixo** do computador na rede de casa, porta 8000.
- **Impacto:** em outra rede o ESP32 não conecta, ou conecta e não acha a API. A parte física da demonstração não funciona.
- **Já não comprovado:** o adendo de 30/11 lista "hotspot / outra rede" como pendência.
- **Menor correção segura** (ação de vocês, nesta ordem):
  1. Ligar o computador no hotspot e anotar o IP dele (`ipconfig`).
  2. No `secrets.h`, trocar os comentários da rede e ajustar o `API_URL_BASE`.
  3. Compilar e gravar com **upload normal, nunca apagar a flash** (a NVS guarda o `boot_count`).
  4. Testar **antes** da apresentação.

### 3.2 [IMPORTANTE] Ligar o ESP32 antes do Laravel pode deixá-lo calado por até 15 min

- **Onde:** `firmware/src/main.cpp:428-433`.
- **Como acontece:**
  - Cada falha temporária dobra a espera: 5, 10, 20… até o intervalo de envio.
  - O intervalo vale **900 s** a cada boot até o primeiro 200 (`config.h:162`, `main.cpp:78`).
  - A espera só volta a 5 s se o **Wi-Fi** cair e voltar (`main.cpp:221-224`), não quando a API volta.
- **Resultado:** se a API ficar fora por alguns minutos, o ESP32 pode demorar até ~15 min para voltar a enviar. Nesse tempo: LEDs apagados, OLED com `--%`, dashboard Offline.
- **Correção sem código:** subir o Laravel **antes** de ligar o ESP32. Se ligou antes, apertar **EN/reset** depois que a API estiver no ar.

### 3.3 [IMPORTANTE] A API precisa escutar na rede, e o README raiz não diz isso

- **O README raiz** (`README.md:113`) manda `php artisan serve`, que só escuta em `127.0.0.1`: o ESP32 não alcança.
- **O certo** está no `firmware/README.md:87-95`:
  - `php artisan serve --host=0.0.0.0 --port=8000`;
  - liberar o `php.exe` no Firewall do Windows.
- **Cuidado no hotspot:** o Windows pode classificar a rede como **Pública** e bloquear a conexão de entrada. Marque a rede como **Privada** ou libere a regra também para Pública.
- O dashboard continua funcionando com `0.0.0.0`: o proxy do Vite chama `127.0.0.1:8000`.

### 3.4 [IMPORTANTE] O estado crítico nunca foi atingido com a lixeira física

- **Evidência:** o maior `valor_disparo` da REN-001 é **87 %**. Não existe alerta `nivel_critico` nessa lixeira.
- **Por quê:** com 118/20 mm, o crítico (≥ 90 %) exige objeto a **≤ 30 mm** do sensor. Isso fica só ~10 mm acima da zona morta, onde o HC-SR04 é menos confiável.
- **Recomendação:**
  - Na lixeira física: demonstrar **Normal → Atenção** (objeto a ≤ 49 mm).
  - **Crítico:** demonstrar pelo **Simulador manual** numa lixeira SIMULADA, deixando claro que é simulação.

### 3.5 [IMPORTANTE, visual] RSSI −127 aparece como "−127 dBm" em três lugares

- **A convenção:** −127 significa "medido sem Wi-Fi". O bloco de medições recentes já mostra "Sem Wi-Fi na medição" (`MedicoesRecentes.tsx:96-98`, via `sinalWifi()`).
- **Onde o número aparece cru:**
  - `frontend/src/features/lixeiras/detalhe/componentes/Cartoes.tsx:141` (cartão "Última leitura");
  - `Cartoes.tsx:215-222` (cartão Instalação, `dispositivo.rssi`);
  - `frontend/src/features/dispositivos/DispositivosPage.tsx:212`.
- **Evidência:** 24 leituras da REN-001 têm RSSI −127. A primeira medição de um boot costuma sair antes de o Wi-Fi conectar (adendo de 30/11).
- **Na demonstração:** logo depois de ligar a placa, a mesma tela diz "Sem Wi-Fi na medição" no topo e "−127 dBm" no cartão. Some na leitura seguinte (30 s).
- **Menor correção segura** (aguarda decisão): usar `sinalWifi()` nesses três pontos. É só apresentação; backend e dado não mudam.

### 3.6 [IMPORTANTE, roteiro] Depois do toque do cartão, a tela atualiza em duas velocidades

- **Onde:**
  - o histórico de coletas renova a cada **10 s** (`features/coletas/consulta.ts:16`);
  - o detalhe da lixeira e os alertas renovam a cada **30 s**;
  - só a coleta **manual** invalida tudo na hora (`consulta.ts:46-47`).
- **Na demonstração:** a linha "RFID" aparece no histórico enquanto, por até ~30 s, o alerta ainda consta como aberto logo acima.
- **Correção sem código:** esperar ~30 s ou apertar F5 antes de comentar o resultado.
- **Correção de código** (aguarda decisão): quando chegar coleta nova, invalidar também o detalhe e os alertas.

### 3.7 [IMPORTANTE, documentação] Textos que contradizem o código

| Arquivo | Linha | O que diz × o que é |
|---|---|---|
| `docs/api/contrato-telemetria.md` | 545 | "o envio HTTP/JSON, a fila e a NVS ainda não estão integrados" — estão |
| `docs/api/contrato-telemetria.md` | 612 | flag RFID "DESLIGADO", "sem validação física" — está ligada e foi testada em 06/12 |
| `firmware/src/config.h` | 60-61, 73 | UID "não é enviado"; `false (PADRÃO)` — a flag é `true` (linha 82) |
| `firmware/src/coleta_rfid.h` | 5 | "padrão false" |
| `firmware/src/main.cpp` | 17, 21-22 | OLED "mostra distância"; RFID "false (padrão)" — mostra ocupação; flag `true` |
| `firmware/README.md` | 263 | temperatura da OLED só muda a cada envio — o código lê a última válida a cada 10 s (`main.cpp:178`) |

Correção: só texto e comentários, sem mudar comportamento. Aguarda decisão. Professores que abrirem o código veriam a contradição.

---

## 4. Riscos não comprovados

| Risco | Por que não foi comprovado | Se acontecer |
|---|---|---|
| Tela inteira "Servidor indisponível" se o `/auth/me` falhar ao voltar para a aba (`features/auth/RotaProtegida.tsx`: `isError` testado antes de `data`) | Exige a API fora do ar no instante em que a aba volta ao foco | Botão "Tentar novamente" ou F5. Melhoria futura |
| Gráfico atrás do cartão de ocupação (`['leituras', …]` fora de `['lixeiras']`) | Diferença de até ~60 s, não reproduzida | Aguardar ou F5 |
| Painel do simulador mostra o último envio após uma coleta por outro caminho | Só lido no código | Recarregar a tela |
| Toque rápido do cartão perdido durante um POST (o `loop()` bloqueia até ~15 s) | Sem teste em placa. Cartão mantido sobre o leitor é lido depois | Segurar o cartão ~2 s |
| Fragmentação de memória em horas de uso | Execução contínua máxima no banco: ~50 min | Acompanhar `heap=` no `[STATUS]` do serial |
| Alimentação no carregador Samsung de 5 V | Relato da equipe, sem registro | Usar carregador ≥ 2 A. **Nunca** com a USB do computador ao mesmo tempo |
| Um eco espúrio do HC-SR04 abre ou fecha alerta (regra de uma leitura, Etapa 34) | Os 2 alertas reais abriram e fecharam em ~1 min cada; podem ter sido manuseio | Explicar a histerese; filtrar no firmware é evolução |

---

## 5. Classificação

| Nível | Itens |
|---|---|
| **CRÍTICO** | Nenhum defeito de código. **De preparação:** rede e IP do firmware (3.1), se a apresentação for fora da rede de casa |
| **IMPORTANTE** | Ordem de inicialização (3.2). API em `0.0.0.0` e firewall (3.3). Crítico físico não comprovado (3.4). RSSI −127 (3.5). Atualização em duas velocidades após RFID (3.6). Comentários e contratos desatualizados (3.7) |
| **MELHORIA FUTURA** | `RotaProtegida` (4). Retomada automática após a API voltar (firmware). Lote reduzido após 413 nunca volta ao normal (`main.cpp:393-395`). POST fora do `loop()`. HTTPS. Tokens dos simulados SIM-002…SIM-020 ainda válidos, e os arquivos `seed-tokens.txt` / `simulador-credenciais.json` em `storage/app/private` (fora do Git, pendência já registrada no `CLAUDE.md`, item 32). Telemetria aceita de organização desativada (pendência da Etapa 24). Calibração final da REN-001 (seção 6.1) |

Observações que **não são bugs**:
- **Dois "REN-001":** um da FHO (a física) e um da "Organização Teste". O código é único por organização, de propósito. Basta entrar com um usuário da **FHO**.
- **`SIM-021` com `tipo = real`:** está inativo e nunca foi instalado; o nome só confunde.
- **7 alertas abertos** desde 9 a 11/11 nas simuladas REN-002 a REN-005 e REN-011: correto pela histerese (não chegou leitura nova abaixo do limite). Vale explicar se aparecerem.

---

## 6. As duas pendências pedidas

### 6.1 Calibração da REN-001 (118 mm × medida física)

**O que se sabe:**
- Cadastro: altura útil **118 mm**, zona morta **20 mm**, 2 L.
- O sensor lê **118 mm** com a lixeira vazia, inclusive nas leituras de 06/12. Portanto vazio = 0 %, coerente.
- O adendo de 30/11 registra:
  - régua de **~150 mm** até o fundo;
  - deriva do vazio para 121–122 mm em parte das leituras.

**Impacto:**
- **A % é relativa ao que o sensor "enxerga"**, não à altura física.
- Se a referência certa fosse 150 mm, os mesmos 101 mm dariam **38 %**, e não 17 %. Os números mostrados podem subestimar a ocupação real.
- Leituras de 121–122 mm viram 0 % pelo limite. Os primeiros ~3–4 mm de enchimento ficam invisíveis.
- Cada mm vale ~1 %, e o crítico fica perto da zona morta (ver 3.4).

**Recomendação (sem mudar nada agora):**
- Não mexer na calibração antes da apresentação.
- A geometria está **travada** (409 `geometria_com_leituras`), e mudar exigiria procedimento excepcional.
- Na apresentação: "a altura útil foi calibrada pela leitura do próprio sensor com a lixeira vazia; a diferença para a régua está registrada e será resolvida medindo com a lixeira montada, tampa fechada, mediana de várias leituras".
- Depois da apresentação:
  1. medir com a lixeira montada;
  2. investigar por que a régua dá ~150 mm e o sensor 118 mm (posição ou ângulo do sensor, reflexo na parede afunilada);
  3. decidir em equipe entre manter, cadastrar nova lixeira ou o procedimento excepcional.

### 6.2 Placa de 30 ou 38 pinos

**O que é demonstrável pelo projeto:**
- Todo documento do repositório diz **38 pinos**:
  - relatório de hardware (tabela: "ESP32 (38 pinos)");
  - `firmware/PINOUT.md:5`;
  - `platformio.ini:9`;
  - `docs/arquitetura-firmware.md`.
- **Nenhum** arquivo do projeto diz 30. Foram procurados `.md`, código, `.docx` e os dois PDFs. A divergência vem de fora do repositório.
- `board = esp32dev` é genérico e **não define** a quantidade de pinos.
- Todos os GPIOs usados existem nas duas versões comuns da placa: 4, 5, 13, 14, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33 e 34.
- Portanto o **firmware não depende** dessa resposta.

**Depende de inspeção física (não feita, para não resetar a placa):**
1. Contar os pinos dos dois lados: 19 + 19 = 38, ou 15 + 15 = 30.
2. Ler a marcação do módulo metálico (ex.: ESP32-WROOM-32 / 32D / 32E).
3. Se for 30: corrigir só a documentação (`PINOUT.md`, `platformio.ini`, relatório do firmware). Nenhuma linha de código muda.

---

## 7. O que corrigir antes da apresentação, em ordem

1. **Rede do ESP32 (3.1).** Hotspot: SSID, senha e IP da API no `secrets.h`; gravar sem apagar a flash; testar de ponta a ponta.
2. **Firewall e API em `0.0.0.0` (3.3)** na rede do hotspot.
3. **Ensaiar o roteiro** (seção 9): ordem de inicialização (3.2), crítico pelo simulador (3.4), espera de ~30 s ou F5 após o cartão (3.6).
4. **Opcional, se quiserem e decidirem:**
   - RSSI −127 nos três cartões (3.5), mudança pequena de frontend;
   - comentários e contratos desatualizados (3.7), só texto.

   Depois de qualquer mudança: rodar `npm test`, `tsc -b` e `pio run` de novo.

## 8. O que NÃO mexer agora

- Calibração da REN-001 (118/20 mm), limiares, histerese e `intervalo_envio_s` (30 s).
- Banco `renvia`: nada de `migrate:fresh`, limpeza, reconciliação ou coletas de teste.
- Valor da flag `RFID_COLETA_HABILITADA` e o vínculo do cartão.
- Lógica de alertas, ocupação operacional, regras de coleta, tokens dos dispositivos.
- **Nunca apagar a flash nem a NVS** do ESP32 (perde o `boot_count` e gera chaves repetidas).
- Fiação: **nunca ligar ou soltar fios com a placa energizada**.

---

## 9. Checklist rápido da demonstração

**Antes (com folga):**
- [ ] PostgreSQL rodando (serviço `postgresql-x64-18`).
- [ ] Computador no hotspot; rede marcada como Privada; IP conferido = `API_URL_BASE` do firmware gravado.
- [ ] `php artisan serve --host=0.0.0.0 --port=8000` em `backend/`.
- [ ] `npm run dev` em `frontend/`; abrir **http://localhost:5173** (nunca `127.0.0.1`).
- [ ] Login com **admin da FHO** (não da "Organização Teste").
- [ ] **Só então** ligar o ESP32 no carregador ≥ 2 A (USB do computador desconectada).
- [ ] Ver no serial ou na OLED o primeiro envio OK; a REN-001 fica **Online** e com selo **REAL** em até ~1 min.

**Durante:**
1. Listagem: REN-001 REAL × demais SIMULADO; estado, ocupação e conectividade são coisas diferentes.
2. Detalhe da REN-001:
   - ocupação 0 %, temperatura e Wi-Fi;
   - gráfico com leituras reais;
   - histórico com as coletas **RFID** e o nome do operador, sem UID.
3. Objeto a ≤ 49 mm do sensor: em até ~30 s (envio) + ~30 s (tela), **Atenção**. LED amarelo e OLED com a % devolvida pelo Laravel.
4. Cartão cadastrado no leitor, **imediatamente antes** de retirar o objeto:
   - OLED "Coleta registrada";
   - aguardar ~30 s ou F5: alerta encerrado por coleta e ocupação "aguardando confirmação" até a próxima medição.
5. Retirar o objeto: a próxima leitura confirma 0 %.
6. Cartão **sem cadastro**: OLED informa cartão desconhecido; nenhuma coleta criada.
7. Crítico: pelo **Simulador manual** numa lixeira SIMULADA.
8. Mapa e fila de prioridades (ligação em linha reta, sem roteamento).

**Lembretes:**
- Segundo toque do mesmo cartão em < 60 s = `duplicada`, de propósito.
- Segunda coleta na REN-001 sem nova medição = recusada (`sem_medicao_apos_coleta`): esperar a leitura seguinte (30 s).
- Se o ESP32 ficar calado depois de a API voltar: **EN/reset** (3.2).

---

## 10. Parecer final

**APTO COM RESSALVAS.**

O sistema funciona de ponta a ponta e as suítes passaram (950 + 1394 testes, build e firmware compilando). Há evidência real no banco de telemetria, ocupação calculada pelo Laravel, alertas e coletas por RFID, e REAL e SIMULADO não se misturam.

As ressalvas são de **preparação**, não de código:
- configurar e testar a rede do ESP32 no local da apresentação;
- seguir a ordem de inicialização;
- demonstrar o crítico pelo simulador.

Os itens visuais e documentais (3.5 a 3.7) são correções pequenas, que aguardam decisão.

---

## 11. Ajustes aplicados depois da auditoria (07/12/2026, autorizados)

| Item | O que mudou | Verificação |
|---|---|---|
| 3.5 RSSI −127 | `Cartoes.tsx` (última leitura e instalação) e `DispositivosPage.tsx` usam a regra `sinalWifi()`: −127 → "Sem Wi-Fi na medição"; RSSI válido continua em dBm; `null` continua "—". Dado e backend intactos | 3 testes novos (falham no código antigo, passam no novo). Vitest 63 arquivos / **1397** testes; `tsc -b`, build e lint ok |
| 3.7 Textos desatualizados | Comentários em `config.h`, `coleta_rfid.h`, `leitor_rfid.h`, `main.cpp`; `firmware/README.md` (temperatura da OLED a cada 10 s); `contrato-telemetria.md` §12 e §15.3 | `pio run` SUCCESS, binário com o mesmo tamanho (só comentários) |
| 3.3 README | `README.md` ganhou o passo 5: demonstrar em outra rede (rede 2,4 GHz, IP, `secrets.h`, firewall, ordem de inicialização, como conferir o HTTP 200) | Textos conferidos com o código (`HealthController`, mensagens do serial e da OLED) |

**Não alterados de propósito:** `secrets.h`, Wi-Fi, IP, tokens, calibração, banco, backend. O item 3.1 (rede do firmware) continua **pendente de ação da equipe**, e o 3.6 segue como orientação de roteiro.

