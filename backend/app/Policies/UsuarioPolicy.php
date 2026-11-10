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
 * ETAPA 24: a gestão de usuários é SÓ do admin, na própria organização. O superadmin não lista,
 * não cria, não edita, não ativa/desativa e não redefine a senha de NINGUÉM, nem de si mesmo, por
 * estas rotas (antes da Etapa 24 ele administrava admins e operadores de qualquer organização). O
 * único ato dele sobre contas é designar o administrador INICIAL de uma organização, pela rota
 * institucional (AdministracaoInicial), que não passa por esta Policy.
 * Operador: nenhum privilégio administrativo (vê os próprios dados em /auth/me).
 */
class UsuarioPolicy
{
    public function viewAny(Usuario $ator): bool
    {
        return $ator->ehAdmin();
    }

    public function view(Usuario $ator, Usuario $alvo): bool
    {
        return $this->adminDaMesmaOrganizacao($ator, $alvo);
    }

    /** Criar: admin, na própria organização. O papel criado é sempre admin ou operador (Form Request). */
    public function create(Usuario $ator): bool
    {
        return $ator->ehAdmin();
    }

    /** Editar nome e e-mail: o admin, os usuários da própria organização (inclusive ele mesmo). */
    public function update(Usuario $ator, Usuario $alvo): bool
    {
        return $this->adminDaMesmaOrganizacao($ator, $alvo);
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

        return $this->adminDaMesmaOrganizacao($ator, $alvo);
    }

    /**
     * Redefinição ADMINISTRATIVA de senha (PUT /api/v1/usuarios/{id}/senha): o admin, para admins e
     * operadores da PRÓPRIA organização; nunca a própria (para isso existe PUT /api/v1/auth/senha,
     * que exige a senha atual) e nunca a de um superadmin. Operador e superadmin: ninguém.
     */
    public function redefinirSenha(Usuario $ator, Usuario $alvo): bool
    {
        if ($ator->is($alvo) || $alvo->ehSuperadmin()) {
            return false;
        }

        return $this->adminDaMesmaOrganizacao($ator, $alvo);
    }

    private function adminDaMesmaOrganizacao(Usuario $ator, Usuario $alvo): bool
    {
        // (int): comparação estrita sem depender de o driver devolver inteiro ou texto.
        return $ator->ehAdmin() && (int) $ator->organizacao_id === (int) $alvo->organizacao_id;
    }
}
