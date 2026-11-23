<?php

namespace Tests\Feature;

use App\Models\Leitura;
use App\Models\Lixeira;
use App\Models\Usuario;
use App\Services\AlertaService;
use App\Services\ColetaService;
use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Tests\TestCase;

/**
 * Alertas de nível gravados de verdade (renvia_test), entrando pelo TelemetriaService como na
 * API (CLAUDE.md §12, contrato §5.4 e §8). A lógica de transição isolada fica em
 * Unit/AlertaTransicoesTest.
 *
 * ETAPA 34: UMA leitura abre e UMA leitura fecha (até a Etapa 33 eram 3 seguidas). A fronteira
 * temporal (leituras retroativas e coletas) passou a ser a única proteção contra dado antigo
 * reabrir alerta, e é o que a maior parte deste arquivo prova.
 *
 * Lixeira do seeder: 70/90/5, altura 260 mm, zona morta 20 mm. Instantes gravados são
 * conferidos contra literais ISO com "Z" interpretados pelo PostgreSQL.
 */
class AlertaServiceTest extends TestCase
{
    use PreparaTelemetria;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->prepararTelemetria();

        $this->assertSame(
            ['nivel_atencao' => [70, 65], 'nivel_critico' => [90, 85]],
            array_map(fn (array $l) => [$l['abre'], $l['fecha']], $this->lixeira->limiaresDeNivel())
        );
    }

    /** Distância que o backend converte exatamente nesta ocupação (conferida, não suposta). */
    private function distanciaPara(int $ocupacao): int
    {
        $distancia = (int) round(260 - $ocupacao * 2.4);
        $this->assertSame($ocupacao, $this->lixeira->ocupacaoPara($distancia), "distância para {$ocupacao} %");

        return $distancia;
    }

    /** Itens de 15 em 15 min a partir de $inicio, com sequência crescente. */
    private function serie(array $ocupacoes, string $inicio, int $boot = 1, int $sequencia = 0): array
    {
        $instante = CarbonImmutable::parse($inicio);
        $itens = [];

        foreach (array_values($ocupacoes) as $i => $ocupacao) {
            $itens[] = $this->leitura([
                'boot_count' => $boot,
                'sequencia' => $sequencia + $i,
                'medido_em' => $instante->addMinutes(15 * $i)->format('Y-m-d\TH:i:s\Z'),
                'distancia_mm' => $this->distanciaPara($ocupacao),
            ]);
        }

        return $itens;
    }

    /** Uma leitura só, com o instante e a sequência escolhidos. */
    private function umaLeitura(int $ocupacao, string $medidoEm, int $sequencia, int $boot = 1): array
    {
        return $this->leitura([
            'boot_count' => $boot,
            'sequencia' => $sequencia,
            'medido_em' => $medidoEm,
            'distancia_mm' => $this->distanciaPara($ocupacao),
        ]);
    }

    /**
     * Resumo dos alertas: [tipo, "boot.sequencia" da leitura de abertura, resolvido?].
     *
     * @return list<array{0: string, 1: string, 2: bool}>
     */
    private function alertas(): array
    {
        return DB::table('alertas as a')
            ->join('leituras as l', 'l.id', '=', 'a.leitura_abertura_id')
            ->orderBy('a.tipo')
            ->orderBy('a.id')
            ->get(['a.tipo', 'l.boot_count', 'l.sequencia', 'a.resolvido_em'])
            ->map(fn (object $a) => [$a->tipo, "{$a->boot_count}.{$a->sequencia}", $a->resolvido_em !== null])
            ->all();
    }

    /** @return list<string> tipos dos alertas abertos agora */
    private function abertos(): array
    {
        return DB::table('alertas')->whereNull('resolvido_em')->orderBy('tipo')->pluck('tipo')->all();
    }

    private function idDaLeitura(int $sequencia, int $boot = 1): int
    {
        return Leitura::where('instalacao_id', $this->instalacao->id)
            ->where('boot_count', $boot)
            ->where('sequencia', $sequencia)
            ->value('id');
    }

    private function alertaCom(string $tipo, string $coluna, string $instanteIso): bool
    {
        return DB::table('alertas')
            ->where('tipo', $tipo)
            ->whereRaw("{$coluna} = ?::timestamptz", [$instanteIso])
            ->exists();
    }

    /** Registra uma coleta manual pelo serviço real (resolve os alertas abertos até o instante). */
    private function coletar(string $ocorridaEm): void
    {
        $usuario = Usuario::create([
            'organizacao_id' => $this->organizacao->id,
            'name' => 'Operador de teste',
            'email' => 'operador-coleta@teste.local',
            'password' => 'senha-de-teste-123',
            'papel' => 'operador',
        ]);

        $resultado = app(ColetaService::class)->registrarManual($usuario, $this->lixeira, CarbonImmutable::parse($ocorridaEm));

        $this->assertTrue($resultado['nova'] ?? false, 'a coleta de teste foi registrada');
    }

    // ---------------------------------------------------------------- campos gravados

    public function test_abertura_e_resolucao_gravam_os_campos_da_leitura_que_decide(): void
    {
        $lote = $this->serie([95], '2026-10-10T13:00:00Z');
        $lote[0]['medido_em'] = '2026-10-10T13:30:00.123456Z';
        $this->processar($lote);

        $alertas = DB::table('alertas')->orderBy('tipo')->get();
        $this->assertSame(['nivel_atencao', 'nivel_critico'], $alertas->pluck('tipo')->all());
        $this->assertSame(['atencao', 'critico'], $alertas->pluck('severidade')->all());

        foreach ($alertas as $alerta) {
            $this->assertSame($this->lixeira->id, $alerta->lixeira_id);
            // A PRIMEIRA (e única) leitura é a que abre: nada de "3ª leitura".
            $this->assertSame($this->idDaLeitura(0), $alerta->leitura_abertura_id);
            $this->assertSame('95.00', $alerta->valor_disparo);
            $this->assertNull($alerta->resolvido_em);
            $this->assertNull($alerta->motivo_resolucao);
            $this->assertNull($alerta->reconhecido_em);
            $this->assertTrue($this->alertaCom($alerta->tipo, 'aberto_em', '2026-10-10T13:30:00.123456Z'));
            $this->assertTrue($this->alertaCom($alerta->tipo, 'created_at', self::AGORA));
            $this->assertTrue($this->alertaCom($alerta->tipo, 'updated_at', self::AGORA));
        }

        // Uma hora depois, UMA leitura vazia fecha os dois.
        $this->travelTo(CarbonImmutable::parse(self::AGORA)->addHour());
        $this->processar($this->serie([0], '2026-10-10T14:00:00Z', 1, 1));

        $this->assertSame(['histerese', 'histerese'], DB::table('alertas')->orderBy('tipo')->pluck('motivo_resolucao')->all());

        foreach (['nivel_atencao', 'nivel_critico'] as $tipo) {
            $this->assertTrue($this->alertaCom($tipo, 'resolvido_em', '2026-10-10T14:00:00Z'));
            $this->assertTrue($this->alertaCom($tipo, 'updated_at', '2026-10-10T15:31:00Z'));
            $this->assertTrue($this->alertaCom($tipo, 'created_at', self::AGORA));
            $this->assertTrue($this->alertaCom($tipo, 'aberto_em', '2026-10-10T13:30:00.123456Z'));
        }
    }

    // ---------------------------------------------------------------- uma leitura decide (Etapa 34)

    public function test_uma_leitura_abre_imediatamente_e_outra_igual_nao_duplica(): void
    {
        $this->processar($this->serie([95], '2026-10-10T13:00:00Z'));
        $this->assertSame([['nivel_atencao', '1.0', false], ['nivel_critico', '1.0', false]], $this->alertas());

        $this->processar($this->serie([96, 99], '2026-10-10T13:15:00Z', 1, 1));

        $this->assertSame([['nivel_atencao', '1.0', false], ['nivel_critico', '1.0', false]], $this->alertas());
        $this->assertSame(2, DB::table('alertas')->count());
    }

    public function test_atencao_abre_sozinha_com_uma_leitura_abaixo_do_critico(): void
    {
        $this->processar($this->serie([75], '2026-10-10T13:00:00Z'));

        $this->assertSame([['nivel_atencao', '1.0', false]], $this->alertas());
    }

    public function test_leitura_dentro_da_faixa_de_histerese_nao_muda_nada(): void
    {
        $this->processar($this->serie([95], '2026-10-10T12:00:00Z'));

        // 87, 86 e 89 estão entre 85 e 90: o crítico (e a atenção) seguem abertos.
        $this->processar($this->serie([87, 86, 89], '2026-10-10T12:15:00Z', 1, 1));
        $this->assertSame(['nivel_atencao', 'nivel_critico'], $this->abertos());

        // 80 fecha o crítico (< 85); 66 e 69 estão entre 65 e 70: a atenção segue aberta.
        $this->processar($this->serie([80, 66, 69], '2026-10-10T13:00:00Z', 1, 4));
        $this->assertSame(['nivel_atencao'], $this->abertos());

        // Fechada, a atenção NÃO reabre entre 65 e 69: precisa de >= 70.
        $this->processar($this->serie([40, 68, 66], '2026-10-10T14:00:00Z', 1, 7));
        $this->assertSame([], $this->abertos());
        $this->assertSame(2, DB::table('alertas')->count());
    }

    /** O roteiro do pedido: subida e descida, cada leitura mudando só o que deve. */
    public function test_subida_e_descida_gravam_um_episodio_por_tipo_sem_duplicar(): void
    {
        $roteiro = [
            [50, []],
            [75, ['nivel_atencao']],
            [95, ['nivel_atencao', 'nivel_critico']],
            [87, ['nivel_atencao', 'nivel_critico']],
            [80, ['nivel_atencao']],
            [60, []],
        ];

        foreach ($roteiro as $i => [$ocupacao, $esperados]) {
            $this->processar($this->serie([$ocupacao], CarbonImmutable::parse('2026-10-10T12:00:00Z')->addMinutes(15 * $i)->format('Y-m-d\TH:i:s\Z'), 1, $i));

            $this->assertSame($esperados, $this->abertos(), "abertos depois de {$ocupacao} %");
        }

        // Um episódio de cada tipo, ambos já fechados, abertos pela 1ª leitura que atingiu o limiar.
        $this->assertSame([['nivel_atencao', '1.1', true], ['nivel_critico', '1.2', true]], $this->alertas());
        $this->assertTrue($this->alertaCom('nivel_critico', 'resolvido_em', '2026-10-10T13:00:00Z')); // 80 % (< 85)
        $this->assertTrue($this->alertaCom('nivel_atencao', 'resolvido_em', '2026-10-10T13:15:00Z')); // 60 % (< 65)
    }

    public function test_saltos_75_para_30_fecha_e_30_para_95_abre_os_dois_sem_reabrir_os_antigos(): void
    {
        $this->processar($this->serie([75], '2026-10-10T12:00:00Z', 1, 0));
        $this->assertSame(['nivel_atencao'], $this->abertos());

        $this->processar($this->serie([30], '2026-10-10T12:15:00Z', 1, 1));
        $this->assertSame([], $this->abertos());

        $this->processar($this->serie([95], '2026-10-10T12:30:00Z', 1, 2));
        $this->assertSame(['nivel_atencao', 'nivel_critico'], $this->abertos());

        // O alerta de atenção antigo (fechado em 12:15) não foi tocado: o novo é OUTRO episódio.
        $this->assertSame([['nivel_atencao', '1.0', true], ['nivel_atencao', '1.2', false], ['nivel_critico', '1.2', false]], $this->alertas());
        $this->assertTrue($this->alertaCom('nivel_atencao', 'resolvido_em', '2026-10-10T12:15:00Z'));
    }

    public function test_lote_de_50_atravessando_normal_atencao_critico_normal(): void
    {
        $ocupacoes = array_merge(array_fill(0, 10, 50), array_fill(0, 3, 75), array_fill(0, 5, 95), array_fill(0, 32, 0));
        $this->assertCount(50, $ocupacoes);

        $resultado = $this->processar($this->serie($ocupacoes, '2026-10-10T02:00:00Z'));

        $this->assertSame(50, $resultado['resumo']['aceitas']);
        // Atenção abre na 1ª leitura de 75 (seq 10); crítico na 1ª de 95 (seq 13).
        $this->assertSame([['nivel_atencao', '1.10', true], ['nivel_critico', '1.13', true]], $this->alertas());
        // Os dois fecham na 1ª leitura vazia (seq 18 = 02:00 + 18 × 15 min).
        $this->assertTrue($this->alertaCom('nivel_atencao', 'resolvido_em', '2026-10-10T06:30:00Z'));
        $this->assertTrue($this->alertaCom('nivel_critico', 'resolvido_em', '2026-10-10T06:30:00Z'));
    }

    public function test_leitura_rejeitada_nao_e_avaliada(): void
    {
        $lote = $this->serie([50, 95, 50], '2026-10-10T13:00:00Z');
        $lote[1]['distancia_mm'] = -1;

        $this->assertSame(['aceita', 'rejeitada', 'aceita'], $this->statusDos($this->processar($lote)));
        $this->assertSame([], $this->alertas());
    }

    public function test_lixeira_inativa_avalia_normalmente(): void
    {
        $this->lixeira->update(['ativo' => false]);

        $this->processar($this->serie([95], '2026-10-10T13:00:00Z'));

        $this->assertCount(2, $this->alertas());
    }

    public function test_os_limiares_vem_da_lixeira_nao_do_codigo(): void
    {
        // 50/70 com histerese 10: atenção abre em 50 e fecha abaixo de 40; crítico abre em 70 e fecha abaixo de 60.
        $this->lixeira->forceFill(['limiar_atencao' => 50, 'limiar_critico' => 70, 'histerese_pct' => 10])->save();

        $this->processar($this->serie([55], '2026-10-10T13:00:00Z'));
        $this->assertSame(['nivel_atencao'], $this->abertos());

        $this->processar($this->serie([75], '2026-10-10T13:15:00Z', 1, 1));
        $this->assertSame(['nivel_atencao', 'nivel_critico'], $this->abertos());

        $this->processar($this->serie([45], '2026-10-10T13:30:00Z', 1, 2)); // < 60 fecha o crítico; 45 >= 40 mantém a atenção
        $this->assertSame(['nivel_atencao'], $this->abertos());
    }

    // ---------------------------------------------------------------- retroativas (contrato §5.4, regra c)

    public function test_lote_antigo_com_lixeira_ja_mais_vazia_grava_e_nao_abre_alerta(): void
    {
        $this->processar($this->serie([40], '2026-10-10T14:00:00Z'));

        // Store-and-forward: 95 % de 3 horas atrás, chegando depois.
        $resultado = $this->processar($this->serie([95, 95, 95], '2026-10-10T11:00:00Z', 2));

        $this->assertSame(['aceita', 'aceita', 'aceita'], $this->statusDos($resultado));
        $this->assertSame(4, Leitura::count());
        $this->assertSame([], $this->alertas());
    }

    public function test_leitura_antiga_que_chega_depois_nao_reabre_alerta_ja_encerrado(): void
    {
        $this->processar($this->serie([95, 40], '2026-10-10T13:00:00Z')); // abre às 13:00 e fecha às 13:15
        $this->assertSame([], $this->abertos());

        // Uma leitura de 12:00 (95 %) chega atrasada: é histórico, não pode reabrir nada.
        $this->processar([$this->umaLeitura(95, '2026-10-10T12:00:00Z', 9)]);

        $this->assertSame([], $this->abertos());
        $this->assertSame(2, DB::table('alertas')->count());
        $this->assertSame(3, Leitura::count());
    }

    public function test_leitura_antiga_que_chega_depois_nao_fecha_alerta_aberto(): void
    {
        $this->processar($this->serie([95], '2026-10-10T14:00:00Z'));
        $antes = DB::table('alertas')->orderBy('id')->get()->all();

        // 20 % de 11:00, atrasada: não fecha o alerta que está aberto por causa de 14:00.
        $this->processar([$this->umaLeitura(20, '2026-10-10T11:00:00Z', 9)]);

        $this->assertEquals($antes, DB::table('alertas')->orderBy('id')->get()->all());
        $this->assertSame(['nivel_atencao', 'nivel_critico'], $this->abertos());
    }

    public function test_lote_misto_so_a_parte_posterior_a_fronteira_avalia(): void
    {
        $this->processar($this->serie([40], '2026-10-10T14:00:00Z'));

        // 3 leituras de 95 % ANTES da fronteira (14:00) e 2 depois. Só as posteriores contam: o alerta
        // abre na PRIMEIRA delas (14:05, seq 3), e nenhuma das antigas pode abrir (seq 0 a 2 do boot 2).
        $lote = array_merge(
            $this->serie([95, 95, 95], '2026-10-10T13:00:00Z', 2),
            [
                $this->umaLeitura(95, '2026-10-10T14:05:00Z', 3, 2),
                $this->umaLeitura(95, '2026-10-10T14:10:00Z', 4, 2),
            ],
        );

        $this->assertSame(array_fill(0, 5, 'aceita'), $this->statusDos($this->processar($lote)));

        $this->assertSame([['nivel_atencao', '2.3', false], ['nivel_critico', '2.3', false]], $this->alertas());
        $this->assertTrue($this->alertaCom('nivel_atencao', 'aberto_em', '2026-10-10T14:05:00Z'));
    }

    // ---------------------------------------------------------------- lote fora de ordem

    public function test_lote_fora_de_ordem_e_avaliado_em_ordem_cronologica(): void
    {
        // Chega embaralhado: 13:30 (50 %), 13:00 (95 %), 13:15 (40 %). Em ordem de chegada o último seria 40 %
        // e nada abriria às 13:00; em ordem de medido_em, 95 abre, 40 fecha e 50 não muda nada.
        $lote = [
            $this->umaLeitura(50, '2026-10-10T13:30:00Z', 2),
            $this->umaLeitura(95, '2026-10-10T13:00:00Z', 0),
            $this->umaLeitura(40, '2026-10-10T13:15:00Z', 1),
        ];

        $this->assertSame(['aceita', 'aceita', 'aceita'], $this->statusDos($this->processar($lote)));

        $this->assertSame([['nivel_atencao', '1.0', true], ['nivel_critico', '1.0', true]], $this->alertas());
        $this->assertTrue($this->alertaCom('nivel_atencao', 'aberto_em', '2026-10-10T13:00:00Z'));
        $this->assertTrue($this->alertaCom('nivel_atencao', 'resolvido_em', '2026-10-10T13:15:00Z'));
        $this->assertSame([], $this->abertos());
    }

    public function test_lote_fora_de_ordem_com_parte_antiga_so_avalia_a_parte_posterior(): void
    {
        $this->processar($this->serie([40], '2026-10-10T14:00:00Z'));

        // 14:20 (95), 13:00 (95, antiga), 14:10 (50): a antiga é ignorada pelos alertas, 14:10 não muda nada, 14:20 abre.
        $lote = [
            $this->umaLeitura(95, '2026-10-10T14:20:00Z', 12, 2),
            $this->umaLeitura(95, '2026-10-10T13:00:00Z', 10, 2),
            $this->umaLeitura(50, '2026-10-10T14:10:00Z', 11, 2),
        ];

        $this->processar($lote);

        $this->assertSame([['nivel_atencao', '2.12', false], ['nivel_critico', '2.12', false]], $this->alertas());
    }

    // ---------------------------------------------------------------- coletas na fronteira (Etapa 34)

    public function test_leitura_medida_antes_da_coleta_nao_recria_o_alerta_que_a_coleta_encerrou(): void
    {
        $this->processar($this->serie([95], '2026-10-10T13:00:00Z'));
        $this->coletar('2026-10-10T13:45:00Z');

        $this->assertSame([], $this->abertos());
        $this->assertSame(['coleta', 'coleta'], DB::table('alertas')->orderBy('tipo')->pluck('motivo_resolucao')->all());

        // Fila do ESP32 chegando depois da coleta: leituras de 13:15 e 13:30 (95 %), POSTERIORES à última
        // leitura conhecida (13:00) mas ANTERIORES à coleta (13:45). Sem a coleta na fronteira, abririam alerta.
        $this->processar($this->serie([95, 95], '2026-10-10T13:15:00Z', 1, 1));

        $this->assertSame([], $this->abertos());
        $this->assertSame(2, DB::table('alertas')->count());
        $this->assertSame(3, Leitura::count(), 'as leituras antigas ficam no histórico');
    }

    public function test_leitura_posterior_a_coleta_abre_alerta_novo_e_nao_toca_o_encerrado(): void
    {
        $this->processar($this->serie([95], '2026-10-10T13:00:00Z'));
        $this->coletar('2026-10-10T13:45:00Z');
        $encerrados = DB::table('alertas')->orderBy('id')->get()->all();

        // A coleta foi registrada, mas a próxima leitura (14:00) continua cheia: episódio NOVO.
        $this->processar([$this->umaLeitura(95, '2026-10-10T14:00:00Z', 1)]);

        $this->assertSame(['nivel_atencao', 'nivel_critico'], $this->abertos());
        $this->assertSame(4, DB::table('alertas')->count());
        $this->assertEquals($encerrados, DB::table('alertas')->orderBy('id')->limit(2)->get()->all(), 'o episódio encerrado pela coleta não mudou');
        $this->assertTrue(DB::table('alertas')->whereNull('resolvido_em')->where('tipo', 'nivel_critico')->whereRaw("aberto_em = '2026-10-10T14:00:00Z'::timestamptz")->exists());
    }

    public function test_leitura_posterior_a_coleta_e_baixa_nao_abre_nada(): void
    {
        $this->processar($this->serie([95], '2026-10-10T13:00:00Z'));
        $this->coletar('2026-10-10T13:45:00Z');

        $this->processar([$this->umaLeitura(20, '2026-10-10T14:00:00Z', 1)]);

        $this->assertSame([], $this->abertos());
        $this->assertSame(2, DB::table('alertas')->count());
    }

    public function test_coleta_retroativa_anterior_a_ultima_leitura_nao_desloca_a_fronteira(): void
    {
        $this->processar($this->serie([40, 40], '2026-10-10T13:00:00Z')); // 13:00 e 13:15
        $this->coletar('2026-10-10T13:05:00Z'); // coleta ANTERIOR à última leitura

        // A fronteira continua sendo a última leitura (13:15): uma leitura de 13:20 avalia normalmente.
        $this->processar([$this->umaLeitura(95, '2026-10-10T13:20:00Z', 5)]);

        $this->assertSame(['nivel_atencao', 'nivel_critico'], $this->abertos());
    }

    // ---------------------------------------------------------------- duplicadas (contrato §8)

    public function test_duplicada_com_valor_alto_nao_reavalia(): void
    {
        $this->processar($this->serie([50, 50], '2026-10-10T14:00:00Z'));

        // As chaves 1.0 e 1.1 voltam com 95 %: são duplicadas e o valor novo é descartado.
        $resultado = $this->processar($this->serie([95, 95, 40], '2026-10-10T14:00:00Z'));

        $this->assertSame(['duplicada', 'duplicada', 'aceita'], $this->statusDos($resultado));
        $this->assertSame([], $this->alertas());
    }

    public function test_reenvio_de_lote_que_abriu_alertas_nao_muda_nada(): void
    {
        $abriu = $this->serie([95], '2026-10-10T12:00:00Z');
        $this->processar($abriu);
        $this->processar($this->serie([0], '2026-10-10T12:45:00Z', 1, 1));
        $antes = DB::table('alertas')->orderBy('id')->get()->all();

        $this->travelTo(CarbonImmutable::parse(self::AGORA)->addMinutes(9));
        $this->assertSame(['duplicada'], $this->statusDos($this->processar($abriu)));

        $this->assertEquals($antes, DB::table('alertas')->orderBy('id')->get()->all());
        $this->assertSame([['nivel_atencao', '1.0', true], ['nivel_critico', '1.0', true]], $this->alertas());
    }

    // ---------------------------------------------------------------- banco

    public function test_indice_unico_impede_dois_alertas_abertos_do_mesmo_tipo_na_lixeira(): void
    {
        $alerta = fn () => DB::table('alertas')->insert([
            'lixeira_id' => $this->lixeira->id,
            'tipo' => 'nivel_critico',
            'severidade' => 'critico',
            'aberto_em' => self::AGORA,
            'valor_disparo' => 95,
        ]);

        $alerta();

        try {
            $alerta();
            $this->fail('O segundo alerta aberto deveria ter sido recusado.');
        } catch (QueryException $e) {
            $this->assertSame('23505', $e->errorInfo[0]);
            $this->assertStringContainsString('uq_alertas_aberto', $e->getMessage());
        }
    }

    // ---------------------------------------------------------------- falha na avaliação

    public function test_falha_na_avaliacao_grava_as_leituras_registra_log_e_o_proximo_lote_recupera(): void
    {
        // Na 1ª chamada grava um alerta e lança: o savepoint precisa desfazer o alerta.
        $this->app->instance(AlertaService::class, new class extends AlertaService
        {
            private int $chamadas = 0;

            public function avaliar(Lixeira $lixeira, array $aceitas): void
            {
                if (++$this->chamadas === 1) {
                    DB::table('alertas')->insert([
                        'lixeira_id' => $lixeira->id,
                        'tipo' => 'nivel_critico',
                        'severidade' => 'critico',
                        'aberto_em' => '2026-10-10T13:30:00Z',
                    ]);

                    throw new RuntimeException('falha simulada no AlertaService');
                }

                parent::avaliar($lixeira, $aceitas);
            }
        });
        Log::spy();

        $resultado = $this->processar($this->serie([95, 95, 95], '2026-10-10T13:00:00Z'));

        $this->assertSame(['aceita', 'aceita', 'aceita'], $this->statusDos($resultado));
        $this->assertSame(3, Leitura::count());
        $this->assertSame(-67, $this->dispositivo->fresh()->rssi);
        $this->assertSame(0, DB::table('alertas')->count());
        Log::shouldHaveReceived('error')->once()->withArgs(fn (string $mensagem) => str_contains($mensagem, 'Alertas'));

        // Próximo lote: o estado é derivado do banco, então a leitura seguinte, posterior à fronteira, abre.
        $this->processar($this->serie([95], '2026-10-10T13:45:00Z', 1, 3));

        $this->assertSame([['nivel_atencao', '1.3', false], ['nivel_critico', '1.3', false]], $this->alertas());
    }

    // ---------------------------------------------------------------- troca de dispositivo

    public function test_o_alerta_e_a_fronteira_continuam_entre_instalacoes_da_mesma_lixeira(): void
    {
        $this->processar($this->serie([95], '2026-10-10T13:00:00Z'));

        // Troca do ESP32: encerra a instalação antiga e instala outro dispositivo na MESMA lixeira.
        $this->instalacao->update(['encerrada_em' => now()]);
        $this->dispositivo = $this->criarDispositivo('TESTE-002');
        $this->instalacao = $this->instalar($this->dispositivo);

        // O alerta é da lixeira: outra leitura alta do dispositivo novo NÃO abre um segundo.
        $this->processar($this->serie([95], '2026-10-10T13:30:00Z'));
        $this->assertSame(2, DB::table('alertas')->where('lixeira_id', $this->lixeira->id)->whereNull('resolvido_em')->count());
        $this->assertSame([DB::table('leituras')->orderBy('id')->value('id')], DB::table('alertas')->pluck('leitura_abertura_id')->unique()->map(fn ($i) => (int) $i)->all());

        // E a fronteira atravessa a troca: uma leitura baixa e ANTIGA do dispositivo novo (12:00) não fecha nada.
        $this->processar([$this->umaLeitura(10, '2026-10-10T12:00:00Z', 7)]);
        $this->assertSame(['nivel_atencao', 'nivel_critico'], $this->abertos());
    }
}
