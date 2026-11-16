import { useLayoutEffect, useRef, type ChangeEvent, type ComponentProps } from 'react'
import { Input } from '@/components/ui/input'
import { editarTelefone } from '@/lib/telefone'

type Props = Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type' | 'inputMode' | 'maxLength'> & {
  value: string
  /** Recebe SEMPRE o valor já mascarado, (XX) XXXXX-XXXX (parcial enquanto a pessoa digita). */
  onValueChange: (valor: string) => void
}

/**
 * Campo de telefone celular com máscara (XX) XXXXX-XXXX. Texto (não `tel`/`number`) com teclado numérico:
 * a máscara tem parênteses, espaço e hífen. A lógica de digitar, apagar, colar e editar no meio fica em
 * `lib/telefone.ts`; aqui só se devolve o cursor ao lugar certo, porque um campo controlado o manda
 * para o fim a cada reescrita do valor.
 */
export function InputTelefone({ value, onValueChange, ...resto }: Props) {
  const ref = useRef<HTMLInputElement>(null)
  const cursor = useRef<number | null>(null)

  // Depois de cada render: só mexe no cursor se esta edição pediu, para não roubar o cursor de fora.
  useLayoutEffect(() => {
    const campo = ref.current
    if (cursor.current !== null && campo && document.activeElement === campo) campo.setSelectionRange(cursor.current, cursor.current)
    cursor.current = null
  })

  function aoMudar(evento: ChangeEvent<HTMLInputElement>) {
    const campo = evento.target
    const tipo = (evento.nativeEvent as InputEvent).inputType ?? ''
    const edicao = editarTelefone(value, campo.value, campo.selectionStart ?? campo.value.length, tipo)
    cursor.current = edicao.cursor
    if (edicao.valor === value) {
      // Nada mudou no estado (letra rejeitada): não haverá render, então o React só devolve o texto antigo.
      // Repõe o cursor logo depois disso.
      queueMicrotask(() => {
        if (ref.current && document.activeElement === ref.current) ref.current.setSelectionRange(edicao.cursor, edicao.cursor)
        cursor.current = null
      })
    }
    onValueChange(edicao.valor)
  }

  return <Input {...resto} ref={ref} type="text" inputMode="numeric" autoComplete="tel-national" placeholder="(00) 00000-0000" value={value} onChange={aoMudar} />
}
