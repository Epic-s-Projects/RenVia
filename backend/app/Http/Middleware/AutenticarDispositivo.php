<?php

namespace App\Http\Middleware;

use App\Http\Respostas\ErroApi;
use App\Models\Dispositivo;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Symfony\Component\HttpFoundation\Response;

/**
 * Autenticação do ESP32/simulador (contrato §2 e §3). NÃO é autenticação de usuário.
 *
 * Cabeçalho: "Authorization: Bearer <dispositivo_id>.<segredo>".
 * Em caso de sucesso, deixa disponíveis para o controller:
 *     $request->attributes->get('dispositivo')  // App\Models\Dispositivo
 *     $request->attributes->get('instalacao')   // App\Models\Instalacao (ativa)
 *
 * Não usa $request->user() de propósito, para não misturar com o login do dashboard.
 */
class AutenticarDispositivo
{
    /**
     * id: inteiro positivo de até 18 dígitos (cabe em BIGINT; evita erro do PostgreSQL).
     * segredo: 43 caracteres base64url (32 bytes), contrato §2.3. Rejeitar outro formato
     * aqui evita rodar bcrypt sobre lixo. O modificador D impede "\n" final de passar no $.
     * Só o nome do esquema ignora maiúsculas/minúsculas (RFC 7235); o segredo não.
     */
    private const FORMATO_TOKEN = '/^(?i:Bearer) ([1-9][0-9]{0,17})\.([A-Za-z0-9_-]{43})$/D';

    public function handle(Request $request, Closure $next): Response
    {
        // Passo 1: cabeçalho ausente ou fora do formato.
        if (! preg_match(self::FORMATO_TOKEN, (string) $request->header('Authorization', ''), $partes)) {
            return ErroApi::naoAutenticado();
        }

        [, $id, $segredo] = $partes;

        // Passo 2: busca por chave primária. bcrypt não é pesquisável (contrato §2.1), e varrer
        // a tabela testando Hash::check em cada dispositivo seria inviável.
        $dispositivo = Dispositivo::find((int) $id);

        // Passos 2 e 3 devolvem a mesma resposta, para não revelar se o id existe.
        //
        // LIMITAÇÃO CONHECIDA (contrato §2.4): id inexistente responde sem bcrypt (rápido) e
        // segredo errado com bcrypt (lento), então o tempo de resposta revela se o id existe.
        // Não mitigamos de propósito: o id não é segredo (sequencial e parte do próprio token), e
        // rodar um bcrypt fictício faria toda requisição anônima custar um bcrypt, abrindo
        // superfície de DoS enquanto não existe rate limit por IP. Revisitar junto com o rate limit.
        if ($dispositivo === null || ! Hash::check($segredo, $dispositivo->token_hash)) {
            return ErroApi::naoAutenticado();
        }

        // Passo 4: vem ANTES de atualizar ultimo_contato_em, porque o contrato §5.7 só registra
        // contato de dispositivo ATIVO.
        if (! $dispositivo->ativo) {
            return ErroApi::resposta(
                403,
                'dispositivo_inativo',
                'O dispositivo está desativado. Peça ao administrador para reativá-lo.'
            );
        }

        // Passo 5: registra o contato em toda requisição autenticada de dispositivo ativo,
        // inclusive quando a resposta for 409 (contrato §5.7).
        //
        // Por que não $dispositivo->save(): save() também atualizaria updated_at, e
        // ultimo_contato_em é estado de comunicação, não alteração de cadastro. toBase()
        // pula o Eloquent e grava só esta coluna. now() é o do PostgreSQL (relógio do
        // servidor), gravado como TIMESTAMPTZ sem depender do fuso da sessão.
        Dispositivo::whereKey($dispositivo->id)->toBase()->update([
            'ultimo_contato_em' => DB::raw('now()'),
        ]);

        // Passo 6: instalação ativa (encerrada_em IS NULL). O índice parcial
        // uq_instalacoes_dispositivo_ativo garante no máximo uma.
        $instalacao = $dispositivo->instalacoes()->ativa()->first();

        if ($instalacao === null) {
            return ErroApi::resposta(
                409,
                'sem_instalacao_ativa',
                'O dispositivo não tem instalação ativa em nenhuma lixeira. Peça ao administrador para vinculá-lo a uma lixeira.'
            );
        }

        $request->attributes->set('dispositivo', $dispositivo);
        $request->attributes->set('instalacao', $instalacao);

        return $next($request);
    }
}
