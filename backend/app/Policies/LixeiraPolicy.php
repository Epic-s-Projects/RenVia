<?php

namespace App\Policies;

use App\Models\Lixeira;
use App\Models\Usuario;

/**
 * Quem pode ver e administrar qual lixeira (CLAUDE.md §7 e §8). Segunda camada depois do scope
 * visivelPara: uma lixeira de outra organização já é 404 antes de chegar aqui.
 *
 * Etapa 24: o superadmin não vê, não registra coleta e não administra lixeira de nenhuma organização
 * (antes: de todas). A decisão continua pelo PAPEL, nunca por organizacao_id ser nulo.
 */
class LixeiraPolicy
{
    public function view(Usuario $usuario, Lixeira $lixeira): bool
    {
        if ($usuario->ehSuperadmin()) {
            return false;
        }

        // Aqui o usuário não é superadmin, então organizacao_id não é nulo (CHECK do banco).
        return (int) $usuario->organizacao_id === (int) $lixeira->organizacao_id;
    }

    /** Coleta manual (Etapa 20): admin e operador que enxergam a lixeira. */
    public function registrarColeta(Usuario $usuario, Lixeira $lixeira): bool
    {
        return $this->view($usuario, $lixeira);
    }

    /** Cadastro (Etapa 20): só o admin, na própria organização. Operador e superadmin não. */
    public function create(Usuario $usuario): bool
    {
        return $usuario->ehAdmin();
    }

    public function update(Usuario $usuario, Lixeira $lixeira): bool
    {
        return $usuario->ehAdmin() && (int) $usuario->organizacao_id === (int) $lixeira->organizacao_id;
    }
}
