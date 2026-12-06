<?php

namespace App\Services;

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Leitura;
use App\Models\Lixeira;
use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;
use Throwable;

/**
 * Ingestão de telemetria (contrato §5, §7, §8 e §9).
 *
 * Não depende de HTTP: recebe o envelope já validado pelo TelemetriaRequest (leituras com
 * 1 a 50 itens; firmware e uptime_envio_ms, se presentes, já conferidos) e devolve o
 * resultado por item. O controller só formata a resposta.
 *
 * Fluxo:
 * 1. FORA de transação: valida cada item, resolve o tempo (modo A ou B), checa a
 *    plausibilidade, calcula os derivados e descarta duplicatas dentro do próprio lote.
 * 2. Em uma transação curta: trava a linha do dispositivo e a da lixeira, lê o maior
 *    medido_em já conhecido, insere com ON CONFLICT DO NOTHING, atualiza rssi/firmware e
 *    avalia os alertas de nível das leituras aceitas (AlertaService, Etapa 17).
 *
 * A etapa 1 fica fora da transação para que o lock da etapa 2 dure o mínimo possível:
 * o UPDATE de ultimo_contato_em de uma requisição concorrente (middleware) espera esse lock.
 */
class TelemetriaService
{
    public function __construct(
        private readonly AlertaService $alertas,
        private readonly ConsultaLixeiras $consultas,
    ) {}

    // A regra de tempo (modos A/B, plausibilidade §7.2, formato ISO com Z) fica em RegraDeTempo,
    // compartilhada com POST /eventos (Etapa 20).

    /**
     * Formato dos instantes enviados ao banco. Vão como TEXTO com "Z", e o PostgreSQL os
     * interpreta pelo próprio offset. Um Carbon como binding viraria "Y-m-d H:i:s": sem fuso
     * (o problema da Etapa 13) e sem as frações de segundo. Também usado pelo AlertaService.
     */
    public const FORMATO_BANCO = 'Y-m-d\TH:i:s.u\Z';

    /** Formato dos instantes nas mensagens e na resposta. */
    public const FORMATO_RESPOSTA = RegraDeTempo::FORMATO_RESPOSTA;

    /** Colunas de uq_leituras_idempotencia. */
    private const CHAVE_IDEMPOTENCIA = ['instalacao_id', 'boot_count', 'sequencia'];

    /**
     * Regras de cada item (contrato §5.3 e §5.10). "strict" porque o contrato exige número
     * JSON: sem ele, "integer" aceitaria a string "123" e o booleano true.
     *
     * Os limites superiores de boot_count, sequencia, peso_raw (INTEGER) e dos SMALLINT vêm
     * do tipo da coluna: garantem que nenhum valor aceito aqui cause erro no INSERT.
     *
     * medido_em e uptime_ms não são "required": a regra "exatamente um dos dois" é conferida
     * à parte, em prepararItem().
     */
    private const REGRAS_ITEM = [
        'boot_count' => ['bail', 'required', 'integer:strict', 'between:1,2147483647'],
        'sequencia' => ['bail', 'required', 'integer:strict', 'between:0,2147483647'],
        'distancia_mm' => ['bail', 'required', 'integer:strict', 'between:0,10000'],
        'rssi' => ['bail', 'required', 'integer:strict', 'between:-127,0'],
        'medido_em' => ['bail', 'sometimes', 'string', 'regex:'.RegraDeTempo::FORMATO_ISO_UTC],
        'uptime_ms' => ['bail', 'sometimes', 'integer:strict', 'min:0'],
        'distancia_desvio_mm' => ['bail', 'sometimes', 'integer:strict', 'between:0,32767'],
        'leituras_rejeitadas' => ['bail', 'sometimes', 'integer:strict', 'between:0,32767'],
        'peso_raw' => ['bail', 'sometimes', 'integer:strict', 'between:-2147483648,2147483647'],
        'temperatura_c' => ['bail', 'sometimes', 'numeric:strict', 'between:-55,125'],
    ];

