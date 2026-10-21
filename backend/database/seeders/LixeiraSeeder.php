<?php

namespace Database\Seeders;

use App\Models\Lixeira;
use App\Models\Organizacao;
use Illuminate\Database\Seeder;

/**
 * Cria a lixeira REN-001 (Arqplast CF10 10 L).
 * Idempotente: a chave natural é (organizacao_id, codigo).
 */
class LixeiraSeeder extends Seeder
{
    public const CODIGO = 'REN-001';

    public function run(): void
    {
        $organizacao = Organizacao::where('cnpj', OrganizacaoSeeder::CNPJ)->firstOrFail();

        $lixeira = Lixeira::firstOrCreate(
            ['organizacao_id' => $organizacao->id, 'codigo' => self::CODIGO],
            [
                'descricao' => 'Lixeira de teste - Arqplast CF10 10 L',

                // SENTINELA de "localização não definida", NÃO é uma coordenada real.
                // Latitude/longitude são NOT NULL no schema, então não dá para deixar vazio.
                // 0,0 (Null Island, no Atlântico) foi escolhido por ser reconhecível; uma
                // coordenada aproximada do campus pareceria plausível e seria tomada por real.
                // Atualizar quando o local de instalação da REN-001 for definido.
                // No dashboard com mapa (evolução futura), este ponto aparecerá fora de
                // qualquer contexto esperado. Isso é intencional.
                'latitude' => '0.000000',
                'longitude' => '0.000000',

                // GEOMETRIA PROVISÓRIA: são estimativas, a lixeira ainda não chegou.
                // - altura_util_mm deve ser MEDIDO fisicamente (da face do sensor até o
                //   fundo) e atualizado antes de qualquer calibração. Estimativa: ~280 mm de
                //   altura da CF10 menos ~20 mm de tampa e suporte do sensor.
                // - Mudar altura_util_mm depois invalida o ocupacao_pct de todas as leituras
                //   anteriores; elas precisariam ser recalculadas a partir de distancia_mm
                //   (é o cenário que motivou guardar o dado bruto).
                // - zona_morta_mm: o HC-SR04 fica instável abaixo de ~2 cm.
                // - volume_util_l: capacidade nominal; o volume útil real tende a ser menor.
                'altura_util_mm' => 260,
                'zona_morta_mm' => 20,
                'volume_util_l' => '10.00',
                // Limiares, histerese e intervalo de envio usam os defaults do schema.
            ]
        );

        $this->command?->info($lixeira->wasRecentlyCreated
            ? "Lixeira criada: {$lixeira->codigo}"
            : "Lixeira já existe: {$lixeira->codigo}");
    }
}
