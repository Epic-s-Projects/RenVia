<?php

namespace App\Models;

use App\Models\Concerns\IsoladoPorLixeira;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Tabela instalacoes (RenVia/database/05_instalacoes.sql).
 * Vínculo dispositivo-lixeira ao longo do tempo; guarda a calibração de peso do par.
 */
class Instalacao extends Model
{
    use IsoladoPorLixeira;

    /** Maior valor de NUMERIC(6,3), a coluna leituras.peso_kg. */
    public const PESO_KG_MAXIMO = 999.999;

    protected $table = 'instalacoes';

    protected $fillable = [
        'dispositivo_id',
        'lixeira_id',
        'iniciada_em',
        'encerrada_em',
        'peso_offset',
        'peso_escala',
        'observacao',
    ];

    protected function casts(): array
    {
        return [
            'iniciada_em' => 'datetime',
            'encerrada_em' => 'datetime',
            'peso_escala' => 'decimal:4',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    /** Instalação ativa = ainda não encerrada. */
    public function scopeAtiva(Builder $query): Builder
    {
        return $query->whereNull('encerrada_em');
    }

    /**
     * peso_kg de uma leitura (CLAUDE.md §11.4, contrato §9.2):
     *
     *     (peso_raw − peso_offset) / peso_escala
     *
     * Ordem (Etapa 14, mesma lógica da ocupação): calcular, arredondar para 3 casas
     * (meio-ponto se afasta do zero, o padrão do round()), depois aplicar os limites.
     * Assim os limites valem para o número que será gravado:
     * - acima de 999,999 → NULL (não cabe em NUMERIC(6,3));
     * - negativo (deriva do zero) → 0 (chk_leituras_peso).
     *
     * NULL também quando falta peso_raw ou a calibração (módulo não instalado/calibrado).
     * Devolve string com 3 casas, para gravar o valor exato, sem representação de float.
     */
    public function pesoKgPara(?int $pesoRaw): ?string
    {
        if ($pesoRaw === null || $this->peso_offset === null || $this->peso_escala === null) {
            return null;
        }

        // peso_escala vem como string (cast decimal:4); peso_escala = 0 é barrado por chk_instalacoes_escala.
        $pesoKg = round(($pesoRaw - $this->peso_offset) / (float) $this->peso_escala, 3);

        if ($pesoKg > self::PESO_KG_MAXIMO) {
            return null;
        }

        if ($pesoKg < 0) {
            $pesoKg = 0.0;
        }

        return number_format($pesoKg, 3, '.', '');
    }

    public function dispositivo(): BelongsTo
    {
        return $this->belongsTo(Dispositivo::class, 'dispositivo_id');
    }

    public function lixeira(): BelongsTo
    {
        return $this->belongsTo(Lixeira::class, 'lixeira_id');
    }

    public function leituras(): HasMany
    {
        return $this->hasMany(Leitura::class, 'instalacao_id');
    }

    public function eventos(): HasMany
    {
        return $this->hasMany(Evento::class, 'instalacao_id');
    }
}
