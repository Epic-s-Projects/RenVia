import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import type { Organizacao, TipoOrganizacao } from '@/api/tipos'
import { AvisoDeErro, Campo, SelectNativo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { InputTelefone } from '@/components/formulario/InputTelefone'
import { Input } from '@/components/ui/input'
import { ROTULO_TIPO_ORGANIZACAO, TIPOS_ORGANIZACAO, UFS } from './apresentacao'
import { mascararCnpj } from './cnpj'
import { validarOrganizacao, type Valores } from './validacao'
import { type CorpoOrganizacao, useAtualizarOrganizacao, useCriarOrganizacao } from './consulta'

const CAMPOS = ['nome', 'cnpj', 'tipo', 'email', 'telefone', 'cidade', 'estado'] as const

const VAZIO: Valores = { nome: '', cnpj: '', tipo: '', email: '', telefone: '', cidade: '', estado: '' }

function valoresIniciais(o?: Organizacao): Valores {
  return o ? { nome: o.nome, cnpj: o.cnpj, tipo: o.tipo, email: o.email, telefone: o.telefone, cidade: o.cidade, estado: o.estado } : VAZIO
}

export function FormularioOrganizacao({ aberto, aoFechar, organizacao }: { aberto: boolean; aoFechar: () => void; organizacao?: Organizacao }) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-xl">{aberto && <Corpo organizacao={organizacao} aoFechar={aoFechar} />}</DialogContent>
    </Dialog>
  )
}

function Corpo({ organizacao, aoFechar }: { organizacao?: Organizacao; aoFechar: () => void }) {
  const edicao = organizacao !== undefined
  const criar = useCriarOrganizacao()
  const atualizar = useAtualizarOrganizacao(organizacao?.id ?? 0)
  const acao = edicao ? atualizar : criar
  const [v, setV] = useState<Valores>(() => valoresIniciais(organizacao))
  const [locais, setLocais] = useState<Partial<Record<keyof Valores, string>>>({})
  const definir = <K extends keyof Valores>(campo: K, valor: Valores[K]) => setV((a) => ({ ...a, [campo]: valor }))

  // Atualização parcial: só o que mudou (o 403/404/409 também não depende de reenviar tudo).
  function corpo(): CorpoOrganizacao {
    const novo: CorpoOrganizacao = {
      nome: v.nome.trim(),
      cnpj: v.cnpj,
      tipo: v.tipo as TipoOrganizacao,
      email: v.email.trim(),
      telefone: v.telefone.trim(),
      cidade: v.cidade.trim(),
      estado: v.estado,
    }
    if (!organizacao) return novo
    const inicial = valoresIniciais(organizacao)
    return Object.fromEntries(Object.entries(novo).filter(([k, valor]) => valor !== (inicial as unknown as Record<string, string>)[k])) as CorpoOrganizacao
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (acao.isPending) return
    const problemas = validarOrganizacao(v, organizacao ? valoresIniciais(organizacao) : undefined)
    setLocais(problemas)
    if (Object.keys(problemas).length > 0) return
    const enviado = corpo()
    if (edicao && Object.keys(enviado).length === 0) {
      aoFechar()
      return
    }
    acao.mutate(enviado, {
      onSuccess: () => {
        toast.success(edicao ? 'Organização atualizada.' : 'Organização criada.', {
          description: edicao ? undefined : 'Ela ainda não tem administrador: crie um em Usuários, informando esta organização.',
        })
        aoFechar()
      },
    })
  }

  const erro = (campo: keyof Valores) => locais[campo] ?? erroDoCampo(acao.erro, campo)

  return (
    <form onSubmit={enviar} noValidate className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>{edicao ? `Editar ${organizacao.nome}` : 'Nova organização'}</DialogTitle>
        <DialogDescription>Quem usa o RenVia: universidade, empresa, escola ou órgão público. Cada organização enxerga só os próprios dados.</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <AvisoDeErro erro={acao.erro} extras={camposSemLugar(acao.erro, CAMPOS)} />
        <Campo rotulo="Nome" obrigatorio erro={erro('nome')}>
          {(p) => <Input {...p} value={v.nome} onChange={(e) => definir('nome', e.target.value)} maxLength={150} autoFocus className="h-10 bg-campo" />}
        </Campo>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="CNPJ" obrigatorio erro={erro('cnpj')} dica="14 dígitos; a máscara é preenchida por você. Os dígitos verificadores não são conferidos (uso acadêmico).">
            {(p) => (
              <Input
                {...p}
                value={v.cnpj}
                onChange={(e) => definir('cnpj', mascararCnpj(e.target.value))}
                inputMode="numeric"
                placeholder="00.000.000/0000-00"
                className="h-10 bg-campo tabular-nums"
              />
            )}
          </Campo>
          <Campo rotulo="Tipo" obrigatorio erro={erro('tipo')}>
            {(p) => (
              <SelectNativo {...p} value={v.tipo} onChange={(e) => definir('tipo', e.target.value as TipoOrganizacao | '')}>
                <option value="">Selecione…</option>
                {TIPOS_ORGANIZACAO.map((t) => (
                  <option key={t} value={t}>
                    {ROTULO_TIPO_ORGANIZACAO[t]}
                  </option>
                ))}
              </SelectNativo>
            )}
          </Campo>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="E-mail" obrigatorio erro={erro('email')}>
            {(p) => <Input {...p} type="email" value={v.email} onChange={(e) => definir('email', e.target.value)} maxLength={160} className="h-10 bg-campo" />}
          </Campo>
          <Campo rotulo="Telefone" obrigatorio erro={erro('telefone')} dica="Celular com DDD: (XX) XXXXX-XXXX.">
            {(p) => <InputTelefone {...p} value={v.telefone} onValueChange={(t) => definir('telefone', t)} className="h-10 bg-campo tabular-nums" />}
          </Campo>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <Campo rotulo="Cidade" obrigatorio erro={erro('cidade')}>
            {(p) => <Input {...p} value={v.cidade} onChange={(e) => definir('cidade', e.target.value)} maxLength={100} className="h-10 bg-campo" />}
          </Campo>
          <Campo rotulo="UF" obrigatorio erro={erro('estado')}>
            {(p) => (
              <SelectNativo {...p} value={v.estado} onChange={(e) => definir('estado', e.target.value)}>
                <option value="">UF</option>
                {UFS.map((uf) => (
                  <option key={uf} value={uf}>
                    {uf}
                  </option>
                ))}
              </SelectNativo>
            )}
          </Campo>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={acao.isPending}>
          Cancelar
        </Button>
        <Button type="submit" variant="cta" disabled={acao.isPending}>
          {acao.isPending ? 'Salvando…' : edicao ? 'Salvar alterações' : 'Criar organização'}
        </Button>
      </DialogFooter>
    </form>
  )
}
