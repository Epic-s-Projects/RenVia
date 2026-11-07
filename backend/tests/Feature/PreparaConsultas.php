<?php

namespace Tests\Feature;

use App\Models\Alerta;
use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Organizacao;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

/**
 * Cenário dos testes das consultas do dashboard (Etapa 19): dispositivos, instalações, leituras e
 * alertas com instantes EXATOS. Usado junto com PreparaDuasOrganizacoes (organizações A e B,
 * usuários e lixeiras REN-001 e LXB-001). Roda em renvia_test (phpunit.xml força DB_DATABASE).
 *
 * As leituras entram por DB::table() com o instante como TEXTO ISO, não por Eloquent: o cast do
 * Eloquent trunca a fração de segundo (CLAUDE.md §6.6), e os testes de empate e de fronteira
 * precisam de milissegundos exatos. Os valores gravados aqui NÃO passam pelo TelemetriaService:
 * é de propósito, para criar o que a ingestão normal não cria (leituras retroativas com id maior,
 * empates de medido_em, histórico de instalações antigas).
 */
trait PreparaConsultas
{
    /** O "agora" dos testes (relógio congelado com travelTo), em UTC. */
    protected const AGORA_CONSULTA = '2026-11-03T14:00:00Z';

    /** Token fictício que NUNCA pode aparecer em nenhuma resposta. */
    protected const HASH_SECRETO = 'HASH-SECRETO-FICTICIO-QUE-NAO-PODE-VAZAR';

    private int $sequenciaDeLeituras = 0;

    protected function congelarRelogio(): void
    {
        $this->travelTo(CarbonImmutable::parse(self::AGORA_CONSULTA));
    }

    /** Instante relativo ao "agora" congelado, como texto ISO com Z ("-10 minutes", "-3 hours"). */
    protected function antes(string $intervalo): string
    {
        return CarbonImmutable::parse(self::AGORA_CONSULTA)->modify($intervalo)->format('Y-m-d\TH:i:s.u\Z');
    }

    protected function novaLixeira(Organizacao $organizacao, string $codigo, array $campos = []): Lixeira
    {
        return Lixeira::create(array_merge([
            'organizacao_id' => $organizacao->id,
            'codigo' => $codigo,
            'descricao' => "Lixeira {$codigo}",
            'latitude' => '-22.123456',
            'longitude' => '-47.654321',
            'altura_util_mm' => 260,
            'zona_morta_mm' => 20,
            'volume_util_l' => '10.00',
        ], $campos));
    }

    protected function novoDispositivo(Organizacao $organizacao, string $codigo, string $tipo = 'real', ?string $ultimoContatoEm = null): Dispositivo
    {
        return Dispositivo::create([
            'organizacao_id' => $organizacao->id,
            'codigo' => $codigo,
            'tipo' => $tipo,
            'token_hash' => self::HASH_SECRETO,
            'firmware' => 'fw-teste',
            'rssi' => -61,
            'ultimo_contato_em' => $ultimoContatoEm,
        ]);
    }

    /** Instala o dispositivo na lixeira. encerrada_em null = instalação ativa. */
    protected function instalar(Dispositivo $dispositivo, Lixeira $lixeira, ?string $iniciadaEm = null, ?string $encerradaEm = null, array $campos = []): Instalacao
    {
        return Instalacao::create(array_merge([
            'dispositivo_id' => $dispositivo->id,
            'lixeira_id' => $lixeira->id,
            'iniciada_em' => $iniciadaEm ?? $this->antes('-60 days'),
            'encerrada_em' => $encerradaEm,
        ], $campos));
    }

    /** Atalho: dispositivo novo + instalação ativa numa lixeira. */
    protected function dispositivoInstaladoEm(Lixeira $lixeira, string $codigo, string $tipo = 'real', ?string $ultimoContatoEm = null, array $instalacao = []): Instalacao
    {
        $organizacao = Organizacao::findOrFail($lixeira->organizacao_id);

        return $this->instalar($this->novoDispositivo($organizacao, $codigo, $tipo, $ultimoContatoEm), $lixeira, null, null, $instalacao);
    }

    /**
     * Grava uma leitura. $medidoEm é texto ISO com Z. O recebido_em é, por padrão, o "agora"
     * congelado: uma leitura retroativa tem medido_em antigo e recebido_em recente, e o id vem
     * da ordem de criação. Devolve o id da leitura.
     */
    protected function leitura(Instalacao $instalacao, string $medidoEm, int $ocupacao = 50, array $campos = []): int
    {
        return DB::table('leituras')->insertGetId(array_merge([
            'instalacao_id' => $instalacao->id,
            'medido_em' => $medidoEm,
            'recebido_em' => self::AGORA_CONSULTA,
            'boot_count' => 1,
            'sequencia' => $this->sequenciaDeLeituras++,
            'distancia_mm' => 140,
            'rssi' => -67,
            'ocupacao_pct' => $ocupacao,
        ], $campos));
    }

    /** Grava um alerta de nível. resolvidoEm null = aberto. */
    protected function alerta(Lixeira $lixeira, string $tipo, string $abertoEm, ?string $resolvidoEm = null, float $valor = 91.0): Alerta
    {
        return Alerta::create([
            'lixeira_id' => $lixeira->id,
            'tipo' => $tipo,
            'severidade' => $tipo === 'nivel_critico' ? 'critico' : 'atencao',
            'aberto_em' => $abertoEm,
            'resolvido_em' => $resolvidoEm,
            'motivo_resolucao' => $resolvidoEm === null ? null : 'histerese',
            'valor_disparo' => $valor,
        ]);
    }

    /** O item da resposta de GET /lixeiras com este código. */
    protected function itemDaLista(array $resposta, string $codigo): array
    {
        foreach ($resposta['lixeiras'] as $item) {
            if ($item['codigo'] === $codigo) {
                return $item;
            }
        }

        $this->fail("Lixeira {$codigo} não está na resposta.");
    }
}
