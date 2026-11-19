/// <reference types="vitest/config" />
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

/**
 * Proxy para o Laravel (Etapa 21).
 *
 * O navegador só fala com http://localhost:5173. O Vite repassa /api e /sanctum ao Laravel, então
 * página e API têm a MESMA origem: sem CORS, e sem a armadilha localhost × 127.0.0.1 do
 * CLAUDE.md §9.1 (cookie SameSite=Lax gravado num host e enviado para outro).
 *
 * - O alvo é 127.0.0.1, e não localhost, de propósito: este salto é servidor → servidor (o cookie
 *   não passa por aqui) e o Node resolve "localhost" para ::1 primeiro, onde o `php artisan serve`
 *   não escuta.
 * - O cabeçalho Origin do navegador (http://localhost:5173) chega intacto ao Laravel, e é ele que o
 *   Sanctum compara com SANCTUM_STATEFUL_DOMAINS=localhost:5173.
 * - strictPort: se a 5173 estiver ocupada, o Vite FALHA em vez de subir na 5174. Na 5174 o login
 *   responderia 403 (origem fora de SANCTUM_STATEFUL_DOMAINS), o que parece bug de código.
 *
 * Para outro endereço do backend: RENVIA_API_URL=http://127.0.0.1:8001 npm run dev
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const alvo = env.RENVIA_API_URL || 'http://127.0.0.1:8000'

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': path.resolve(import.meta.dirname, './src') },
    },
    // Vitest (Etapa 22): suíte pequena sobre as regras que falhariam em silêncio. Sem rede, sem banco:
    // `fetch` é simulado nos testes.
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
  server: {
      host: 'localhost',
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': { target: alvo },
        '/sanctum': { target: alvo },
      },
    },
  }
})
