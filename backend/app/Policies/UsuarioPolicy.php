<?php

namespace App\Policies;

use App\Models\Usuario;

/**
 * Quem pode agir sobre qual usuário (CLAUDE.md §8). Descoberta automática pelo Laravel
 * (App\Models\Usuario → App\Policies\UsuarioPolicy).
 *
 * Roda DEPOIS do scope visivelPara: um usuário de outra organização já é 404 antes de chegar
 * aqui. A Policy é a segunda camada: se algum controller esquecer o scope, ela ainda nega (403).
 *
 * Sem before() que libere tudo ao superadmin: as restrições dele (não redefinir a senha de outro
 * superadmin) ficam explícitas em cada método.
 */
class UsuarioPolicy
{
    /**
     * Redefinição ADMINISTRATIVA de senha (PUT /api/v1/usuarios/{id}/senha). Decisão 8 da Etapa 18:
     * - admin: admins e operadores da PRÓPRIA organização;
     * - superadmin: qualquer admin ou operador, de qualquer organização; nunca outro superadmin;
     * - operador: ninguém;
     * - ninguém por esta rota a própria senha (para isso existe PUT /api/v1/auth/senha, que exige
     *   a senha atual).
     */
    public function redefinirSenha(Usuario $ator, Usuario $alvo): bool
    {
        if ($ator->is($alvo) || $alvo->ehSuperadmin()) {
            return false;
        }

        if ($ator->ehSuperadmin()) {
            return true;
        }

        // (int): comparação estrita sem depender de o driver devolver inteiro ou texto.
        return $ator->ehAdmin() && (int) $ator->organizacao_id === (int) $alvo->organizacao_id;
    }
}
