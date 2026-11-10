<?php

namespace App\Http\Respostas;

use App\Models\Usuario;

/**
 * Como um usuário aparece nas respostas da API (login e /auth/me). Lista explícita de campos:
 * password e tag_rfid_uid nunca saem, mesmo que o Model ganhe colunas novas.
 */
class UsuarioJson
{
    /**
     * Formato das rotas de gestão de usuários (Etapa 20): o de login + situação e criação. password e
     * tag_rfid_uid continuam fora.
     */
    public static function administrativo(Usuario $usuario): array
    {
        return self::de($usuario) + [
            'ativo' => $usuario->ativo,
            'criado_em' => Tempo::iso($usuario->getRawOriginal('created_at')),
        ];
    }

    public static function de(Usuario $usuario): array
    {
        $organizacao = $usuario->organizacao;

        return [
            'id' => $usuario->id,
            'name' => $usuario->name,
            'email' => $usuario->email,
            'papel' => $usuario->papel,
            // Etapa 24: true enquanto a senha atual for a temporária (gerada por outra pessoa). O React
            // leva à tela "Crie sua senha pessoal"; a proteção real é o middleware senha.definida.
            'precisa_trocar_senha' => $usuario->precisaTrocarSenha(),
            // null para o superadmin, que não pertence a uma organização.
            'organizacao' => $organizacao === null ? null : [
                'id' => $organizacao->id,
                'nome' => $organizacao->nome,
            ],
        ];
    }
}
