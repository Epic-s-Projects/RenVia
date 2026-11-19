<?php

namespace Database\Seeders;

use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    /**
     * A ordem segue as dependências de FK.
     */
    public function run(): void
    {
        $this->call([
            OrganizacaoSeeder::class,
            UsuarioSeeder::class,
            LixeiraSeeder::class,
            DispositivoSeeder::class,
            InstalacaoSeeder::class,
        ]);
    }
}