    /**
     * Mensagens em português para as regras usadas na telemetria (o locale do projeto é "en").
     * Também usadas pelo TelemetriaRequest. O firmware decide por erro.codigo, nunca pelo texto.
     */
    public const MENSAGENS = [
        'required' => 'O campo :attribute é obrigatório.',
        'integer' => 'O campo :attribute deve ser um número inteiro.',
        'numeric' => 'O campo :attribute deve ser um número.',
        'string' => 'O campo :attribute deve ser um texto.',
        'list' => 'O campo :attribute deve ser uma lista (array JSON).',
        'between' => 'O campo :attribute deve estar entre :min e :max.',
        'min' => 'O campo :attribute deve ser maior ou igual a :min.',
        'leituras.between' => 'O campo leituras deve ter de :min a :max itens.',
        'firmware.between' => 'O campo firmware deve ter de :min a :max caracteres.',
        'medido_em.regex' => 'O campo medido_em deve estar no formato ISO 8601 em UTC com sufixo Z (ex.: 2026-10-10T14:30:00Z).',
    ];

    /**
     * @param  array{leituras: list<mixed>, firmware?: string, uptime_envio_ms?: int}  $envelope
     * `alertas_avaliados` é false só quando a avaliação dos alertas FALHOU neste lote (Etapa 17: as leituras
     * são gravadas mesmo assim). Quem devolve o estado da lixeira ao dispositivo precisa saber disso.
     *
     * @return array{recebido_em: CarbonImmutable, resumo: array<string, int>, resultados: list<array<string, mixed>>, alertas_avaliados: bool}
     */
    public function processar(Dispositivo $dispositivo, Instalacao $instalacao, array $envelope): array
    {
        // Um único instante por requisição: coluna recebido_em, cálculo do modo B,
        // plausibilidade e resposta usam o mesmo valor.
        $recebidoEm = CarbonImmutable::now('UTC');
        $limites = RegraDeTempo::limites($dispositivo, $recebidoEm);
        $lixeira = $instalacao->lixeira;

        $resultados = [];
        $candidatas = [];
        $chavesNoLote = [];

        foreach (array_values($envelope['leituras']) as $indice => $item) {
            $resultados[$indice] = [
                'indice' => $indice,
                'boot_count' => self::inteiroOuNull($item, 'boot_count'),
                'sequencia' => self::inteiroOuNull($item, 'sequencia'),
            ];

            $preparo = $this->prepararItem($item, $envelope, $instalacao, $lixeira, $recebidoEm, $limites);

            if (isset($preparo['erro'])) {
                $resultados[$indice] += ['status' => 'rejeitada', 'erro' => $preparo['erro']];

                continue;
            }

            $chave = self::chave($preparo['linha']);

            // Mesma chave duas vezes no mesmo lote: a primeira ocorrência válida, na ordem
            // de envio, segue para o banco; as demais são duplicatas dela.
            if (isset($chavesNoLote[$chave])) {
                $resultados[$indice]['status'] = 'duplicada';

                continue;
            }

            $chavesNoLote[$chave] = true;
            $candidatas[] = ['indice' => $indice, 'chave' => $chave] + $preparo;
        }

        // Contrato §5.4: processar em ordem crescente de medido_em; empate mantém a ordem de
        // envio. É a ordem das linhas no INSERT (e, portanto, dos ids).
        usort($candidatas, fn (array $a, array $b) => ($a['medido_em'] <=> $b['medido_em']) ?: ($a['indice'] <=> $b['indice']));

        [$inseridas, $falhas, $alertasAvaliados] = $this->gravar($dispositivo, $instalacao, $candidatas, $envelope['firmware'] ?? null);

        foreach ($candidatas as $candidata) {
            $indice = $candidata['indice'];

            if (isset($falhas[$candidata['chave']])) {
                $resultados[$indice] += [
                    'status' => 'rejeitada',
                    'erro' => [
                        'codigo' => 'erro_persistencia',
                        'mensagem' => 'O servidor não conseguiu gravar esta leitura. O problema é do backend, não dos dados enviados.',
                        'detalhes' => (object) [],
                    ],
                ];
            } else {
                // Não voltou no RETURNING = a chave já existia no banco (contrato §8).
                $resultados[$indice]['status'] = isset($inseridas[$candidata['chave']]) ? 'aceita' : 'duplicada';
            }
        }

        // Resposta na ordem ORIGINAL do envio (contrato §5.4).
        ksort($resultados);
        $status = array_count_values(array_column($resultados, 'status'));

        return [
            'recebido_em' => $recebidoEm,
            'resumo' => [
                'recebidas' => count($resultados),
                'aceitas' => $status['aceita'] ?? 0,
                'duplicadas' => $status['duplicada'] ?? 0,
                'rejeitadas' => $status['rejeitada'] ?? 0,
            ],
            'resultados' => array_values($resultados),
            'alertas_avaliados' => $alertasAvaliados,
        ];
    }

