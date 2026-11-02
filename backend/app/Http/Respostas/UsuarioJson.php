<?php

namespace App\Http\Respostas;

use App\Models\Usuario;

/**
 * Como um usuário aparece nas respostas da API (login e /auth/me). Lista explícita de campos:
 * password e tag_rfid_uid nunca saem, mesmo que o Model ganhe colunas novas.
 */
class UsuarioJson
{
    public static function de(Usuario $usuario): array
    {
        $organizacao = $usuario->organizacao;

        return [
            'id' => $usuario->id,
            'name' => $usuario->name,
            'email' => $usuario->email,
            'papel' => $usuario->papel,
            // null para o superadmin, que não pertence a uma organização.
            'organizacao' => $organizacao === null ? null : [
                'id' => $organizacao->id,
                'nome' => $organizacao->nome,
            ],
        ];
    }
}
