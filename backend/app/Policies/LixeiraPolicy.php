<?php

namespace App\Policies;

use App\Models\Lixeira;
use App\Models\Usuario;

/**
 * Quem pode ver qual lixeira (CLAUDE.md §7). Segunda camada depois do scope visivelPara.
 *
 * Na Etapa 18 só é usada pelos testes de isolamento (rota registrada dentro do teste). A Etapa 19
 * usa esta Policy nos endpoints reais de lixeiras e SUBSTITUI a rota de teste pela real.
 */
class LixeiraPolicy
{
    public function view(Usuario $usuario, Lixeira $lixeira): bool
    {
        // Pelo papel, nunca por organizacao_id ser nulo (CLAUDE.md §7).
        if ($usuario->ehSuperadmin()) {
            return true;
        }

        // Aqui o usuário não é superadmin, então organizacao_id não é nulo (CHECK do banco).
        return (int) $usuario->organizacao_id === (int) $lixeira->organizacao_id;
    }
}
