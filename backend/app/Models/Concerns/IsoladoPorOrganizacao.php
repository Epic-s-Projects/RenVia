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
     * A decisão é pelo PAPEL, nunca por organizacao_id ser nulo. Um where('organizacao_id', null) do
     * Eloquent vira "organizacao_id IS NULL": em lixeiras e dispositivos voltaria vazio sem erro, e em
     * usuarios devolveria exatamente os superadmins.
     *
     * ETAPA 24: o superadmin é administrador INSTITUCIONAL e não vê NENHUM registro operacional nem
     * usuário interno de organização alguma (antes da Etapa 24: via todos). O scope devolve vazio
     * ("WHERE false"), sem lançar exceção: negar o acesso é decisão normal de autorização, feita antes
     * pelo middleware papel.organizacional (403) e pelas Policies. Isto é a terceira camada, para um
     * caminho futuro que esqueça as duas primeiras. Este scope também NÃO é o caminho do superadmin
     * para consultar usuários: os administradores responsáveis vêm de AdministracaoInicial, com
     * campos mínimos.
     */
    public function scopeVisivelPara(Builder $query, Usuario $usuario): Builder
    {
        if ($usuario->ehSuperadmin()) {
            return $query->whereRaw('false');
        }

        // Impossível pelo CHECK chk_usuarios_papel_organizacao (admin e operador têm organização).
        // Se acontecer, falha alto em vez de cair num "IS NULL" silencioso.
        if ($usuario->organizacao_id === null) {
            throw new LogicException("Usuário {$usuario->id} ({$usuario->papel}) sem organização: o isolamento não pode ser aplicado.");
        }

        return $query->where($query->qualifyColumn('organizacao_id'), $usuario->organizacao_id);
    }
}
