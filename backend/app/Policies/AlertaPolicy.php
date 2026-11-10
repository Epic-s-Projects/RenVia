<?php

namespace App\Policies;

use App\Models\Alerta;
use App\Models\Usuario;

/**
 * Quem pode agir sobre qual alerta (Etapa 20). Segunda camada depois do scope visivelPara: um
 * alerta de outra organização já é 404 antes de chegar aqui.
 *
 * Etapa 24: o superadmin não reconhece alertas (antes: de qualquer organização). Nenhuma Policy
 * operacional tem "if superadmin → true": ele administra só o cadastro institucional.
 */
class AlertaPolicy
{
    /**
     * Reconhecer (POST /alertas/{id}/reconhecer): admin e operador que enxergam a lixeira do alerta
     * (decisão da Etapa 20: é o operador quem vai até a lixeira).
     */
    public function reconhecer(Usuario $usuario, Alerta $alerta): bool
    {
        if ($usuario->ehSuperadmin()) {
            return false;
        }

        return (int) $usuario->organizacao_id === (int) $alerta->lixeira()->value('organizacao_id');
    }
}
