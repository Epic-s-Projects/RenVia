import { UserRoundKey } from 'lucide-react'
import { ModalSegredoUnico } from './ModalSegredoUnico'

export interface SenhaEmitida {
  nome: string
  email: string
  /** A senha temporária em claro. Vive só no estado local de quem abre o modal e some quando ele fecha. */
  senha: string
  motivo: 'criado' | 'redefinido' | 'reemitido'
}

/**
 * Exibe a senha TEMPORÁRIA de um usuário UMA vez (Etapa 24): no cadastro (admin criando admin/operador,
 * superadmin designando o administrador inicial), na redefinição administrativa e na reemissão antes
 * do primeiro acesso. Mesmo comportamento seguro do token de dispositivo (ModalSegredoUnico).
 *
 * NÃO é o token Bearer do ESP32: é a credencial de login de uma pessoa, que ela troca no primeiro acesso.
 */
export function ModalSenhaTemporaria({ emissao, aoConcluir }: { emissao: SenhaEmitida | null; aoConcluir: () => void }) {
  const titulo = emissao?.motivo === 'criado' ? 'Conta criada' : 'Nova senha temporária'
  return (
    <ModalSegredoUnico
      aoConcluir={aoConcluir}
      conteudo={
        emissao && {
          icone: <UserRoundKey className="size-5" />,
          titulo: `${titulo}: entregue esta senha a ${emissao.nome}`,
          descricao: (
            <>
              Senha temporária de <strong className="font-semibold text-foreground">{emissao.email}</strong>, gerada pelo sistema. Ela{' '}
              <strong className="font-semibold text-foreground">não poderá ser consultada novamente</strong>: o servidor guarda só um resumo irreversível.
            </>
          ),
          rotulo: `Senha temporária de ${emissao.nome}`,
          segredo: emissao.senha,
          rotuloCopiar: 'Copiar senha temporária',
          avisos: (
            <>
              <p>
                Entregue-a pessoalmente ou por um canal confiável. No primeiro acesso, {emissao.nome} será levado(a) à tela <strong>Crie sua senha pessoal</strong> e não usa a
                plataforma antes de trocá-la.
              </p>
              {emissao.motivo !== 'criado' && (
                <p>
                  A senha <strong>anterior já não funciona</strong>, e as sessões abertas dessa conta foram encerradas.
                </p>
              )}
              <p>Se ela se perder antes do primeiro acesso, gere outra: esta não pode ser recuperada.</p>
            </>
          ),
          confirmacao: 'Copiei ou anotei a senha temporária para entregá-la, e sei que não poderei vê-la de novo.',
          testId: 'senha-temporaria-em-claro',
        }
      }
    />
  )
}
