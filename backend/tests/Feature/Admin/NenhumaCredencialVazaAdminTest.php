<?php

namespace Tests\Feature\Admin;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Nenhuma resposta das rotas administrativas de LEITURA expõe credenciais (Etapa 20, CLAUDE.md §14).
 * Como nas consultas da Etapa 19, as respostas saem de mappers com lista explícita de campos; este
 * teste varre o JSON bruto, em todos os níveis, com dados sensíveis plantados.
 *
 * (O token do dispositivo em claro aparece de propósito UMA vez, na criação e na rotação: isso é
 * coberto por DispositivosAdminTest.)
 */
class NenhumaCredencialVazaAdminTest extends TestCase
{
    use PreparaConsultas;
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;

    /** Chaves que nunca saem em rota administrativa de leitura. */
    private const CHAVES_PROIBIDAS = ['token_hash', 'token', 'password', 'senha', 'remember_token', 'tag_rfid_uid', 'rfid'];

    public function test_rotas_administrativas_de_leitura_nao_expoem_credenciais(): void
    {
        $this->congelarRelogio();
        $this->prepararDuasOrganizacoes();

        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A');
        $this->leitura($instalacao, $this->antes('-15 minutes'), 50);
        $this->adminA->forceFill(['tag_rfid_uid' => 'TAG-RFID-SECRETA'])->save();
        $this->outroNavegador()->actingAs($this->operadorA, 'web')->postJson("/api/v1/lixeiras/{$this->lixeiraA->id}/coletas")->assertCreated();
        DB::table('coletas')->update(['tag_rfid_uid' => 'TAG-NA-COLETA']);

        $valoresProibidos = [self::HASH_SECRETO, 'TAG-RFID-SECRETA', 'TAG-NA-COLETA', '$2y$'];

        // Etapa 24: as rotas operacionais e de usuários são vistas pelo ADMIN da organização (o
        // superadmin recebe 403 nelas); as institucionais, pelo superadmin.
        foreach ([
            ['/api/v1/dispositivos', $this->adminA],
            ["/api/v1/dispositivos/{$instalacao->dispositivo_id}", $this->adminA],
            ["/api/v1/instalacoes/{$instalacao->id}", $this->adminA],
            ["/api/v1/lixeiras/{$this->lixeiraA->id}/instalacoes", $this->adminA],
            ["/api/v1/lixeiras/{$this->lixeiraA->id}/coletas", $this->adminA],
            ['/api/v1/usuarios', $this->adminA],
            ["/api/v1/usuarios/{$this->operadorA->id}", $this->adminA],
            ['/api/v1/organizacoes', $this->superadmin],
            ["/api/v1/organizacoes/{$this->orgA->id}", $this->superadmin],
        ] as [$rota, $quem]) {
            $resposta = $this->outroNavegador()->actingAs($quem, 'web')->getJson($rota)->assertOk();

            $chaves = [];
            $this->coletarChaves($resposta->json(), $chaves);

            foreach (self::CHAVES_PROIBIDAS as $chave) {
                $this->assertNotContains($chave, $chaves, "{$rota} expôs a chave {$chave}.");
            }
            foreach ($valoresProibidos as $valor) {
                $this->assertStringNotContainsString($valor, $resposta->getContent(), "{$rota} expôs um valor sensível.");
            }
        }
    }

    private function coletarChaves(mixed $valor, array &$chaves): void
    {
        if (! is_array($valor)) {
            return;
        }

        foreach ($valor as $chave => $filho) {
            if (is_string($chave)) {
                $chaves[] = $chave;
            }
            $this->coletarChaves($filho, $chaves);
        }
    }
}
