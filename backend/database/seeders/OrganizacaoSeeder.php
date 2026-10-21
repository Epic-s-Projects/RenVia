<?php

namespace Database\Seeders;

use App\Models\Organizacao;
use Illuminate\Database\Seeder;

/**
 * Cria a organização de desenvolvimento (FHO).
 * Idempotente: a chave natural é o CNPJ (UNIQUE no banco).
 */
class OrganizacaoSeeder extends Seeder
{
    /**
     * CNPJ SINTÉTICO, com dígitos verificadores válidos (módulo 11).
     * NÃO é o CNPJ da FHO nem de nenhuma empresa real: a raiz 11.111.111 foi
     * escolhida de propósito para ser obviamente fictícia.
     *
     * Os demais seeders localizam a organização por esta constante.
     * Se for trocada, o seeder cria OUTRA organização; em dev, limpe o banco antes.
     */
    public const CNPJ = '11.111.111/0001-91';

    public function run(): void
    {
        $organizacao = Organizacao::firstOrCreate(
            ['cnpj' => self::CNPJ],
            [
                'nome' => 'FHO — Fundação Hermínio Ometto',
                'tipo' => 'universidade',
                // Placeholders: domínio .invalid nunca resolve e (00) não é DDD real.
                'email' => 'contato@exemplo.invalid',
                'telefone' => '(00) 00000-0000',
                'cidade' => 'Araras',
                'estado' => 'SP',
            ]
        );

        $this->command?->info($organizacao->wasRecentlyCreated
            ? "Organização criada: {$organizacao->nome}"
            : "Organização já existe: {$organizacao->nome}");
    }
}
