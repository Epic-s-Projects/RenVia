<?php

namespace App\Policies;

use App\Models\Lixeira;
use App\Models\Usuario;

/**
 * Quem pode ver e administrar qual lixeira (CLAUDE.md §7 e §8). Segunda camada depois do scope
 * visivelPara: uma lixeira de outra organização já é 404 antes de chegar aqui.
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

    /** Coleta manual (Etapa 20): qualquer papel que enxerga a lixeira, inclusive o operador. */
    public function registrarColeta(Usuario $usuario, Lixeira $lixeira): bool
    {
        return $this->view($usuario, $lixeira);
    }

    /** Cadastro (Etapa 20): admin (na própria organização) e superadmin. Operador não. */
    public function create(Usuario $usuario): bool
    {
        return $usuario->ehSuperadmin() || $usuario->ehAdmin();
    }

    public function update(Usuario $usuario, Lixeira $lixeira): bool
    {
        return $usuario->ehSuperadmin()
            || ($usuario->ehAdmin() && (int) $usuario->organizacao_id === (int) $lixeira->organizacao_id);
    }
}
