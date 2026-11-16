import { KeyRound } from 'lucide-react'
import { ModalSegredoUnico } from '@/components/credencial/ModalSegredoUnico'

export interface TokenEmitido {
  codigo: string
  /** O segredo em claro. Vive só no estado local de quem abre o modal e some quando ele fecha. */
  token: string
  motivo: 'criado' | 'rotacionado'
  /** Muda só o texto de orientação (secrets.h do firmware × simulador Python). Padrão: real. */
  tipo?: 'real' | 'simulado'
}

/**
 * Exibe o token do dispositivo UMA vez (contrato-administracao §5). O comportamento seguro (nada em
 * cache/storage/URL, Esc e clique fora não fecham, some do DOM ao concluir) é o do
 * ModalSegredoUnico, compartilhado com a senha temporária de usuário (Etapa 24).
 */
export function ModalToken({ emissao, aoConcluir }: { emissao: TokenEmitido | null; aoConcluir: () => void }) {
  const simulado = emissao?.tipo === 'simulado'
  return (
    <ModalSegredoUnico
      aoConcluir={aoConcluir}
      conteudo={
        emissao && {
          icone: <KeyRound className="size-5" />,
          titulo: `${simulado ? 'Token gerado' : emissao.motivo === 'criado' ? 'Dispositivo criado' : 'Token rotacionado'}: copie o token agora`,
          descricao: (
            <>
              Este é o token de <strong className="font-semibold text-foreground">{emissao.codigo}</strong>. Ele{' '}
              <strong className="font-semibold text-foreground">não será mostrado de novo</strong>: o servidor guarda só um resumo irreversível.
            </>
          ),
          rotulo: `Token de ${emissao.codigo}`,
          segredo: emissao.token,
          rotuloCopiar: 'Copiar token',
          avisos: (
            <>
              {simulado ? (
                <p>
                  Use-o no <strong>simulador Python</strong> (que envia leituras pela API de telemetria). O Simulador manual do dashboard <strong>não usa token</strong>. Se perder, gere outro: o
                  token atual deixa de valer na hora.
                </p>
              ) : (
                <p>
                  Coloque-o no <code className="font-mono">secrets.h</code> do firmware (ou na configuração do simulador). Se perder, o caminho é <strong>rotacionar</strong>: o token
                  atual deixa de valer na hora e o ESP32 precisa ser regravado.
                </p>
              )}
              {emissao.motivo === 'rotacionado' && (
                <p>
                  O token <strong>anterior já não funciona</strong>: o dispositivo fica sem autenticar até receber este.
                </p>
              )}
            </>
          ),
          confirmacao: 'Guardei o token em local seguro e sei que não poderei vê-lo de novo.',
          testId: 'token-em-claro',
        }
      }
    />
  )
}
