<?php

namespace Tests\Feature\Api;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use RuntimeException;
use Tests\TestCase;

/**
 * Formato único de erro em toda rota da API (contrato §4.1 e §4.2).
 * As requisições usam get()/post() sem "Accept: application/json" de propósito.
 */
class ErrosApiTest extends TestCase
{
    use VerificaErroApi;

    public function test_rota_inexistente_em_v1_devolve_404_no_formato_do_contrato(): void
    {
        $this->assertErroApiSemDetalhes($this->get('/api/v1/nao-existe'), 404, 'rota_nao_encontrada');
    }

    public function test_rota_inexistente_fora_de_v1_tambem_usa_o_formato_do_contrato(): void
    {
        $this->assertErroApiSemDetalhes($this->get('/api/qualquer-coisa'), 404, 'rota_nao_encontrada');
    }

    public function test_metodo_errado_devolve_405_com_cabecalho_allow(): void
    {
        $response = $this->post('/api/v1/health');

        $this->assertErroApiSemDetalhes($response, 405, 'metodo_nao_permitido');
        $this->assertStringContainsString('GET', (string) $response->headers->get('Allow'));
    }

    public function test_excecao_nao_tratada_devolve_500_sem_expor_detalhes_internos(): void
    {
        config(['app.debug' => true]);
        Route::get('/api/v1/_teste/falha', fn () => throw new RuntimeException('detalhe interno sigiloso'));

        $response = $this->get('/api/v1/_teste/falha');

        $this->assertErroApiSemDetalhes($response, 500, 'erro_interno');
        $this->assertStringNotContainsString('detalhe interno sigiloso', $response->getContent());
        $this->assertStringNotContainsString('trace', $response->getContent());
    }

    public function test_erro_de_validacao_devolve_422_com_detalhes_por_campo(): void
    {
        Route::post('/api/v1/_teste/validacao', fn (Request $request) => $request->validate(['tipo' => 'required']));

        $response = $this->post('/api/v1/_teste/validacao', []);

        $corpo = $this->assertErroApi($response, 422, 'validacao_falhou');
        $this->assertIsArray($corpo->erro->detalhes->tipo);
    }

    public function test_rota_web_continua_fora_do_formato_da_api(): void
    {
        $this->get('/nao-existe-na-web')->assertNotFound()->assertDontSee('"erro"', false);
    }
}
