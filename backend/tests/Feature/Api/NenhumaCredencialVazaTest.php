<?php

namespace Tests\Feature\Api;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Nenhuma resposta das consultas do dashboard expõe credenciais (Etapa 19, CLAUDE.md §14).
 *
 * Os $hidden dos Models cobrem token_hash (Dispositivo) e password (Usuario), mas NÃO são a
 * barreira: as respostas são montadas por mappers com lista explícita de campos
 * (LixeiraJson, LeituraJson, AlertaJson) e nenhum Model nem relacionamento é serializado
 * automaticamente. Este teste varre o JSON bruto, em todos os níveis, com um cenário em que
 * dispositivo, instalação, usuário e organização têm dados sensíveis.
 */
class NenhumaCredencialVazaTest extends TestCase
{
    use PreparaConsultas;
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;

    /** Chaves que nunca podem aparecer em nenhum nível de nenhuma resposta. */
    private const CHAVES_PROIBIDAS = [
        'token_hash', 'token', 'password', 'senha', 'remember_token', 'tag_rfid_uid', 'rfid',
        'peso_offset', 'peso_escala', 'cnpj', 'email', 'telefone', 'organizacao_id',
        'boot_count', 'sequencia',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->congelarRelogio();
        $this->prepararDuasOrganizacoes();

        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real', $this->antes('-3 minutes'), ['peso_offset' => 555111, 'peso_escala' => '3.1415']);
        $antiga = $this->instalar($this->novoDispositivo($this->orgA, 'ESP-VELHO', 'real'), $this->lixeiraA, $this->antes('-30 days'), $this->antes('-10 days'));
        $this->leitura($instalacao, $this->antes('-3 minutes'), 42, ['peso_raw' => 777]);
        $this->leitura($antiga, $this->antes('-12 days'), 11);
        $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-1 hour'));
        $this->alerta($this->lixeiraA, 'nivel_critico', $this->antes('-5 hours'), $this->antes('-4 hours'));

        // Dado sensível no usuário também: tag RFID.
        $this->adminA->forceFill(['tag_rfid_uid' => 'TAG-RFID-SECRETA-123'])->save();
    }

    /** @return array<string, array{0: string}> */
    public static function endpoints(): array
    {
        return [
            'lista de lixeiras' => ['/api/v1/lixeiras'],
            'detalhe da lixeira' => ['/api/v1/lixeiras/{lixeira}'],
            'histórico de leituras' => ['/api/v1/lixeiras/{lixeira}/leituras?de=2026-10-20T00:00:00Z&por_pagina=500'],
            'lista de alertas' => ['/api/v1/alertas'],
        ];
    }

    /** @return list<string> todas as chaves do JSON, em todos os níveis */
    private function chaves(mixed $json): array
    {
        if (! is_array($json)) {
            return [];
        }

        $chaves = [];
        foreach ($json as $chave => $valor) {
            if (is_string($chave)) {
                $chaves[] = $chave;
            }
            $chaves = array_merge($chaves, $this->chaves($valor));
        }

        return $chaves;
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('endpoints')]
    public function test_nenhuma_resposta_expoe_credenciais_nem_dados_sensiveis(string $caminho): void
    {
        $caminho = str_replace('{lixeira}', (string) $this->lixeiraA->id, $caminho);

        // Etapa 24: o superadmin não enxerga mais nada operacional (403). O pior caso para um vazamento
        // passa a ser o admin da organização, que vê tudo dela.
        $this->actingAs($this->superadmin, 'web')->getJson($caminho)->assertForbidden();
        $resposta = $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson($caminho)->assertOk();
        $corpo = $resposta->getContent();

        $this->assertNotSame([], $this->chaves($resposta->json()), 'a resposta devia ter conteúdo');

        foreach ($this->chaves($resposta->json()) as $chave) {
            $this->assertNotContains($chave, self::CHAVES_PROIBIDAS, "{$caminho}: a chave \"{$chave}\" não pode sair.");
        }

        // Os valores sensíveis também não, nem como texto solto.
        foreach ([self::HASH_SECRETO, 'TAG-RFID-SECRETA-123', '555111', '3.1415', $this->adminA->password, 'senha-de-teste-123'] as $segredo) {
            $this->assertStringNotContainsString($segredo, $corpo, "{$caminho}: valor sensível no corpo.");
        }
        $this->assertStringNotContainsString('teste.invalid', $corpo, "{$caminho}: e-mail de usuário no corpo.");
    }
}
