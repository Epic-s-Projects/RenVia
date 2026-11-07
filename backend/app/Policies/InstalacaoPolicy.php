<?php

namespace App\Policies;

use App\Models\Instalacao;
use App\Models\Usuario;

/**
 * Quem pode ver e administrar qual instalação (Etapa 20). A instalação chega à organização PELA
 * LIXEIRA (CLAUDE.md §7); a mesma organização do dispositivo é garantida na criação.
 */
class InstalacaoPolicy
{
    public function view(Usuario $usuario, Instalacao $instalacao): bool
    {
        return $usuario->ehSuperadmin() || (int) $usuario->organizacao_id === $this->organizacao($instalacao);
    }

    public function create(Usuario $usuario): bool
    {
        return $usuario->ehSuperadmin() || $usuario->ehAdmin();
    }

    public function update(Usuario $usuario, Instalacao $instalacao): bool
    {
        return $usuario->ehSuperadmin()
            || ($usuario->ehAdmin() && (int) $usuario->organizacao_id === $this->organizacao($instalacao));
    }

    private function organizacao(Instalacao $instalacao): int
    {
        return (int) $instalacao->lixeira()->value('organizacao_id');
    }
}