    /**
     * Estado de ocupação da LIXEIRA do dispositivo para devolver na resposta (campo `lixeira.estado`,
     * contrato-telemetria §5.6.1; os LEDs do firmware dependem dele). É o estado DERIVADO DOS ALERTAS ABERTOS
     * (`AlertaService::situacao()`, com a histerese e os limiares da lixeira), lido DEPOIS do commit: nunca
     * recalculado a partir de uma leitura isolada.
     *
     * Devolve null (o campo não vai na resposta) quando o estado NÃO pode ser afirmado, porque null nunca
     * pode virar "normal" no dispositivo:
     * - a avaliação dos alertas falhou neste lote (o estado lido seria o anterior às leituras);
     * - o lote não trouxe nenhuma leitura reconhecida (aceita ou duplicada): só rejeitadas não confirmam
     *   nada, e uma lixeira que nunca recebeu leitura válida também é "normal" por derivação (§12.1);
     * - a consulta falhou (o 200 do lote não pode virar 500: as leituras já estão gravadas).
     *
     * @param  array{resumo: array<string, int>, alertas_avaliados: bool}  $resultado  o retorno de processar()
     */
    public function estadoParaDispositivo(Lixeira $lixeira, array $resultado): ?string
    {
        if (! $resultado['alertas_avaliados']
            || ($resultado['resumo']['aceitas'] + $resultado['resumo']['duplicadas']) === 0) {
            return null;
        }

        try {
            return $this->alertas->situacao($lixeira)['estado'];
        } catch (Throwable $e) {
            Log::error('Telemetria: não foi possível ler o estado da lixeira para a resposta; o campo foi omitido.', [
                'lixeira_id' => $lixeira->id,
                'erro' => $e->getMessage(),
            ]);

            return null;
        }
    }

    /**
     * Ocupação OPERACIONAL atual da lixeira do dispositivo, para a OLED (contrato §5.6.1, `lixeira.ocupacao_pct`).
     *
     * É EXATAMENTE a do dashboard: `ConsultaLixeiras::ocupacaoOperacional()` sobre a última leitura (maior
     * `medido_em` entre TODAS as instalações) e a última coleta da lixeira. Lixeira REAL com coleta posterior à
     * última medição = `valor` nulo ("aguardando confirmação"): nunca 0 %. Lido DEPOIS do commit, como o estado.
     *
     * @return array{lida: bool, valor: int|null} `lida` = false quando a leitura do banco falhou (o campo é omitido);
     *                                            `valor` nulo com `lida` = true = ocupação desconhecida agora
     */
    public function ocupacaoParaDispositivo(Lixeira $lixeira, Dispositivo $dispositivo): array
    {
        try {
            $ultima = $this->consultas->ultimasLeituras([$lixeira->id])->get($lixeira->id);
            $coleta = $this->consultas->ultimasColetas([$lixeira->id])->get($lixeira->id);

            // A origem atual da lixeira é o tipo do dispositivo da instalação ativa (ConsultaLixeiras::origem()).
            $operacional = ConsultaLixeiras::ocupacaoOperacional($ultima, $coleta, $dispositivo->tipo);

            return ['lida' => true, 'valor' => $operacional['valor_pct']];
        } catch (Throwable $e) {
            Log::error('Telemetria: não foi possível ler a ocupação da lixeira para a resposta; o campo foi omitido.', [
                'lixeira_id' => $lixeira->id,
                'erro' => $e->getMessage(),
            ]);

            return ['lida' => false, 'valor' => null];
        }
    }

