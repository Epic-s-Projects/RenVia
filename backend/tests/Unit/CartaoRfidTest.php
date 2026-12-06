<?php

namespace Tests\Unit;

use App\Services\CartaoRfid;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** Formato do UID de cartão RFID (Etapa 41). Função pura, sem banco. */
class CartaoRfidTest extends TestCase
{
    /** @return array<string, array{0: string, 1: string}> */
    public static function validos(): array
    {
        return [
            '4 bytes' => ['769F8C06', '769F8C06'],
            '4 bytes em minúsculas' => ['6c12db06', '6C12DB06'],
            'misto' => ['6c12DB06', '6C12DB06'],
            '7 bytes' => ['04A3B2C1D2E3F4', '04A3B2C1D2E3F4'],
            '10 bytes' => ['04A3B2C1D2E3F4A5B6C7', '04A3B2C1D2E3F4A5B6C7'],
        ];
    }

    #[DataProvider('validos')]
    public function test_uid_valido_e_normalizado_para_maiusculas(string $entrada, string $esperado): void
    {
        $this->assertSame($esperado, CartaoRfid::normalizar($entrada));
    }

    /** @return array<string, array{0: mixed}> */
    public static function invalidos(): array
    {
        return [
            'null' => [null],
            'vazio' => [''],
            '7 caracteres' => ['769F8C0'],
            '9 caracteres' => ['769F8C061'],
            '12 caracteres' => ['769F8C06769F'],
            '22 caracteres' => ['04A3B2C1D2E3F4A5B6C7D8'],
            'não hexadecimal' => ['769F8C0Z'],
            'separador dois pontos' => ['76:9F:8C:06'],
            'separador hífen' => ['76-9F-8C-06'],
            'espaço no início' => [' 769F8C06'],
            'espaço no fim' => ['769F8C06 '],
            'quebra de linha no fim' => ["769F8C06\n"],
            'prefixo 0x' => ['0x769F8C06'],
            'inteiro' => [76988006],
            'float' => [7.69],
            'booleano' => [true],
            'lista' => [['769F8C06']],
        ];
    }

    #[DataProvider('invalidos')]
    public function test_uid_invalido_vira_null_e_nunca_e_consertado(mixed $entrada): void
    {
        $this->assertNull(CartaoRfid::normalizar($entrada));
    }
}
