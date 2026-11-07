<?php

namespace App\Policies;

use App\Models\Organizacao;
use App\Models\Usuario;

/**
 * Organizações (Etapa 20): SÓ o superadmin. Admin e operador recebem 403 em todas as rotas de
 * organização (a própria organização eles já veem em /auth/me).
 */
class OrganizacaoPolicy
{
    public function viewAny(Usuario $usuario): bool
    {
        return $usuario->ehSuperadmin();
    }

    public function view(Usuario $usuario, Organizacao $organizacao): bool
    {
        return $usuario->ehSuperadmin();
    }

    public function create(Usuario $usuario): bool
    {
        return $usuario->ehSuperadmin();
    }

    public function update(Usuario $usuario, Organizacao $organizacao): bool
    {
        return $usuario->ehSuperadmin();
    }
}
