<?php

namespace App\Models\Concerns;

use App\Models\Usuario;
use Illuminate\Database\Eloquent\Builder;
use LogicException;

/**
 * Isolamento por organização (multi-tenancy, CLAUDE.md §7), para os Models que têm
 * organizacao_id: Usuario, Lixeira e Dispositivo.
 *
 * É um scope LOCAL, chamado explicitamente: Lixeira::visivelPara($usuario)->findOrFail($id).
 * NÃO é um Global Scope, por decisão da Etapa 18: um Global Scope teria de ler o usuário logado
 * dentro do Model, atingiria a ingestão de telemetria (que roda sem usuário) e não cobriria as
 * consultas feitas com DB::table(). O risco de esquecer de chamar o scope é coberto pelas
 * Policies e pelo teste que audita as rotas (tests/Feature/ArquiteturaRotasTest.php).
 */
trait IsoladoPorOrganizacao
{
    /**
     * Só os registros que $usuario pode ver.
     *
     * A decisão é pelo PAPEL, nunca por organizacao_id ser nulo. organizacao_id NULL do superadmin
     * significa "autorizado a ver todas as organizações", e não "ver os registros sem organização".
     * Um where('organizacao_id', null) do Eloquent vira "organizacao_id IS NULL": em lixeiras e
     * dispositivos voltaria vazio sem erro, e em usuarios devolveria exatamente os superadmins.
     */
    public function scopeVisivelPara(Builder $query, Usuario $usuario): Builder
    {
        if ($usuario->ehSuperadmin()) {
            return $query;
        }

        // Impossível pelo CHECK chk_usuarios_papel_organizacao (admin e operador têm organização).
        // Se acontecer, falha alto em vez de cair num "IS NULL" silencioso.
        if ($usuario->organizacao_id === null) {
            throw new LogicException("Usuário {$usuario->id} ({$usuario->papel}) sem organização: o isolamento não pode ser aplicado.");
        }

        return $query->where($query->qualifyColumn('organizacao_id'), $usuario->organizacao_id);
    }
}
