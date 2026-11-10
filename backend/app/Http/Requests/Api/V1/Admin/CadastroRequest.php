<?php

namespace App\Http\Requests\Api\V1\Admin;

use App\Models\Usuario;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Base dos Form Requests administrativos (Etapa 20).
 *
 * authorize() só barra pelo PAPEL (operador nunca administra; organizações só o superadmin), para o
 * 403 vir antes de qualquer 422 de validação. Quem pode o quê sobre CADA registro continua decidido
 * no controller, nesta ordem: scope visivelPara (outra organização = 404) e depois a Policy (403),
 * porque depende do registro-alvo, que só é buscado lá (o padrão do RedefinirSenhaRequest).
 *
 * organizacao_id (CLAUDE.md §7): a organização é SEMPRE derivada do usuário logado e NUNCA vem do
 * frontend (enviar = 422). Até a Etapa 23 o superadmin a informava ao criar lixeira, dispositivo ou
 * usuário; desde a Etapa 24 ele não cria nada operacional (papel.organizacional → 403), então a
 * regra vale para todos. Nenhuma atualização muda a organização de um registro: isso quebraria o
 * isolamento e os vínculos históricos (instalações, leituras, coletas).
 *
 * Números do corpo usam "integer:strict"/"numeric:strict": o JSON do React manda número, e sem o
 * strict "123" e true seriam aceitos (como na telemetria).
 */
abstract class CadastroRequest extends FormRequest
{
    /**
     * Etapa 24: cadastro INSTITUCIONAL (organizações) é só do superadmin; cadastro OPERACIONAL e de
     * usuários, só do admin. Antes, o superadmin passava nos dois.
     */
    public function authorize(): bool
    {
        /** @var Usuario $usuario */
        $usuario = $this->user();

        return $this->somenteSuperadmin() ? $usuario->ehSuperadmin() : $usuario->ehAdmin();
    }

    /** Organizações e administrador inicial: só o superadmin. */
    protected function somenteSuperadmin(): bool
    {
        return false;
    }

    /** Regra de organizacao_id na CRIAÇÃO: proibida para todos (a organização é a do usuário logado). */
    protected function regraDeOrganizacaoNaCriacao(): array
    {
        return ['prohibited'];
    }

    /** A organização do registro criado: sempre a do usuário logado (admin). */
    public function organizacaoId(): int
    {
        /** @var Usuario $usuario */
        $usuario = $this->user();

        return (int) $usuario->organizacao_id;
    }

    public function messages(): array
    {
        return [
            'required' => 'O campo :attribute é obrigatório.',
            'string' => 'O campo :attribute deve ser um texto.',
            'max' => 'O campo :attribute deve ter no máximo :max (caracteres ou valor).',
            'min' => 'O campo :attribute deve ser no mínimo :min.',
            'between' => 'O campo :attribute deve estar entre :min e :max.',
            'integer' => 'O campo :attribute deve ser um número inteiro.',
            'numeric' => 'O campo :attribute deve ser um número.',
            'decimal' => 'O campo :attribute deve ter no máximo :decimal casas decimais.',
            'boolean' => 'O campo :attribute deve ser verdadeiro ou falso.',
            'in' => 'O campo :attribute deve ser um de: :values.',
            'exists' => 'O valor de :attribute não foi encontrado.',
            'unique' => 'Já existe um registro com este :attribute.',
            'email' => 'O campo :attribute deve ser um e-mail válido.',
            'regex' => 'O campo :attribute está em formato inválido.',
            'confirmed' => 'A confirmação de :attribute não confere.',
            'prohibited' => 'O campo :attribute não pode ser enviado nesta requisição.',
            'filled' => 'O campo :attribute não pode ser vazio.',
        ];
    }

    /** O nome do campo na mensagem é o próprio nome (altura_util_mm), não "altura util mm". */
    public function attributes(): array
    {
        $campos = array_keys($this->rules());

        return array_combine($campos, $campos);
    }
}
