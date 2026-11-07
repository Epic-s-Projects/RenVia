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
    /**
     * Gestão de usuários (Etapa 20). Operador não recebe nenhum privilégio administrativo (403),
     * nem para ler a lista: ele vê os próprios dados em /auth/me.
     */
    public function viewAny(Usuario $ator): bool
    {
        return $ator->ehSuperadmin() || $ator->ehAdmin();
    }

    public function view(Usuario $ator, Usuario $alvo): bool
    {
        return $ator->ehSuperadmin() || $this->adminDaMesmaOrganizacao($ator, $alvo);
    }

    /** Criar: admin (na própria organização) e superadmin. O papel criado é sempre admin ou operador (Form Request). */
    public function create(Usuario $ator): bool
    {
        return $ator->ehSuperadmin() || $ator->ehAdmin();
    }

    /**
     * Editar nome e e-mail. O superadmin edita admins e operadores de qualquer organização e a si
     * mesmo, nunca OUTRO superadmin (o mesmo critério da senha); o admin, os da própria organização.
     */
    public function update(Usuario $ator, Usuario $alvo): bool
    {
        if ($alvo->ehSuperadmin()) {
            return $ator->is($alvo);
        }

        return $ator->ehSuperadmin() || $this->adminDaMesmaOrganizacao($ator, $alvo);
    }

    /**
     * Mudar o papel (admin ↔ operador) ou a situação (ativar/desativar). Nunca em si mesmo (evita se
     * trancar para fora por engano) e nunca num superadmin. A regra "a organização não fica sem admin
     * ativo" é do GestaoDeUsuarios, com lock: uma Policy não segura duas rebaixas simultâneas.
     */
    public function administrar(Usuario $ator, Usuario $alvo): bool
    {
        if ($ator->is($alvo) || $alvo->ehSuperadmin()) {
            return false;
        }

        return $ator->ehSuperadmin() || $this->adminDaMesmaOrganizacao($ator, $alvo);
    }

    private function adminDaMesmaOrganizacao(Usuario $ator, Usuario $alvo): bool
    {
        // (int): comparação estrita sem depender de o driver devolver inteiro ou texto.
        return $ator->ehAdmin() && (int) $ator->organizacao_id === (int) $alvo->organizacao_id;
    }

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
