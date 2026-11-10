import { KeyRound } from 'lucide-react'
import type { RespostaUsuarioComSenha, UsuarioAdm } from '@/api/tipos'
import { ConfirmarDialogo } from '@/components/formulario/ConfirmarDialogo'
import { redefinirSenha, useEmissaoDeSenha } from './consulta'

/**
 * Redefinição administrativa (PUT /usuarios/{id}/senha), Etapa 24: o admin NÃO escolhe a nova senha.
 * O servidor gera uma senha temporária, encerra as sessões abertas da pessoa e a devolve ao primeiro
 * acesso. A senha vai direto para `aoEmitirSenha` (estado local da página → modal de exibição única).
 */
export function SenhaDialogo({
  usuario,
  aoFechar,
  aoEmitirSenha,
}: {
  usuario: UsuarioAdm | null
  aoFechar: () => void
  aoEmitirSenha: (resposta: RespostaUsuarioComSenha) => void
}) {
  const emissao = useEmissaoDeSenha(redefinirSenha)

  async function confirmar() {
    if (!usuario || emissao.pendente) return
    const resposta = await emissao.emitir(usuario.id)
    if (resposta) {
      aoFechar()
      aoEmitirSenha(resposta)
    }
  }

  return (
    <ConfirmarDialogo
      aberto={usuario !== null}
      aoFechar={() => {
        emissao.limparErro()
        aoFechar()
      }}
      titulo={`Gerar nova senha temporária para ${usuario?.name ?? ''}?`}
      descricao="Não há recuperação por e-mail. O sistema gera uma senha temporária, que você entrega à pessoa; no próximo acesso ela cria a senha dela antes de usar a plataforma."
      rotuloConfirmar="Gerar senha temporária"
      pendente={emissao.pendente}
      erro={emissao.erro}
      aoConfirmar={() => void confirmar()}
    >
      <ul className="space-y-1.5 text-[13px] leading-relaxed text-muted-foreground">
        <li className="flex gap-2">
          <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />A senha atual deixa de valer na hora.
        </li>
        <li className="flex gap-2">
          <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          As sessões abertas dessa pessoa são encerradas.
        </li>
      </ul>
    </ConfirmarDialogo>
  )
}
