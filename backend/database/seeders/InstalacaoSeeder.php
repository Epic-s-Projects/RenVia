<?php

namespace Database\Seeders;

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Organizacao;
use Illuminate\Database\Seeder;
use RuntimeException;

/**
 * Vincula ESP32-001 a REN-001 (instalação ativa, sem calibração de peso).
 * Idempotente: se o par já tem a instalação ativa, não faz nada.
 */
class InstalacaoSeeder extends Seeder
{
    public function run(): void
    {
        $organizacao = Organizacao::where('cnpj', OrganizacaoSeeder::CNPJ)->firstOrFail();

        $lixeira = Lixeira::where('organizacao_id', $organizacao->id)
            ->where('codigo', LixeiraSeeder::CODIGO)->firstOrFail();
        $dispositivo = Dispositivo::where('organizacao_id', $organizacao->id)
            ->where('codigo', DispositivoSeeder::CODIGO)->firstOrFail();

        // Regra obrigatória do CLAUDE.md §7: o schema não impede vincular dispositivo e
        // lixeira de organizações diferentes, então a aplicação valida.
        if ((int) $dispositivo->organizacao_id !== (int) $lixeira->organizacao_id) {
            throw new RuntimeException('Dispositivo e lixeira pertencem a organizações diferentes.');
        }

        $ativaDoDispositivo = Instalacao::ativa()->where('dispositivo_id', $dispositivo->id)->first();
        $ativaDaLixeira = Instalacao::ativa()->where('lixeira_id', $lixeira->id)->first();

        if ($ativaDoDispositivo && $ativaDaLixeira && $ativaDoDispositivo->is($ativaDaLixeira)) {
            $this->command?->info('Instalação ativa já existe.');

            return;
        }

        // Um dos dois já está em outro vínculo ativo: erro claro em vez de violar o índice parcial.
        if ($ativaDoDispositivo || $ativaDaLixeira) {
            throw new RuntimeException(
                'Dispositivo ou lixeira já possuem instalação ativa com outro par; encerre-a antes de semear.'
            );
        }

        Instalacao::create([
            'dispositivo_id' => $dispositivo->id,
            'lixeira_id' => $lixeira->id,
            'iniciada_em' => now(),
            // peso_offset e peso_escala ficam NULL: módulo HX711 não instalado/calibrado.
            'observacao' => 'Instalação inicial de desenvolvimento.',
        ]);

        $this->command?->info('Instalação criada: '.DispositivoSeeder::CODIGO.' → '.LixeiraSeeder::CODIGO);
    }
}
