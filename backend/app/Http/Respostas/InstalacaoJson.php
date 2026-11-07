<?php

namespace App\Http\Respostas;

/**
 * Como uma instalação aparece nas rotas administrativas (Etapa 20). Lista explícita de campos.
 *
 * A calibração de peso (peso_offset, peso_escala) sai aqui, ao contrário das consultas do dashboard:
 * é dado de configuração que o admin precisa conferir, não credencial.
 *
 * $linha: colunas de instalacoes + lixeira_codigo, dispositivo_codigo, dispositivo_tipo.
 */
class InstalacaoJson
{
    public static function de(object $linha): array
    {
        return [
            'id' => (int) $linha->id,
            'ativa' => $linha->encerrada_em === null,
            'iniciada_em' => Tempo::iso($linha->iniciada_em),
            'encerrada_em' => Tempo::iso($linha->encerrada_em),
            'lixeira' => ['id' => (int) $linha->lixeira_id, 'codigo' => $linha->lixeira_codigo],
            'dispositivo' => ['id' => (int) $linha->dispositivo_id, 'codigo' => $linha->dispositivo_codigo, 'tipo' => $linha->dispositivo_tipo],
            'peso_offset' => $linha->peso_offset === null ? null : (int) $linha->peso_offset,
            'peso_escala' => $linha->peso_escala === null ? null : (float) $linha->peso_escala,
            'observacao' => $linha->observacao,
        ];
    }
}
