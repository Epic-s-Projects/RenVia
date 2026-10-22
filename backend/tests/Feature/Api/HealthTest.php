<?php

namespace Tests\Feature\Api;

use Tests\TestCase;

class HealthTest extends TestCase
{
    public function test_health_responde_ok_sem_autenticacao_e_sem_accept_json(): void
    {
        // get() não envia "Accept: application/json"; a API responde JSON mesmo assim.
        $response = $this->get('/api/v1/health');

        $response->assertOk();
        $this->assertStringStartsWith('application/json', (string) $response->headers->get('Content-Type'));
        $this->assertSame('{"status":"ok"}', $response->getContent());
    }
}
