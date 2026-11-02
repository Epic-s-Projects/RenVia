<?php

use Illuminate\Cookie\Middleware\EncryptCookies;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Laravel\Sanctum\Http\Middleware\AuthenticateSession;

/*
 * Sanctum em modo SPA (Etapa 18, CLAUDE.md §9): só sessão por cookie, NUNCA token de API.
 *
 * - Instalado só via Composer; este arquivo foi publicado com --tag=sanctum-config. A migration de
 *   personal_access_tokens NÃO foi publicada e a tabela não existe (as 9 tabelas do RenVia bastam).
 * - A busca de token Bearer do Sanctum está DESLIGADA no AppServiceProvider
 *   (Sanctum::getAccessTokenFromRequestUsing). Sem isso, o token do ESP32 ("Bearer 1.xxx") numa rota
 *   de usuário faria o Sanctum consultar a tabela inexistente e responder 500.
 * - "expiration" e "token_prefix" do arquivo original foram removidos: só valem para tokens.
 */

return [

    /*
     * Origens (host:porta) do frontend que recebem sessão e CSRF. Só a SPA. Padrão: o Vite em
     * desenvolvimento, em "localhost" de propósito, sem 127.0.0.1: quem abrir o React em
     * 127.0.0.1 recebe erro explícito no login em vez de cookies que somem (CLAUDE.md §9).
     * Separe várias por vírgula em SANCTUM_STATEFUL_DOMAINS.
     */
    'stateful' => explode(',', env('SANCTUM_STATEFUL_DOMAINS', 'localhost:5173')),

    // Guard de sessão que o Sanctum consulta (config/auth.php).
    'guard' => ['web'],

    'middleware' => [
        // Derruba as outras sessões do usuário quando a senha dele muda (redefinição administrativa).
        'authenticate_session' => AuthenticateSession::class,
        'encrypt_cookies' => EncryptCookies::class,
        // PreventRequestForgery é o CSRF do Laravel 13; ValidateCsrfToken (padrão do Sanctum) é obsoleto.
        'validate_csrf_token' => PreventRequestForgery::class,
    ],

];
