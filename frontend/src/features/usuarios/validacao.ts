/** Validação de cortesia do formulário de usuário (o Laravel é a garantia: 422). */
export function validarUsuario(v: {
  name: string
  email: string
  password: string
  confirmacao: string
  criando: boolean
  exigeOrganizacao: boolean
  organizacaoId: string
}): Record<string, string> {
  const e: Record<string, string> = {}
  if (!v.name.trim()) e.name = 'Informe o nome.'
  if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) e.email = 'Informe um e-mail válido.'
  if (v.exigeOrganizacao && !v.organizacaoId) e.organizacao_id = 'Escolha a organização.'
  if (v.criando) {
    if (v.password.length < 8) e.password = 'A senha precisa de pelo menos 8 caracteres.'
    if (v.confirmacao !== v.password) e.password_confirmation = 'A confirmação não confere com a senha.'
  }
  return e
}

/** Redefinição de senha: mesma regra da criação. */
export function validarNovaSenha(password: string, confirmacao: string): Record<string, string> {
  const e: Record<string, string> = {}
  if (password.length < 8) e.password = 'A senha precisa de pelo menos 8 caracteres.'
  if (confirmacao !== password) e.password_confirmation = 'A confirmação não confere com a senha.'
  return e
}
