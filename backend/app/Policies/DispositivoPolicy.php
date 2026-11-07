<?php

namespace App\Policies;

use App\Models\Dispositivo;
use App\Models\Usuario;

/**
 * Quem pode ver e administrar qual dispositivo (Etapa 20). Segunda camada depois do scope
 * visivelPara. Ler: qualquer papel da organização (o operador lê o mesmo que o admin, como nas
 * consultas). Administrar e emitir credencial: admin da própria organização e superadmin.
 */
class DispositivoPolicy
{
    public function view(Usuario $usuario, Dispositivo $dispositivo): bool
    {
        return $usuario->ehSuperadmin() || (int) $usuario->organizacao_id === (int) $dispositivo->organizacao_id;
    }

    public function create(Usuario $usuario): bool
    {
        return $usuario->ehSuperadmin() || $usuario->ehAdmin();
    }

    public function update(Usuario $usuario, Dispositivo $dispositivo): bool
    {
        return $usuario->ehSuperadmin()
            || ($usuario->ehAdmin() && (int) $usuario->organizacao_id === (int) $dispositivo->organizacao_id);
    }
}