    /**
     * Valida um item e monta a linha a gravar.
     *
     * @return array{erro: array<string, mixed>}|array{medido_em: CarbonImmutable, linha: array<string, mixed>}
     */
    private function prepararItem(
        mixed $item,
        array $envelope,
        Instalacao $instalacao,
        Lixeira $lixeira,
        CarbonImmutable $recebidoEm,
        array $limites,
    ): array {
        // json_decode transforma objeto JSON em array associativo. Uma lista não vazia, um
        // número ou um texto no lugar do objeto invalidam só este item, não o envelope.
        if (! is_array($item) || ($item !== [] && array_is_list($item))) {
            return self::erroDeValidacao(['leitura' => ['Cada leitura deve ser um objeto JSON.']]);
        }

        $detalhes = Validator::make($item, self::REGRAS_ITEM, self::MENSAGENS, self::nomesDosCampos(self::REGRAS_ITEM))
            ->errors()
            ->toArray();

        // Contrato §5.10: exatamente um entre medido_em (modo A) e uptime_ms (modo B).
        $detalhes = RegraDeTempo::errosDeEstrutura($item, 'medido_em', $envelope, 'no envelope', $detalhes);

        if ($detalhes !== []) {
            return self::erroDeValidacao($detalhes);
        }

        $tempo = RegraDeTempo::resolver($item, 'medido_em', $envelope, $recebidoEm, $limites);

        if (isset($tempo['fora_da_faixa'])) {
            return self::erroDeTempo($tempo['fora_da_faixa'], $limites);
        }

        $medidoEm = $tempo['instante'];

        return [
            'medido_em' => $medidoEm,
            'linha' => [
                'instalacao_id' => $instalacao->id,
                'medido_em' => $medidoEm->format(self::FORMATO_BANCO),
                'recebido_em' => $recebidoEm->format(self::FORMATO_BANCO),
                'boot_count' => $item['boot_count'],
                'sequencia' => $item['sequencia'],
                // Dado bruto: gravado exatamente como veio, mesmo fora da faixa da ocupação.
                'distancia_mm' => $item['distancia_mm'],
                'distancia_desvio_mm' => $item['distancia_desvio_mm'] ?? null,
                'leituras_rejeitadas' => $item['leituras_rejeitadas'] ?? 0,
                'peso_raw' => $item['peso_raw'] ?? null,
                // Contrato §5.3: 1 casa decimal, mais casas são arredondadas.
                'temperatura_c' => isset($item['temperatura_c'])
                    ? number_format(round($item['temperatura_c'], 1), 1, '.', '')
                    : null,
                'rssi' => $item['rssi'],
                // Derivados (contrato §9). ocupacao_pct e peso_kg do payload nunca são lidos.
                'ocupacao_pct' => $lixeira->ocupacaoPara($item['distancia_mm']),
                'peso_kg' => $instalacao->pesoKgPara($item['peso_raw'] ?? null),
            ],
        ];
    }

    /**
     * Transação curta: lock do dispositivo → lock da lixeira → maior medido_em conhecido →
     * INSERT → rssi/firmware → alertas (savepoint) → commit.
     *
     * @return array{0: array<string, int>, 1: array<string, true>, 2: bool} chaves inseridas (=> id), chaves com falha
     *                                                                       de persistência e se os alertas foram avaliados (false: a avaliação falhou)
     */
    private function gravar(Dispositivo $dispositivo, Instalacao $instalacao, array $candidatas, ?string $firmware): array
    {
        if ($candidatas === [] && $firmware === null) {
            return [[], [], true];
        }

        return DB::transaction(function () use ($dispositivo, $instalacao, $candidatas, $firmware) {
            // FOR UPDATE na linha do dispositivo serializa as requisições do MESMO dispositivo
            // (Etapa 14). Resolve a corrida do rssi (dispositivos não guarda o instante do
            // rssi, então não há UPDATE condicional atômico) e faz uma requisição concorrente
            // com as mesmas leituras esperar este commit e vê-las como "duplicada".
            $travado = Dispositivo::whereKey($dispositivo->id)->lockForUpdate()->firstOrFail();

            $inseridas = [];
            $falhas = [];
            $atualizar = [];
            $alertasAvaliados = true;

            if ($candidatas !== []) {
                // Etapa 17: os alertas pertencem à LIXEIRA, não ao dispositivo. O lock da lixeira
                // serializa quem grava nela (por exemplo, a última requisição do dispositivo antigo
                // durante uma troca), porque a avaliação lê o estado dela (alertas abertos e
                // últimas leituras) e decide com base nele. Ordem fixa dispositivo → lixeira,
                // para não haver deadlock.
                $lixeira = Lixeira::whereKey($instalacao->lixeira_id)->lockForUpdate()->firstOrFail();

                // Lido ANTES do INSERT: a referência é o que já era conhecido.
                $maiorConhecido = $this->maiorMedidoEmConhecido($dispositivo);

                [$inseridas, $falhas] = $this->inserir($dispositivo, $instalacao, array_column($candidatas, 'linha'));

                // Contrato §5.7: rssi da leitura ACEITA de maior medido_em. As candidatas
                // estão em ordem crescente, então no empate vale a última processada.
                $maisRecente = null;

                foreach ($candidatas as $candidata) {
                    if (isset($inseridas[$candidata['chave']])) {
                        $maisRecente = $candidata;
                    }
                }

                // Regra 1: estritamente mais recente que a mais recente já conhecida.
                // Regra 3: rssi ainda NULL é preenchido pela primeira leitura aceita.
                if ($maisRecente !== null && (
                    $travado->rssi === null
                    || $maiorConhecido === null
                    || $maisRecente['medido_em']->gt($maiorConhecido)
                )) {
                    $atualizar['rssi'] = $maisRecente['linha']['rssi'];
                }

                $alertasAvaliados = $this->avaliarAlertas($lixeira, $candidatas, $inseridas);
            }

            // Contrato §5.7: se enviado e diferente do atual.
            if ($firmware !== null && $firmware !== $travado->firmware) {
                $atualizar['firmware'] = $firmware;
            }

            // toBase(): rssi e firmware são estado de comunicação, não alteração de cadastro;
            // não mexem em updated_at (mesmo critério de ultimo_contato_em no middleware).
            if ($atualizar !== []) {
                Dispositivo::whereKey($dispositivo->id)->toBase()->update($atualizar);
            }

            return [$inseridas, $falhas, $alertasAvaliados];
        });
    }

