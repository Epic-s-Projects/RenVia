<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Regressão do bug de fuso (Etapa 13, CLAUDE.md §6).
 *
 * O Laravel envia datas ao banco como "Y-m-d H:i:s", SEM fuso. Se a sessão do PostgreSQL
 * não estiver em UTC (o postgresql.conf de cada máquina herda o fuso do Windows), o valor
 * UTC é lido como hora local e o instante gravado fica deslocado. A correção é
 * 'timezone' => 'UTC' na conexão pgsql de config/database.php. Estes testes falham se ela sumir.
 *
 * Usa clock_timestamp(), e não now(): dentro da transação do teste, now() fica congelado.
 */
class FusoHorarioTest extends TestCase
{
    use RefreshDatabase;

    /** Instante conhecido, sem frações de segundo (o formato do Laravel as descarta). */
    private const INSTANTE_ISO = '2026-01-15T12:00:00Z';

    private function criarOrganizacao(?CarbonImmutable $createdAt = null): Organizacao
    {
        $organizacao = new Organizacao([
            'nome' => 'Teste de fuso',
            'tipo' => 'universidade',
            'cnpj' => '11.222.333/0001-81',
            'email' => 'fuso@exemplo.invalid',
            'telefone' => '(00) 00000-0000',
            'cidade' => 'Araras',
            'estado' => 'SP',
        ]);

        // created_at não é fillable; atribuído direto, o Eloquent o mantém no INSERT.
        if ($createdAt !== null) {
            $organizacao->created_at = $createdAt;
        }

        $organizacao->save();

        return $organizacao;
    }

    public function test_sessao_do_banco_esta_em_utc(): void
    {
        $this->assertSame('UTC', DB::selectOne('show timezone')->TimeZone);
    }

    public function test_timestamp_gravado_pelo_eloquent_coincide_com_o_relogio_do_banco(): void
    {
        $organizacao = $this->criarOrganizacao();

        $diferenca = DB::selectOne(
            'select extract(epoch from created_at - clock_timestamp()) as s from organizacoes where id = ?',
            [$organizacao->id]
        )->s;

        $this->assertLessThan(5, abs((float) $diferenca), "Eloquent e PostgreSQL divergem em {$diferenca} s.");
    }

    public function test_binding_carbon_e_interpretado_como_o_mesmo_instante(): void
    {
        $diferenca = DB::selectOne(
            'select extract(epoch from ?::timestamptz - ?::timestamptz) as s',
            [CarbonImmutable::parse(self::INSTANTE_ISO), self::INSTANTE_ISO]
        )->s;

        $this->assertEquals(0, (float) $diferenca, "Binding Carbon deslocado em {$diferenca} s.");
    }

    public function test_round_trip_grava_e_encontra_pelo_mesmo_instante(): void
    {
        $instante = CarbonImmutable::parse(self::INSTANTE_ISO);
        $organizacao = $this->criarOrganizacao($instante);

        // Cenário da telemetria: gravar e depois filtrar por intervalo com Carbon.
        $this->assertTrue(
            Organizacao::whereKey($organizacao->id)
                ->where('created_at', '>=', $instante)
                ->where('created_at', '<=', $instante)
                ->exists(),
            'Registro não encontrado pelo mesmo instante com que foi gravado.'
        );

        // Sozinha, a busca acima NÃO detecta o bug: escrita e WHERE passam pelo mesmo formato
        // sem fuso e ficam deslocados igualmente. A referência abaixo não passa pelo Laravel:
        // o literal ISO com "Z" é interpretado pelo PostgreSQL pelo próprio offset.
        $this->assertTrue(
            Organizacao::whereKey($organizacao->id)
                ->whereRaw('created_at = ?::timestamptz', [self::INSTANTE_ISO])
                ->exists(),
            'O instante gravado pelo Eloquent difere do instante absoluto '.self::INSTANTE_ISO.'.'
        );
    }
}
