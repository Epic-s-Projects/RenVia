<?php

namespace Tests\Unit;

use App\Services\SenhaTemporaria;
use PHPUnit\Framework\TestCase;

/** Gerador da senha temporária (Etapa 24): formato, alfabeto e ausência de repetição. */
class SenhaTemporariaTest extends TestCase
{
    public function test_formato_quatro_grupos_de_quatro_do_alfabeto_sem_ambiguos(): void
    {
        for ($i = 0; $i < 200; $i++) {
            $senha = SenhaTemporaria::gerar();

            $this->assertMatchesRegularExpression('/^[A-HJ-NP-Za-km-z2-9]{4}(-[A-HJ-NP-Za-km-z2-9]{4}){3}$/', $senha);
            $this->assertSame(19, strlen($senha));
            // Sem 0/O, 1/l/I: não se confundem ao ditar ou copiar à mão.
            $this->assertDoesNotMatchRegularExpression('/[0O1lI]/', $senha);
        }
    }

    /** ~93 bits por senha: 2.000 gerações sem nenhuma repetição (colisão seria sinal de gerador fraco). */
    public function test_nao_se_repete(): void
    {
        $senhas = array_map(fn () => SenhaTemporaria::gerar(), range(1, 2000));

        $this->assertCount(2000, array_unique($senhas));
    }

    public function test_usa_o_alfabeto_inteiro(): void
    {
        $vistos = count_chars(str_replace('-', '', implode('', array_map(fn () => SenhaTemporaria::gerar(), range(1, 500)))), 3);

        $this->assertSame(strlen(SenhaTemporaria::ALFABETO), strlen($vistos));
    }
}
