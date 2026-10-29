<?php

namespace Tests\Feature;

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Organizacao;
use App\Services\TelemetriaService;
use Carbon\CarbonImmutable;
use Database\Seeders\LixeiraSeeder;
use Database\Seeders\OrganizacaoSeeder;
use Illuminate\Support\Facades\Hash;

/**
 * Cenário comum dos testes de telemetria: organização e lixeira dos seeders
 * (altura_util_mm = 260, zona_morta_mm = 20, intervalo_envio_s = 900), um dispositivo e
 * uma instalação ativa. O relógio do PHP fica congelado em AGORA, então recebido_em é
 * conhecido e os limites de plausibilidade podem ser testados com exatidão.
 *
 * Roda em renvia_test (phpunit.xml força DB_DATABASE). O segredo é fictício e nunca impresso.
 */
trait PreparaTelemetria
{
    /** 43 caracteres base64url, como o segredo real (contrato §2.3). Fictício. */
    protected const SEGREDO = 'segredoDeTesteFicticio_0123456789abcdefghij';

    /** recebido_em de todas as requisições dos testes (relógio congelado). */
    protected const AGORA = '2026-10-10T14:31:00Z';

    protected Organizacao $organizacao;

    protected Lixeira $lixeira;

    protected Dispositivo $dispositivo;

    protected Instalacao $instalacao;

    protected function prepararTelemetria(string $tipo = 'real', array $calibracao = []): void
    {
        $this->travelTo(CarbonImmutable::parse(self::AGORA));
        $this->seed([OrganizacaoSeeder::class, LixeiraSeeder::class]);

        $this->organizacao = Organizacao::where('cnpj', OrganizacaoSeeder::CNPJ)->firstOrFail();
        $this->lixeira = Lixeira::where('codigo', LixeiraSeeder::CODIGO)->firstOrFail();
        $this->dispositivo = $this->criarDispositivo('TESTE-001', $tipo);
        $this->instalacao = $this->instalar($this->dispositivo, $calibracao);
    }

    protected function criarDispositivo(string $codigo, string $tipo = 'real'): Dispositivo
    {
        return Dispositivo::create([
            'organizacao_id' => $this->organizacao->id,
            'codigo' => $codigo,
            'tipo' => $tipo,
            'token_hash' => Hash::make(self::SEGREDO),
            'firmware' => 'teste',
        ]);
    }

    protected function instalar(Dispositivo $dispositivo, array $campos = [], ?Lixeira $lixeira = null): Instalacao
    {
        return Instalacao::create(array_merge([
            'dispositivo_id' => $dispositivo->id,
            'lixeira_id' => ($lixeira ?? $this->lixeira)->id,
            'iniciada_em' => now()->subDays(60),
        ], $campos));
    }

    /** Item mínimo válido (contrato §5.3), medido 1 min antes de AGORA. 140 mm → 50 %. */
    protected function leitura(array $campos = []): array
    {
        return array_merge([
            'boot_count' => 1,
            'sequencia' => 0,
            'medido_em' => '2026-10-10T14:30:00Z',
            'distancia_mm' => 140,
            'rssi' => -67,
        ], $campos);
    }

    /** Chama o Service direto, sem HTTP. O envelope é o que o TelemetriaRequest deixaria passar. */
    protected function processar(array $leituras, array $envelope = []): array
    {
        return app(TelemetriaService::class)->processar(
            $this->dispositivo->fresh(),
            $this->instalacao->fresh(),
            ['leituras' => $leituras] + $envelope,
        );
    }

    protected function statusDos(array $resultado): array
    {
        return array_column($resultado['resultados'], 'status');
    }
}