    /**
     * Alertas de nível das leituras ACEITAS (contrato §8: duplicada nunca reavalia), em ordem
     * crescente de medido_em, dentro da mesma transação do INSERT.
     *
     * Num savepoint: se a avaliação falhar, o Laravel volta só até ele, as leituras são gravadas
     * mesmo assim e o erro vai para o log (decisão da Etapa 17). Como o estado dos alertas é
     * derivado do banco (alertas abertos e últimas leituras), o próximo lote se recupera sozinho.
     * Derrubar o lote faria um bug no AlertaService parar toda a ingestão.
     *
     * Exceção: deadlock/serialização (SQLSTATE classe 40) e conexão (classe 08) invalidam a
     * transação inteira, e não dá para seguir sem os alertas. Continuam virando 500.
     *
     * Devolve false só quando a avaliação falhou e foi engolida (para a resposta não afirmar um estado).
     */
    private function avaliarAlertas(Lixeira $lixeira, array $candidatas, array $inseridas): bool
    {
        $aceitas = [];

        foreach ($candidatas as $candidata) {
            if (isset($inseridas[$candidata['chave']])) {
                $aceitas[] = [
                    'id' => $inseridas[$candidata['chave']],
                    'medido_em' => $candidata['medido_em'],
                    'ocupacao_pct' => $candidata['linha']['ocupacao_pct'],
                ];
            }
        }

        if ($aceitas === []) {
            return true;
        }

        try {
            DB::transaction(fn () => $this->alertas->avaliar($lixeira, $aceitas));

            return true;
        } catch (Throwable $e) {
            if ($e instanceof QueryException && in_array(substr(self::sqlstate($e), 0, 2), ['08', '40'], true)) {
                throw $e;
            }

            Log::error('Alertas: a avaliação falhou; as leituras foram gravadas e o próximo lote recupera o estado.', [
                'lixeira_id' => $lixeira->id,
                'leituras' => array_column($aceitas, 'id'),
                'erro' => $e->getMessage(),
            ]);

            return false;
        }
    }

    /**
     * Maior medido_em entre as leituras de TODAS as instalações do dispositivo, não só a
     * ativa (contrato §5.7, regra 2).
     */
    private function maiorMedidoEmConhecido(Dispositivo $dispositivo): ?CarbonImmutable
    {
        $maior = Leitura::whereIn(
            'instalacao_id',
            Instalacao::select('id')->where('dispositivo_id', $dispositivo->id)
        )->max('medido_em');

        return $maior === null ? null : CarbonImmutable::parse($maior)->utc();
    }

