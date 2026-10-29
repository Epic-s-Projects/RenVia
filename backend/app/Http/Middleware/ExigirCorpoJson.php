<?php

namespace App\Http\Middleware;

use App\Http\Respostas\ErroApi;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Checagens do corpo das rotas POST de dispositivo (contrato §4.2 e §4.4): 415, 413 e 400.
 *
 * Fica DEPOIS de "dispositivo" e "throttle:dispositivo": toda requisição autenticada,
 * mesmo com corpo ruim, conta no rate limit e registra contato (contrato §5.7).
 *
 * Por que um middleware: o Laravel não lança exceção para JSON malformado. Request::json()
 * transforma JSON inválido em um array vazio, e o erro viraria um 422 ("leituras
 * obrigatório") em vez do 400 que o contrato pede.
 */
class ExigirCorpoJson
{
    /** Contrato §4.3: 16 KB. Exatamente 16384 bytes ainda é aceito. */
    public const TAMANHO_MAXIMO_BYTES = 16384;

    public function handle(Request $request, Closure $next): Response
    {
        // 415 primeiro: com o tipo errado, nem vale a pena olhar o corpo. Compara o media type
        // exato, sem parâmetros (aceita "application/json; charset=utf-8"). Não usa
        // $request->isJson(), que aceitaria qualquer "+json" ou "/json".
        $mediaType = strtolower(trim(explode(';', (string) $request->header('Content-Type', ''))[0]));

        if ($mediaType !== 'application/json') {
            return ErroApi::resposta(415, 'tipo_nao_suportado', 'Content-Type não suportado. Use application/json.');
        }

        // Mede o corpo recebido, e não o cabeçalho Content-Length, que pode faltar ou mentir.
        $corpo = $request->getContent();

        if (strlen($corpo) > self::TAMANHO_MAXIMO_BYTES) {
            return ErroApi::resposta(413, 'corpo_grande_demais', 'O corpo da requisição excede o tamanho máximo de 16 KB.');
        }

        if (trim($corpo) === '' || ! json_validate($corpo)) {
            return ErroApi::resposta(400, 'json_invalido', 'O corpo da requisição está vazio ou não é um JSON válido.');
        }

        return $next($request);
    }
}
