<?php

/*
 * CORS (Etapa 18). Só importa para NAVEGADORES: o ESP32 e o simulador não fazem CORS.
 *
 * O React roda em outra origem (porta 5173 do Vite em desenvolvimento) e autentica por COOKIE de
 * sessão (Sanctum em modo SPA, CLAUDE.md §9). Por isso:
 * - supports_credentials = true: sem isto o navegador descarta o Set-Cookie e não envia o cookie,
 *   e o login "funciona" (200) mas o /auth/me seguinte dá 401;
 * - allowed_origins NÃO pode ser '*': com credenciais, o navegador recusa a resposta inteira.
 *
 * ATENÇÃO localhost × 127.0.0.1: são SITES diferentes para o cookie (SameSite=Lax). O React e a API
 * precisam usar o MESMO nome de host (CLAUDE.md §9).
 */

return [

    'paths' => ['api/*', 'sanctum/csrf-cookie'],

    'allowed_methods' => ['*'],

    'allowed_origins' => [env('FRONTEND_URL', 'http://localhost:5173')],

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    'exposed_headers' => [],

    'max_age' => 0,

    'supports_credentials' => true,

];
