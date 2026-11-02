<?php

namespace App\Console\Commands;

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Organizacao;
use Carbon\CarbonImmutable;
use Database\Seeders\OrganizacaoSeeder;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use RuntimeException;

/**
 * Cria lixeiras e dispositivos SIMULADOS (REN-002.. e SIM-002..) e entrega as credenciais ao
 * simulador Python por um arquivo ignorado pelo Git (contrato §13.1).
 *
 * - Idempotente: a chave natural é (organizacao_id, codigo), como nos seeders.
 * - `--ate=N` é um ALVO ("devem existir REN-002..REN-N"), não uma quantidade a criar.
 * - Os tokens NÃO são impressos: ficam só no arquivo. 19 segredos no terminal acabariam no
 *   histórico do shell e em tela compartilhada.
 * - Nunca toca em dispositivo real: um código SIM-NNN que já exista como `real` é erro.
 */
class ProvisionarSimulados extends Command
{
    protected $signature = 'renvia:provisionar-simulados
        {--ate=2 : Maior número de lixeira a garantir (REN-002..REN-N); 2 = um dispositivo}
        {--iniciada-ha-dias=180 : Quantos dias atrás começa a instalação (limita o histórico máximo)}
        {--arquivo= : Caminho do JSON de credenciais (padrão: storage/app/private/simulador-credenciais.json)}
        {--rotacionar=* : Gera novo token para este dispositivo SIMULADO (ex.: SIM-007). Pode repetir}
        {--force : Permite rodar fora de local/testing}';

    protected $description = 'Cria lixeiras e dispositivos simulados e grava as credenciais para o simulador';

    /** Piso de plausibilidade de um dispositivo simulado (CLAUDE.md §11.6). */
    private const PISO_TEMPO = '2025-01-01T00:00:00Z';

    private const FORMATO_ISO = 'Y-m-d\TH:i:s\Z';

    /** Passo da grade de coordenadas, em graus (cerca de 55 m). */
    private const PASSO_GRADE = 0.0005;

    private const LARGURA_GRADE = 5;

    /**
     * Perfis na ordem em que são atribuídos: REN-00N recebe o perfil (N − 2) mod 3.
     * O modelo de lixeira acompanha o perfil. Os valores são HIPOTÉTICOS (não são produtos
     * reais); a lixeira física só será medida quando chegar.
     */
    private const PERFIS = [
        'corredor' => ['rotulo' => 'corredor', 'altura_util_mm' => 260, 'zona_morta_mm' => 20, 'volume_util_l' => '10.00', 'litros' => 10],
        'sala_aula' => ['rotulo' => 'sala de aula', 'altura_util_mm' => 380, 'zona_morta_mm' => 20, 'volume_util_l' => '30.00', 'litros' => 30],
        'refeitorio' => ['rotulo' => 'refeitório', 'altura_util_mm' => 520, 'zona_morta_mm' => 20, 'volume_util_l' => '50.00', 'litros' => 50],
    ];

    /** Marca de lixeira simulada na descrição; é o que impede reaproveitar uma lixeira real. */
    public const MARCA_SIMULADA = '[SIMULADA]';

    /**
     * Tudo o que depende só do número da lixeira (determinístico, sem sorteio).
     *
     * @return array{perfil: string, descricao: string, latitude: string, longitude: string, altura_util_mm: int, zona_morta_mm: int, volume_util_l: string}
     */
    public static function catalogo(int $numero): array
    {
        $nomes = array_keys(self::PERFIS);
        $perfil = $nomes[($numero - 2) % count($nomes)];
        $modelo = self::PERFIS[$perfil];

        // Grade ao redor de 0,0 (a sentinela da REN-001), começando em +1 passo para nunca
        // coincidir com ela. Continua obviamente sintética: fica no Atlântico.
        $indice = $numero - 2;
        $linha = intdiv($indice, self::LARGURA_GRADE) + 1;
        $coluna = ($indice % self::LARGURA_GRADE) + 1;

        return [
            'perfil' => $perfil,
            'descricao' => sprintf('%s Perfil %s (%d L)', self::MARCA_SIMULADA, $modelo['rotulo'], $modelo['litros']),
            'latitude' => number_format($linha * self::PASSO_GRADE, 6, '.', ''),
            'longitude' => number_format($coluna * self::PASSO_GRADE, 6, '.', ''),
            'altura_util_mm' => $modelo['altura_util_mm'],
            'zona_morta_mm' => $modelo['zona_morta_mm'],
            'volume_util_l' => $modelo['volume_util_l'],
        ];
    }

