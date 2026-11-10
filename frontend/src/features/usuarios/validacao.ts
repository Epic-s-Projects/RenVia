/**
 * Validação de cortesia do formulário de usuário (o Laravel é a garantia: 422).
 *
 * Etapa 24: não há senha no formulário (o servidor gera a temporária) nem organização (é a do admin).
 * A validação da senha PRÓPRIA (primeiro acesso e troca voluntária) está em features/auth/senhaPropria.ts.
 */
export function validarUsuario(v: { name: string; email: string }): Record<string, string> {
  const e: Record<string, string> = {}
  if (!v.name.trim()) e.name = 'Informe o nome.'
  if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) e.email = 'Informe um e-mail válido.'
  return e
}
