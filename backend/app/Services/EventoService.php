<?php

namespace App\Services;

use App\Http\Requests\Api\V1\EventoRequest;
use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Usuario;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use stdClass;

/**
 * Registro de eventos pontuais do dispositivo (contrato de telemetria §6, Etapa 20).
 *
 * Recebe os dados já validados pelo EventoRequest (tipo, estrutura do tempo e payload) e:
 * 1. resolve ocorrido_em (modo A ou B) e confere a plausibilidade pelo tipo do dispositivo
 *    (RegraDeTempo, a MESMA regra da telemetria);
 * 2. grava UMA linha em eventos;
 * 3. só para `rfid_lido` com UID válido (Etapa 41): tenta registrar uma coleta (ver abaixo).
 *
 * O que este serviço NÃO faz, por decisão:
 * - o evento `boot` NÃO atualiza dispositivos.firmware: a telemetria é a única fonte (contrato §5.7);
 * - não há idempotência: eventos não têm chave única (contrato §6.6). O firmware só reenvia em
 *   timeout/5xx, nunca depois de um 201. Um reenvio do mesmo toque vira OUTRO evento, mas a coleta é
 *   protegida pela janela de deduplicação de 60 s (ColetaService), que responde `duplicada`.
 *
 * COLETA POR RFID (Etapa 41, CLAUDE.md §11.5). O dispositivo diz apenas "li este UID"; quem é a
 * lixeira vem da instalação ativa do token, e quem é a pessoa vem do cadastro do cartão. A coleta só
 * nasce se TODAS as condições valem; qualquer falha grava o evento (trilha de auditoria) e NÃO a coleta:
 * - o UID tem formato válido (CartaoRfid);
 * - o dispositivo e a lixeira da instalação são da mesma organização;
 * - o UID está cadastrado num usuário DESSA organização (outra organização com o mesmo UID não conta),
 *   ativo, admin ou operador, de organização ativa, e a LixeiraPolicy::registrarColeta o autoriza;
 * - passam as regras do ColetaService (janela de 60 s, snapshot, duas coletas sem medição).
 * Evento e coleta são gravados na MESMA transação, com a lixeira travada. O UID não prova identidade:
 * ele só localiza um cadastro (CartaoRfid).
 *
 * A resposta traz `coleta.resultado` (registrada, duplicada, cartao_desconhecido, recusada, uid_invalido,
 * sem_uid) e, em `recusada`, `coleta.motivo`. Nenhum dado pessoal (nome, e-mail, id de usuário) sai.
 */
class EventoService
{
    /** Quem pode registrar coleta por cartão (mesmos papéis da coleta manual, sem o superadmin). */
    private const PAPEIS_DE_COLETA = ['admin', 'operador'];

    public function __construct(private readonly ColetaService $coletas) {}

