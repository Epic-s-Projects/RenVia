<?php

namespace Tests\Feature\Api;

use Illuminate\Testing\TestResponse;
use stdClass;

/**
 * Asserção do formato único de erro (contrato §4.1), verificada no JSON BRUTO.
 * assertJson() normaliza o JSON e aceitaria "detalhes": [] no lugar de {}.
 */
trait VerificaErroApi
{
    protected function assertErroApi(TestResponse $response, int $status, string $codigo): stdClass
    {
        $response->assertStatus($status);
        $this->assertStringStartsWith('application/json', (string) $response->headers->get('Content-Type'));

        $corpo = json_decode($response->getContent());

        $this->assertInstanceOf(stdClass::class, $corpo);
        $this->assertSame(['erro'], array_keys(get_object_vars($corpo)));
        $this->assertSame(['codigo', 'mensagem', 'detalhes'], array_keys(get_object_vars($corpo->erro)));
        $this->assertSame($codigo, $corpo->erro->codigo);
        $this->assertIsString($corpo->erro->mensagem);
        $this->assertNotSame('', $corpo->erro->mensagem);
        // Sem "assoc": objeto JSON vira stdClass e array JSON vira array PHP.
        $this->assertInstanceOf(stdClass::class, $corpo->erro->detalhes);

        return $corpo;
    }

    /** Erro sem detalhes: o conteúdo bruto precisa ter literalmente "detalhes":{}. */
    protected function assertErroApiSemDetalhes(TestResponse $response, int $status, string $codigo): void
    {
        $corpo = $this->assertErroApi($response, $status, $codigo);

        $this->assertSame([], get_object_vars($corpo->erro->detalhes));
        $this->assertStringContainsString('"detalhes":{}', $response->getContent());
    }
}