    public function handle(): int
    {
        if (! app()->environment(['local', 'testing']) && ! $this->option('force')) {
            $this->error('Este comando só roda em ambiente local ou de testes (use --force para ignorar).');

            return self::FAILURE;
        }

        $ate = filter_var($this->option('ate'), FILTER_VALIDATE_INT, ['options' => ['min_range' => 2, 'max_range' => 999]]);
        $dias = filter_var($this->option('iniciada-ha-dias'), FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 3650]]);

        if ($ate === false || $dias === false) {
            $this->error('--ate deve ser um inteiro de 2 a 999 e --iniciada-ha-dias um inteiro de 1 a 3650.');

            return self::FAILURE;
        }

        $iniciadaEm = CarbonImmutable::now('UTC')->subDays($dias);

        if ($iniciadaEm->lt(CarbonImmutable::parse(self::PISO_TEMPO))) {
            $this->error('A instalação começaria antes de '.self::PISO_TEMPO.', o piso aceito para dispositivos simulados.');

            return self::FAILURE;
        }

        $rotacionar = array_values(array_unique($this->option('rotacionar')));

        foreach ($rotacionar as $codigo) {
            if (! preg_match('/^SIM-\d{3}$/', $codigo)) {
                $this->error("--rotacionar só aceita códigos SIM-NNN (recebido: {$codigo}).");

                return self::FAILURE;
            }
        }

        $organizacao = Organizacao::where('cnpj', OrganizacaoSeeder::CNPJ)->first();

        if ($organizacao === null) {
            $this->error('Organização de desenvolvimento não encontrada. Rode "php artisan db:seed" antes.');

            return self::FAILURE;
        }

        // Um dispositivo REAL nunca pode ter o token rotacionado por aqui; recusa antes de mudar qualquer coisa.
        foreach ($rotacionar as $codigo) {
            $existente = Dispositivo::where('organizacao_id', $organizacao->id)->where('codigo', $codigo)->first();

            if ($existente !== null && $existente->tipo !== 'simulado') {
                $this->error("{$codigo} não é um dispositivo simulado: o token não será rotacionado.");

                return self::FAILURE;
            }
        }

        $caminho = $this->option('arquivo') ?: storage_path('app/private/simulador-credenciais.json');

        try {
            $credenciais = $this->lerCredenciais($caminho);
            $linhas = [];

            // "function () use (&$credenciais)" e não "fn": a função seta captura por valor e as
            // entradas gravadas dentro da transação não chegariam ao próximo dispositivo.
            for ($numero = 2; $numero <= $ate; $numero++) {
                $linhas[] = DB::transaction(function () use ($organizacao, $numero, $iniciadaEm, $caminho, &$credenciais) {
                    return $this->provisionarUm($organizacao, $numero, $iniciadaEm, $caminho, $credenciais);
                });
            }

            foreach ($rotacionar as $codigo) {
                $linhas[] = DB::transaction(function () use ($organizacao, $codigo, $caminho, &$credenciais) {
                    return $this->rotacionarUm($organizacao, $codigo, $caminho, $credenciais);
                });
            }
        } catch (RuntimeException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $this->table(['Lixeira', 'Dispositivo', 'Id', 'Situação'], $linhas);
        $this->info("Credenciais em: {$caminho}");
        $this->warn('Os tokens NÃO são impressos. O arquivo contém segredos em claro e serve apenas para desenvolvimento.');

        return self::SUCCESS;
    }

    /**
     * Garante lixeira, dispositivo e instalação ativa de UM par, e grava a credencial.
     * Tudo numa transação; o arquivo é gravado ANTES do commit, então um token nunca fica só no banco.
     *
     * @return array{string, string, int, string}
     */
    private function provisionarUm(Organizacao $organizacao, int $numero, CarbonImmutable $iniciadaEm, string $caminho, array &$credenciais): array
    {
        $cat = self::catalogo($numero);
        $codigoLixeira = sprintf('REN-%03d', $numero);
        $codigoDispositivo = sprintf('SIM-%03d', $numero);

        $lixeira = Lixeira::firstOrCreate(
            ['organizacao_id' => $organizacao->id, 'codigo' => $codigoLixeira],
            [
                'descricao' => $cat['descricao'],
                'latitude' => $cat['latitude'],
                'longitude' => $cat['longitude'],
                'altura_util_mm' => $cat['altura_util_mm'],
                'zona_morta_mm' => $cat['zona_morta_mm'],
                'volume_util_l' => $cat['volume_util_l'],
            ]
        );

        // Recarrega para ter os defaults do banco (intervalo_envio_s etc.) quando acabou de ser criada.
        $lixeira->refresh();

        // Uma lixeira real com o mesmo código não pode virar simulada por engano.
        if (! str_starts_with($lixeira->descricao, self::MARCA_SIMULADA)) {
            throw new RuntimeException("A lixeira {$codigoLixeira} já existe e não foi criada como simulada (descrição sem ".self::MARCA_SIMULADA.'). Nada foi alterado nela.');
        }

        $dispositivo = Dispositivo::where('organizacao_id', $organizacao->id)->where('codigo', $codigoDispositivo)->first();

        if ($dispositivo !== null && $dispositivo->tipo !== 'simulado') {
            throw new RuntimeException("{$codigoDispositivo} já existe como dispositivo {$dispositivo->tipo}. Nada foi alterado nele.");
        }

        $token = null;
        $situacao = 'existente';

        if ($dispositivo === null) {
            $segredo = self::gerarSegredo();
            $dispositivo = Dispositivo::create([
                'organizacao_id' => $organizacao->id,
                'codigo' => $codigoDispositivo,
                'tipo' => 'simulado',
                'token_hash' => Hash::make($segredo),
                // Valor deliberadamente não-versão; o simulador informa o seu no primeiro envio.
                'firmware' => 'nao-reportado',
            ]);
            $token = "{$dispositivo->id}.{$segredo}";
            $situacao = 'criado';
        }

        // Regra obrigatória do CLAUDE.md §7: o schema não impede o par de organizações diferentes.
        if ((int) $dispositivo->organizacao_id !== (int) $lixeira->organizacao_id) {
            throw new RuntimeException("{$codigoDispositivo} e {$codigoLixeira} pertencem a organizações diferentes.");
        }

        $instalacao = $this->garantirInstalacao($dispositivo, $lixeira, $iniciadaEm);

        $token ??= $credenciais[$codigoDispositivo]['token'] ?? null;

        if ($token === null) {
            $this->warn("{$codigoDispositivo} já existe, mas o arquivo de credenciais não tem o token dele. Use --rotacionar={$codigoDispositivo}.");
        } else {
            $credenciais[$codigoDispositivo] = $this->entrada($dispositivo, $lixeira, $instalacao, $cat['perfil'], $token);
            $this->gravarCredenciais($caminho, $credenciais);
        }

        return [$codigoLixeira, $codigoDispositivo, $dispositivo->id, $situacao];
    }

    /**
     * Mesma lógica do InstalacaoSeeder: aceita o par já instalado, recusa conflito com outro vínculo
     * ativo (em vez de violar o índice parcial) e nunca altera uma instalação existente.
     */
    private function garantirInstalacao(Dispositivo $dispositivo, Lixeira $lixeira, CarbonImmutable $iniciadaEm): Instalacao
    {
        $ativaDoDispositivo = Instalacao::ativa()->where('dispositivo_id', $dispositivo->id)->first();
        $ativaDaLixeira = Instalacao::ativa()->where('lixeira_id', $lixeira->id)->first();

        if ($ativaDoDispositivo && $ativaDaLixeira && $ativaDoDispositivo->is($ativaDaLixeira)) {
            return $ativaDoDispositivo;
        }

        if ($ativaDoDispositivo || $ativaDaLixeira) {
            throw new RuntimeException(
                "{$dispositivo->codigo} ou {$lixeira->codigo} já possui instalação ativa com outro par; encerre-a antes de provisionar."
            );
        }

        return Instalacao::create([
            'dispositivo_id' => $dispositivo->id,
            'lixeira_id' => $lixeira->id,
            'iniciada_em' => $iniciadaEm,
            'observacao' => 'Instalação simulada.',
        ]);
    }

    /** @return array{string, string, int, string} */
    private function rotacionarUm(Organizacao $organizacao, string $codigo, string $caminho, array &$credenciais): array
    {
        $dispositivo = Dispositivo::where('organizacao_id', $organizacao->id)->where('codigo', $codigo)->first();

        if ($dispositivo === null) {
            throw new RuntimeException("{$codigo} não existe; provisione-o antes de rotacionar.");
        }

        if ($dispositivo->tipo !== 'simulado') {
            throw new RuntimeException("{$codigo} não é um dispositivo simulado: o token não será rotacionado.");
        }

        $instalacao = $dispositivo->instalacoes()->ativa()->first();

        if ($instalacao === null) {
            throw new RuntimeException("{$codigo} não tem instalação ativa; não há o que descrever no arquivo de credenciais.");
        }

        $segredo = self::gerarSegredo();
        $dispositivo->token_hash = Hash::make($segredo);
        $dispositivo->save();

        $numero = (int) substr($codigo, 4);
        $credenciais[$codigo] = $this->entrada(
            $dispositivo,
            $instalacao->lixeira,
            $instalacao,
            self::catalogo($numero)['perfil'],
            "{$dispositivo->id}.{$segredo}",
        );
        $this->gravarCredenciais($caminho, $credenciais);

        return [$instalacao->lixeira->codigo, $codigo, $dispositivo->id, 'token rotacionado'];
    }

    /** Descreve o dispositivo ao simulador. Geometria e instalação vêm SEMPRE do banco. */
    private function entrada(Dispositivo $dispositivo, Lixeira $lixeira, Instalacao $instalacao, string $perfil, string $token): array
    {
        return [
            'lixeira_codigo' => $lixeira->codigo,
            'dispositivo_codigo' => $dispositivo->codigo,
            'dispositivo_id' => $dispositivo->id,
            'tipo' => $dispositivo->tipo,
            'token' => $token,
            'perfil' => $perfil,
            'altura_util_mm' => (int) $lixeira->altura_util_mm,
            'zona_morta_mm' => (int) $lixeira->zona_morta_mm,
            'intervalo_envio_s' => (int) $lixeira->intervalo_envio_s,
            'iniciada_em' => CarbonImmutable::parse($instalacao->iniciada_em)->utc()->format(self::FORMATO_ISO),
        ];
    }

    /** @return array<string, array<string, mixed>> entradas por código de dispositivo */
    private function lerCredenciais(string $caminho): array
    {
        if (! is_file($caminho)) {
            return [];
        }

        $dados = json_decode((string) file_get_contents($caminho), true);

        // Arquivo ilegível: não sobrescrever, senão os tokens existentes se perdem.
        if (! is_array($dados) || ! is_array($dados['dispositivos'] ?? null)) {
            throw new RuntimeException("O arquivo de credenciais existe mas não é um JSON válido: {$caminho}. Corrija ou apague-o antes de continuar.");
        }

        $porCodigo = [];

        foreach ($dados['dispositivos'] as $entrada) {
            $porCodigo[$entrada['dispositivo_codigo']] = $entrada;
        }

        return $porCodigo;
    }

    private function gravarCredenciais(string $caminho, array $porCodigo): void
    {
        ksort($porCodigo);

        $diretorio = dirname($caminho);

        if (! is_dir($diretorio)) {
            mkdir($diretorio, 0775, true);
        }

        $json = json_encode([
            'versao' => 1,
            'atualizado_em' => CarbonImmutable::now('UTC')->format(self::FORMATO_ISO),
            'dispositivos' => array_values($porCodigo),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);

        if (file_put_contents($caminho, $json."\n", LOCK_EX) === false) {
            throw new RuntimeException("Não foi possível gravar o arquivo de credenciais: {$caminho}");
        }
    }

    /** 32 bytes aleatórios em base64url (43 caracteres, sem ponto), como no contrato §2.3. */
    private static function gerarSegredo(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }
}
