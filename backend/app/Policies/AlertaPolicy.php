<?php

namespace App\Policies;

use App\Models\Alerta;
use App\Models\Usuario;

/**
 * Quem pode agir sobre qual alerta (Etapa 20). Segunda camada depois do scope visivelPara: um
 * alerta de outra organização já é 404 antes de chegar aqui.
 */
class AlertaPolicy
{
    /**
     * Reconhecer (POST /alertas/{id}/reconhecer): qualquer papel que enxerga a lixeira do alerta,
     * inclusive o operador (decisão da Etapa 20: é ele quem vai até a lixeira).
     */
    public function reconhecer(Usuario $usuario, Alerta $alerta): bool
    {
        if ($usuario->ehSuperadmin()) {
            return true;
        }

        return (int) $usuario->organizacao_id === (int) $alerta->lixeira()->value('organizacao_id');
    }
}