    /**
     * @param  array{tipo: string, ocorrido_em?: string, uptime_ms?: int, uptime_envio_ms?: int}  $dados
     * @return array{erro: array{campo: string, mensagem: string}}|array{evento: array<string, mixed>, coleta?: array{resultado: string, motivo?: string}}
     */
    public function registrar(Dispositivo $dispositivo, Instalacao $instalacao, array $dados, stdClass $payload): array
    {
        // Um único instante por requisição: coluna recebido_em, modo B, plausibilidade e resposta.
        $recebidoEm = CarbonImmutable::now('UTC');
        $limites = RegraDeTempo::limites($dispositivo, $recebidoEm);

        $tempo = RegraDeTempo::resolver($dados, 'ocorrido_em', $dados, $recebidoEm, $limites);

        if (isset($tempo['fora_da_faixa'])) {
            return ['erro' => ['campo' => $tempo['fora_da_faixa'], 'mensagem' => RegraDeTempo::mensagemForaDaFaixa($limites)]];
        }

        $ocorridoEm = $tempo['instante'];

        $resposta = ['evento' => [
            'id' => 0,
            'tipo' => $dados['tipo'],
            'ocorrido_em' => $ocorridoEm->format(RegraDeTempo::FORMATO_RESPOSTA),
            'recebido_em' => $recebidoEm->format(RegraDeTempo::FORMATO_RESPOSTA),
        ]];

        if ($dados['tipo'] !== 'rfid_lido') {
            $resposta['evento']['id'] = $this->gravar($instalacao, $dados['tipo'], $ocorridoEm, $recebidoEm, $payload);

            return $resposta;
        }

        $uid = $payload->uid ?? null;

        // Sem uid (ausente ou null): só o evento, como antes da Etapa 41.
        if ($uid === null) {
            $resposta['evento']['id'] = $this->gravar($instalacao, 'rfid_lido', $ocorridoEm, $recebidoEm, $payload);
            $resposta['coleta'] = ['resultado' => 'sem_uid'];

            return $resposta;
        }

        $normalizado = CartaoRfid::normalizar($uid);

        // uid presente mas inválido: o evento é o registro do que chegou; coleta nunca.
        if ($normalizado === null) {
            $resposta['evento']['id'] = $this->gravar($instalacao, 'rfid_lido', $ocorridoEm, $recebidoEm, $payload);
            $resposta['coleta'] = ['resultado' => 'uid_invalido'];

            return $resposta;
        }

        [$resposta['evento']['id'], $resposta['coleta']] = DB::transaction(function () use ($dispositivo, $instalacao, $payload, $normalizado, $ocorridoEm, $recebidoEm): array {
            // Trava a lixeira ANTES de gravar o evento: a ordem é a do núcleo da coleta (só a lixeira).
            $lixeira = Lixeira::whereKey($instalacao->lixeira_id)->lockForUpdate()->firstOrFail();

            $eventoId = $this->gravar($instalacao, 'rfid_lido', $ocorridoEm, $recebidoEm, $payload);

            return [$eventoId, $this->coletaPorCartao($dispositivo, $lixeira, $normalizado, $ocorridoEm, $eventoId)];
        });

        return $resposta;
    }

    /**
     * Decide e tenta a coleta de um cartão com UID válido. Nunca devolve dado pessoal.
     *
     * @return array{resultado: string, motivo?: string}
     */
    private function coletaPorCartao(Dispositivo $dispositivo, Lixeira $lixeira, string $uid, CarbonImmutable $ocorridoEm, int $eventoId): array
    {
        // O schema não garante que dispositivo e lixeira sejam da mesma organização (CLAUDE.md §7);
        // a instalação deveria ter validado. Se não bater, nenhuma coleta, nem procura de cartão.
        if ((int) $dispositivo->organizacao_id !== (int) $lixeira->organizacao_id) {
            return ['resultado' => 'recusada', 'motivo' => 'inconsistencia_organizacao'];
        }

        // Só a organização da lixeira: o mesmo UID em outra organização é um cartão DESCONHECIDO aqui.
        $usuario = Usuario::where('organizacao_id', $lixeira->organizacao_id)->where('tag_rfid_uid', $uid)->first();

        if ($usuario === null) {
            return ['resultado' => 'cartao_desconhecido'];
        }

        if (
            ! in_array($usuario->papel, self::PAPEIS_DE_COLETA, true)
            || ! $usuario->temAcessoAtivo()
            || ! Gate::forUser($usuario)->allows('registrarColeta', $lixeira)
        ) {
            return ['resultado' => 'recusada', 'motivo' => 'cartao_nao_autorizado'];
        }

        $resultado = $this->coletas->registrarPorRfid($usuario, $lixeira, $ocorridoEm, $eventoId, $uid);

        if (isset($resultado['erro'])) {
            return ['resultado' => 'recusada', 'motivo' => $resultado['erro']];
        }

        return ['resultado' => $resultado['nova'] ? 'registrada' : 'duplicada'];
    }

    /**
     * Grava UMA linha em eventos, pelo query builder, com os instantes como texto ISO com Z e
     * microssegundos, como em leituras (CLAUDE.md §6.6): um Carbon como binding perderia o fuso e a fração.
     */
    private function gravar(Instalacao $instalacao, string $tipo, CarbonImmutable $ocorridoEm, CarbonImmutable $recebidoEm, stdClass $payload): int
    {
        return DB::table('eventos')->insertGetId([
            'instalacao_id' => $instalacao->id,
            'tipo' => $tipo,
            'ocorrido_em' => $ocorridoEm->format(TelemetriaService::FORMATO_BANCO),
            'recebido_em' => $recebidoEm->format(TelemetriaService::FORMATO_BANCO),
            'payload' => EventoRequest::jsonDoPayload($payload),
        ]);
    }
}
