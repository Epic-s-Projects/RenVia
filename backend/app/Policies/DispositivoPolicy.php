<?php

namespace App\Policies;

use App\Models\Dispositivo;
use App\Models\Usuario;

/**
 * Quem pode ver e administrar qual dispositivo (Etapa 20). Segunda camada depois do scope
 * visivelPara. Ler: qualquer papel da organização (o operador lê o mesmo que o admin, como nas
 * consultas). Administrar e emitir credencial: SÓ o admin da própria organização.
 *
 * Etapa 24: o superadmin não vê nem administra dispositivos, nem emite ou rotaciona tokens.
 */
class DispositivoPolicy
{
    public function view(Usuario $usuario, Dispositivo $dispositivo): bool
    {
        return ! $usuario->ehSuperadmin() && (int) $usuario->organizacao_id === (int) $dispositivo->organizacao_id;
    }

    public function create(Usuario $usuario): bool
    {
        return $usuario->ehAdmin();
    }

    public function update(Usuario $usuario, Dispositivo $dispositivo): bool
    {
        return $usuario->ehAdmin() && (int) $usuario->organizacao_id === (int) $dispositivo->organizacao_id;
    }
}
