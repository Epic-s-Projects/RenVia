<?php

namespace App\Models\Concerns;

use App\Models\Lixeira;
use App\Models\Usuario;
use Illuminate\Database\Eloquent\Builder;

/**
 * Isolamento por organização para as tabelas que chegam à organização PELA LIXEIRA (Etapa 19,
 * CLAUDE.md §7): Instalacao e Alerta têm lixeira_id; Leitura chega por Instalacao.
 *
 * Complementa IsoladoPorOrganizacao (que é para quem tem organizacao_id). Não repete a regra do
 * papel: DELEGA a Lixeira::visivelPara(), então quem decide "superadmin não vê nada (Etapa 24),
 * admin e operador veem a própria organização, não superadmin sem organização lança exceção"
 * continua sendo um lugar só. Também é um scope LOCAL, chamado explicitamente, e não um Global Scope.
 *
 * Uso: Alerta::visivelPara($request->user())->where(...)->paginate().
 *
 * ATENÇÃO: consultas com DB::table() ou SQL cru NÃO herdam este scope. Elas só podem receber ids
 * vindos de uma consulta que já passou por visivelPara(), nunca ids que chegaram no request.
 */
trait IsoladoPorLixeira
{
    public function scopeVisivelPara(Builder $query, Usuario $usuario): Builder
    {
        return $query->whereIn(
            $query->qualifyColumn('lixeira_id'),
            Lixeira::visivelPara($usuario)->select('lixeiras.id'),
        );
    }
}
