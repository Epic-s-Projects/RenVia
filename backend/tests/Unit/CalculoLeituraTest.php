<?php

namespace Tests\Unit;

use App\Models\Instalacao;
use App\Models\Lixeira;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Fórmulas dos derivados (CLAUDE.md §11.4, contrato §9) com models em memória:
 * nada é gravado nem lido do banco.
 */
class CalculoLeituraTest extends TestCase
{
    public static function ocupacoes(): array
    {
        return [
            // Exemplo do contrato §9.1: 188/580 = 32,4 % → 32.
            'exemplo do contrato' => [600, 20, 412, 32],
            // 65/2 = 32,5 → 33: meio-ponto sobe.
            'meio-ponto sobe' => [220, 20, 155, 33],
            // 64,6/2 → 32,25 → 32 (logo abaixo do meio-ponto).
            'abaixo do meio-ponto' => [220, 20, 156, 32],
            'vazia' => [600, 20, 600, 0],
            'cheia' => [600, 20, 20, 100],
            'abaixo da zona morta: clamp em 100' => [600, 20, 0, 100],
            'acima da altura útil: clamp em 0' => [600, 20, 9000, 0],
            // −0,5 % arredonda para −1 e o clamp leva a 0.
            'meio-ponto negativo' => [1000, 0, 1005, 0],
            // 0,5 % → 1.
            'meio-ponto perto de zero' => [1000, 0, 995, 1],
            // 99,5 % → 100.
            'meio-ponto perto de 100' => [1000, 0, 5, 100],
        ];
    }

    #[DataProvider('ocupacoes')]
    public function test_ocupacao(int $altura, int $zonaMorta, int $distancia, int $esperada): void
    {
        $lixeira = new Lixeira(['altura_util_mm' => $altura, 'zona_morta_mm' => $zonaMorta]);

        $this->assertSame($esperada, $lixeira->ocupacaoPara($distancia));
    }

    public static function pesos(): array
    {
        return [
            'cálculo válido' => [1000, '2000.0000', 5000, '2.000'],
            'escala menor que 1' => [0, '0.5000', 3, '6.000'],
            'dízima arredonda para 3 casas' => [100, '3.0000', 101, '0.333'],
            'meio-ponto sobe (0,0005)' => [0, '2000', 1, '0.001'],
            'meio-ponto sobe (1,0005)' => [0, '2000', 2001, '1.001'],
            'abaixo do meio-ponto (0,0004)' => [0, '2500', 1, '0.000'],
            'negativo vira 0' => [1000, '2000', 0, '0.000'],
            'negativo pequeno vira 0' => [1, '2000', 0, '0.000'],
            'exatamente 999,999' => [0, '1000', 999999, '999.999'],
            '999,9994 arredonda para 999,999' => [0, '10000', 9999994, '999.999'],
            '999,9995 arredonda para 1000 e vira NULL' => [0, '10000', 9999995, null],
            'acima do limite' => [0, '1', 1000, null],
            'sem peso_raw' => [0, '2000', null, null],
            'sem offset' => [null, '2000', 5000, null],
            'sem escala' => [0, null, 5000, null],
        ];
    }

    #[DataProvider('pesos')]
    public function test_peso_kg(?int $offset, ?string $escala, ?int $pesoRaw, ?string $esperado): void
    {
        $instalacao = new Instalacao(['peso_offset' => $offset, 'peso_escala' => $escala]);

        $this->assertSame($esperado, $instalacao->pesoKgPara($pesoRaw));
    }
}