    /**
     * Caminho normal: um único INSERT ... ON CONFLICT DO NOTHING RETURNING para o lote.
     *
     * Fallback (Etapa 14): se o banco recusar o lote por causa dos DADOS (SQLSTATE classe 22
     * ou 23, por exemplo um CHECK), é bug do backend, porque a validação acima deveria ter
     * barrado o valor. Um 500 faria o dispositivo reenviar o mesmo lote para sempre e a fila
     * nunca drenaria. Então registra o erro e tenta item a item: os válidos entram e o
     * problemático vira "rejeitada" com erro_persistencia. Outros erros (conexão, deadlock)
     * não são causados pelos dados e continuam virando 500.
     *
     * @return array{0: array<string, int>, 1: array<string, true>}
     */
    private function inserir(Dispositivo $dispositivo, Instalacao $instalacao, array $linhas): array
    {
        try {
            return [$this->inserirLinhas($linhas), []];
        } catch (QueryException $e) {
            if (! self::causadaPelosDados($e)) {
                throw $e;
            }

            Log::error('Telemetria: o banco recusou o lote; tentando item a item.', [
                'dispositivo_id' => $dispositivo->id,
                'instalacao_id' => $instalacao->id,
                'sqlstate' => self::sqlstate($e),
                'erro' => $e->getMessage(),
                'linhas' => $linhas,
            ]);
        }

        $inseridas = [];
        $falhas = [];

        foreach ($linhas as $linha) {
            try {
                $inseridas += $this->inserirLinhas([$linha]);
            } catch (QueryException $e) {
                if (! self::causadaPelosDados($e)) {
                    throw $e;
                }

                $falhas[self::chave($linha)] = true;

                Log::error('Telemetria: leitura rejeitada por erro de persistência.', [
                    'dispositivo_id' => $dispositivo->id,
                    'instalacao_id' => $instalacao->id,
                    'sqlstate' => self::sqlstate($e),
                    'erro' => $e->getMessage(),
                    'linha' => $linha,
                ]);
            }
        }

        return [$inseridas, $falhas];
    }

    /**
     * INSERT ... ON CONFLICT (instalacao_id, boot_count, sequencia) DO NOTHING RETURNING.
     * O RETURNING devolve APENAS as linhas realmente inseridas: chave que já existia não volta.
     *
     * O DB::transaction aninhado vira um SAVEPOINT. No PostgreSQL um comando que falha aborta
     * a transação inteira; com o savepoint, o Laravel volta só até aqui e a transação externa
     * (com o lock) continua utilizável para o fallback.
     *
     * O id volta junto porque o alerta aberto por uma leitura guarda leitura_abertura_id (Etapa 17).
     *
     * @return array<string, int> chave "boot_count.sequencia" => id, só das inseridas
     */
    private function inserirLinhas(array $linhas): array
    {
        return DB::transaction(fn () => DB::table('leituras')
            ->insertOrIgnoreReturning($linhas, ['id', 'boot_count', 'sequencia'], self::CHAVE_IDEMPOTENCIA)
            ->mapWithKeys(fn (object $linha) => [self::chave((array) $linha) => (int) $linha->id])
            ->all());
    }

    private static function causadaPelosDados(QueryException $e): bool
    {
        // Classe 22: data exception (ex.: 22003 numeric overflow).
        // Classe 23: integrity constraint violation (ex.: 23514 check violation).
        return in_array(substr(self::sqlstate($e), 0, 2), ['22', '23'], true);
    }

    private static function sqlstate(QueryException $e): string
    {
        return (string) ($e->errorInfo[0] ?? $e->getCode());
    }

    /** Dentro de uma requisição a instalação é uma só; boot_count + sequencia identificam a leitura. */
    private static function chave(array $linha): string
    {
        return $linha['boot_count'].'.'.$linha['sequencia'];
    }

    /**
     * boot_count/sequencia de um item, para ecoar na resposta. Item rejeitado sem o valor (ou
     * com um valor que não é inteiro JSON) devolve null (Etapa 14).
     */
    private static function inteiroOuNull(mixed $item, string $campo): ?int
    {
        return is_array($item) && is_int($item[$campo] ?? null) ? $item[$campo] : null;
    }

    /** Sem isto o Laravel exibiria "distancia mm" (troca "_" por espaço) nas mensagens. */
    public static function nomesDosCampos(array $regras): array
    {
        $campos = array_keys($regras);

        return array_combine($campos, $campos);
    }

    private static function erroDeValidacao(array $detalhes): array
    {
        return ['erro' => [
            'codigo' => 'validacao_falhou',
            'mensagem' => 'Os dados desta leitura são inválidos.',
            'detalhes' => (object) $detalhes,
        ]];
    }

    private static function erroDeTempo(string $campo, array $limites): array
    {
        return ['erro' => [
            'codigo' => 'tempo_invalido',
            'mensagem' => 'O horário da medição está fora da faixa aceita para este dispositivo.',
            'detalhes' => (object) [$campo => [RegraDeTempo::mensagemForaDaFaixa($limites)]],
        ]];
    }
}
