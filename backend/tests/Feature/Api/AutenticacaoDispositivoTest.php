<?php

namespace Tests\Feature\Api;

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Organizacao;
use Database\Seeders\LixeiraSeeder;
use Database\Seeders\OrganizacaoSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Middleware AutenticarDispositivo via GET /api/v1/dispositivo (contrato §2, §3 e §5.7).
 * Roda em renvia_test (phpunit.xml força DB_DATABASE). Segredos são fictícios e nunca impressos.
 */
class AutenticacaoDispositivoTest extends TestCase
{
    use RefreshDatabase;
    use VerificaErroApi;

    /** 43 caracteres base64url, como o segredo real (contrato §2.3). Fictício. */
    private const SEGREDO = 'segredoDeTesteFicticio_0123456789abcdefghij';

    private const OUTRO_SEGREDO = 'outroSegredoFicticioXYZ-0123456789abcdefghi';

    private Organizacao $organizacao;

    private Lixeira $lixeira;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed([OrganizacaoSeeder::class, LixeiraSeeder::class]);

        $this->organizacao = Organizacao::where('cnpj', OrganizacaoSeeder::CNPJ)->firstOrFail();
        $this->lixeira = Lixeira::where('codigo', LixeiraSeeder::CODIGO)->firstOrFail();
    }

    private function criarDispositivo(bool $ativo = true): Dispositivo
    {
        return Dispositivo::create([
            'organizacao_id' => $this->organizacao->id,
            'codigo' => 'TESTE-001',
            'tipo' => 'real',
            'token_hash' => Hash::make(self::SEGREDO),
            'firmware' => 'teste',
            'ativo' => $ativo,
        ]);
    }

    private function instalar(Dispositivo $dispositivo, bool $encerrada = false): Instalacao
    {
        return Instalacao::create([
            'dispositivo_id' => $dispositivo->id,
            'lixeira_id' => $this->lixeira->id,
            'iniciada_em' => now()->subDays(2),
            'encerrada_em' => $encerrada ? now()->subDay() : null,
        ]);
    }

    private function requisitar(?string $authorization)
    {
        $headers = $authorization === null ? [] : ['Authorization' => $authorization];

        // get() sem "Accept: application/json": a API deve responder JSON mesmo assim.
        return $this->get('/api/v1/dispositivo', $headers);
    }

    public function test_token_valido_responde_200_com_dispositivo_e_lixeira_vinculada(): void
    {
        $dispositivo = $this->criarDispositivo();
        $instalacao = $this->instalar($dispositivo);

        $response = $this->requisitar("Bearer {$dispositivo->id}.".self::SEGREDO);

        $response->assertOk()->assertExactJson([
            'dispositivo' => ['id' => $dispositivo->id, 'codigo' => 'TESTE-001', 'tipo' => 'real'],
            'instalacao' => ['id' => $instalacao->id, 'lixeira' => ['codigo' => LixeiraSeeder::CODIGO]],
        ]);
        $this->assertStringNotContainsString('token_hash', $response->getContent());
    }

    public function test_esquema_bearer_ignora_maiusculas_e_minusculas(): void
    {
        $dispositivo = $this->criarDispositivo();
        $this->instalar($dispositivo);

        $this->requisitar("bearer {$dispositivo->id}.".self::SEGREDO)->assertOk();
    }

    public function test_requisicao_autenticada_atualiza_ultimo_contato_sem_alterar_updated_at(): void
    {
        $dispositivo = $this->criarDispositivo();
        $this->instalar($dispositivo);
        $this->assertNull($dispositivo->ultimo_contato_em);
        $updatedAntes = $dispositivo->fresh()->updated_at;

        $this->requisitar("Bearer {$dispositivo->id}.".self::SEGREDO)->assertOk();

        $depois = $dispositivo->fresh();
        $this->assertNotNull($depois->ultimo_contato_em);
        $this->assertLessThan(60, abs($depois->ultimo_contato_em->diffInSeconds(now())));
        $this->assertTrue($depois->updated_at->equalTo($updatedAntes));
    }

    public function test_sem_cabecalho_authorization_responde_401(): void
    {
        $this->assertErroApiSemDetalhes($this->requisitar(null), 401, 'nao_autenticado');
    }

    public static function cabecalhosMalformados(): array
    {
        // {id} é trocado pelo id real do dispositivo criado no teste.
        return [
            'sem Bearer' => ['{id}.'.self::SEGREDO],
            'outro esquema' => ['Basic {id}.'.self::SEGREDO],
            'Bearer vazio' => ['Bearer '],
            'sem ponto' => ['Bearer {id}'.self::SEGREDO],
            'id não numérico' => ['Bearer abc.'.self::SEGREDO],
            'id negativo' => ['Bearer -{id}.'.self::SEGREDO],
            'id zero' => ['Bearer 0.'.self::SEGREDO],
            'id maior que BIGINT' => ['Bearer 99999999999999999999.'.self::SEGREDO],
            'segredo curto' => ['Bearer {id}.segredo_errado'],
            'segredo com caractere inválido' => ['Bearer {id}.'.substr(self::SEGREDO, 0, 42).'.'],
            'espaço extra no fim' => ['Bearer {id}.'.self::SEGREDO.' '],
            'quebra de linha no fim' => ['Bearer {id}.'.self::SEGREDO."\n"],
        ];
    }

    #[DataProvider('cabecalhosMalformados')]
    public function test_cabecalho_malformado_responde_401(string $authorization): void
    {
        $dispositivo = $this->criarDispositivo();
        $this->instalar($dispositivo);

        $response = $this->requisitar(str_replace('{id}', (string) $dispositivo->id, $authorization));

        $this->assertErroApiSemDetalhes($response, 401, 'nao_autenticado');
        $this->assertNull($dispositivo->fresh()->ultimo_contato_em);
    }

    public function test_id_inexistente_responde_401(): void
    {
        $dispositivo = $this->criarDispositivo();
        $inexistente = $dispositivo->id + 1000;

        $this->assertErroApiSemDetalhes(
            $this->requisitar("Bearer {$inexistente}.".self::SEGREDO), 401, 'nao_autenticado'
        );
    }

    public function test_segredo_incorreto_responde_401_e_nao_registra_contato(): void
    {
        $dispositivo = $this->criarDispositivo();
        $this->instalar($dispositivo);

        $response = $this->requisitar("Bearer {$dispositivo->id}.".self::OUTRO_SEGREDO);

        $this->assertErroApiSemDetalhes($response, 401, 'nao_autenticado');
        $this->assertNull($dispositivo->fresh()->ultimo_contato_em);
    }

    public function test_os_tres_casos_de_401_tem_resposta_identica(): void
    {
        $dispositivo = $this->criarDispositivo();
        $this->instalar($dispositivo);

        $semCabecalho = $this->requisitar(null);
        $idInexistente = $this->requisitar('Bearer '.($dispositivo->id + 1000).'.'.self::SEGREDO);
        $segredoErrado = $this->requisitar("Bearer {$dispositivo->id}.".self::OUTRO_SEGREDO);

        $this->assertSame($semCabecalho->getContent(), $idInexistente->getContent());
        $this->assertSame($semCabecalho->getContent(), $segredoErrado->getContent());
        $this->assertSame($semCabecalho->getStatusCode(), $idInexistente->getStatusCode());
        $this->assertSame($semCabecalho->getStatusCode(), $segredoErrado->getStatusCode());
    }

    public function test_dispositivo_inativo_responde_403_e_nao_registra_contato(): void
    {
        $dispositivo = $this->criarDispositivo(ativo: false);
        $this->instalar($dispositivo);

        $response = $this->requisitar("Bearer {$dispositivo->id}.".self::SEGREDO);

        $this->assertErroApiSemDetalhes($response, 403, 'dispositivo_inativo');
        // Contrato §5.7: só dispositivo ATIVO registra contato.
        $this->assertNull($dispositivo->fresh()->ultimo_contato_em);
    }

    public function test_dispositivo_nunca_instalado_responde_409_e_registra_contato(): void
    {
        $dispositivo = $this->criarDispositivo();

        $response = $this->requisitar("Bearer {$dispositivo->id}.".self::SEGREDO);

        $this->assertErroApiSemDetalhes($response, 409, 'sem_instalacao_ativa');
        // Contrato §5.7: o 409 também prova que o dispositivo está vivo.
        $this->assertNotNull($dispositivo->fresh()->ultimo_contato_em);
    }

    public function test_dispositivo_com_instalacao_encerrada_responde_409(): void
    {
        $dispositivo = $this->criarDispositivo();
        $this->instalar($dispositivo, encerrada: true);

        $this->assertErroApiSemDetalhes(
            $this->requisitar("Bearer {$dispositivo->id}.".self::SEGREDO), 409, 'sem_instalacao_ativa'
        );
    }
}
