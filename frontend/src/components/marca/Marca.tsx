import { cn } from '@/lib/utils'
import assinaturaFundoEscuro from '@/assets/marca/assinatura_fundo_escuro.svg'
import logoFundoClaro from '@/assets/marca/logo_fundo_claro.svg'
import logoFundoEscuro from '@/assets/marca/logo_fundo_escuro.svg'
import ods9 from '@/assets/marca/ods9.svg'

/**
 * Ativos da marca RenVia, preservados do material original (commit 4e45cab).
 * `logo_fundo_escuro.svg` é o mesmo desenho de `logo_fundo_claro.svg`, com o verde trocado pelo
 * claro (#eef5ed) que a própria assinatura usa sobre fundo escuro.
 */

export function Assinatura({ className }: { className?: string }) {
  return <img src={assinaturaFundoEscuro} alt="RenVia" className={cn('h-8 w-auto select-none', className)} draggable={false} />
}

export function Simbolo({ fundo = 'escuro', className, decorativo = false }: { fundo?: 'claro' | 'escuro'; className?: string; decorativo?: boolean }) {
  return (
    <img
      src={fundo === 'escuro' ? logoFundoEscuro : logoFundoClaro}
      alt={decorativo ? '' : 'RenVia'}
      aria-hidden={decorativo || undefined}
      className={cn('h-8 w-auto select-none', className)}
      draggable={false}
    />
  )
}

export function SeloOds9({ className }: { className?: string }) {
  return (
    <img
      src={ods9}
      alt="ODS 9: Indústria, inovação e infraestrutura"
      className={cn('size-9 rounded-[4px]', className)}
      draggable={false}
    />
  )
}
