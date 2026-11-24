<?php

namespace App\Policies;

use App\Models\Dispositivo;
use App\Models\Usuario;

/**
 * Quem pode ver e administrar qual dispositivo (Etapa 20). Segunda camada depois do scope
 * visivelPara. A ÁREA ADMINISTRATIVA de dispositivos (listar, consultar, criar, alterar, ativar e
 * desativar, emitir e rotacionar credencial) é SÓ do admin da própria organização.
 *
 * Etapa 24: o superadmin não vê nem administra dispositivos, nem emite ou rotaciona tokens.
 * Ajuste final: o operador também não consulta mais GET /dispositivos nem GET /dispositivos/{id} (antes,
 * lia o mesmo que o admin). Isto NÃO tira dele os dados de dispositivo que as telas operacionais usam
 * (origem real/simulado, conectividade, instalações da lixeira): esses vêm das consultas de lixeiras e
 * instalações, que têm as próprias Policies.
 */
class DispositivoPolicy
{
    public function viewAny(Usuario $usuario): bool
    {
        return $usuario->ehAdmin();
    }

    public function view(Usuario $usuario, Dispositivo $dispositivo): bool
    {
        return $usuario->ehAdmin() && (int) $usuario->organizacao_id === (int) $dispositivo->organizacao_id;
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
