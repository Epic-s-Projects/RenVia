import type { LixeiraDetalhe } from '@/api/tipos'

/**
 * Formulário de lixeira: valores como TEXTO (é o que o input guarda), convertidos para NÚMERO JSON
 * na hora de enviar (a API recusa texto no lugar de número: `integer:strict`/`numeric:strict`).
 * As regras abaixo espelham as do backend (contrato-administracao §4) só como cortesia: o servidor decide.
 */

export interface ValoresLixeira {
  codigo: string
  descricao: string
  latitude: string
  longitude: string
  altura_util_mm: string
  zona_morta_mm: string
  volume_util_l: string
  limiar_atencao: string
  limiar_critico: string
  histerese_pct: string
  intervalo_envio_s: string
}

/** Padrões do contrato: zona morta 20, limiares 70/90, histerese 5, envio a cada 900 s. Coordenadas 0 = ainda sem localização. */
export const VALORES_PADRAO: ValoresLixeira = {
  codigo: '',
  descricao: '',
  latitude: '0',
  longitude: '0',
  altura_util_mm: '',
  zona_morta_mm: '20',
  volume_util_l: '',
  limiar_atencao: '70',
  limiar_critico: '90',
  histerese_pct: '5',
  intervalo_envio_s: '900',
}

export function valoresDe(l: LixeiraDetalhe): ValoresLixeira {
  return {
    codigo: l.codigo,
    descricao: l.descricao,
    latitude: String(l.latitude),
    longitude: String(l.longitude),
    altura_util_mm: String(l.altura_util_mm),
    zona_morta_mm: String(l.zona_morta_mm),
    volume_util_l: String(l.volume_util_l),
    limiar_atencao: String(l.limiares.atencao.abre),
    limiar_critico: String(l.limiares.critico.abre),
    histerese_pct: String(l.limiares.histerese_pct),
    intervalo_envio_s: String(l.intervalo_envio_s),
  }
}

const num = (t: string): number => Number(t.trim().replace(',', '.'))
const inteiro = (t: string): boolean => /^-?\d+$/.test(t.trim())
const decimal = (t: string, casas: number): boolean => new RegExp('^-?[0-9]+([.,][0-9]{1,' + casas + '})?$').test(t.trim())

export type ErrosLixeira = Partial<Record<keyof ValoresLixeira, string>>

export function validarLixeira(v: ValoresLixeira): ErrosLixeira {
  const e: ErrosLixeira = {}
  if (!v.codigo.trim()) e.codigo = 'Informe o código.'
  if (!v.descricao.trim()) e.descricao = 'Informe a descrição.'
  if (!decimal(v.latitude, 6) || Math.abs(num(v.latitude)) > 90) e.latitude = 'Latitude de −90 a 90, com até 6 casas.'
  if (!decimal(v.longitude, 6) || Math.abs(num(v.longitude)) > 180) e.longitude = 'Longitude de −180 a 180, com até 6 casas.'
  if (!inteiro(v.altura_util_mm) || num(v.altura_util_mm) < 1) e.altura_util_mm = 'Informe um inteiro de 1 em diante, em mm.'
  if (!inteiro(v.zona_morta_mm) || num(v.zona_morta_mm) < 0) e.zona_morta_mm = 'Informe um inteiro de 0 em diante, em mm.'
  else if (!e.altura_util_mm && num(v.zona_morta_mm) >= num(v.altura_util_mm)) e.zona_morta_mm = 'A zona morta precisa ser menor que a altura útil.'
  if (!decimal(v.volume_util_l, 2) || num(v.volume_util_l) <= 0 || num(v.volume_util_l) > 9999.99) e.volume_util_l = 'Informe um volume maior que 0, até 9999,99 L, com até 2 casas.'
  if (!inteiro(v.limiar_atencao) || num(v.limiar_atencao) < 0 || num(v.limiar_atencao) > 100) e.limiar_atencao = 'Inteiro de 0 a 100.'
  if (!inteiro(v.limiar_critico) || num(v.limiar_critico) < 0 || num(v.limiar_critico) > 100) e.limiar_critico = 'Inteiro de 0 a 100.'
  if (!inteiro(v.histerese_pct) || num(v.histerese_pct) < 0 || num(v.histerese_pct) > 20) e.histerese_pct = 'Inteiro de 0 a 20.'
  if (!inteiro(v.intervalo_envio_s) || num(v.intervalo_envio_s) < 1) e.intervalo_envio_s = 'Informe o intervalo em minutos (ex.: 15, ou 0,5 para 30 s), de pelo menos 1 segundo.'

  // Relações entre limiares: as dos CHECKs do banco.
  if (!e.limiar_atencao && !e.limiar_critico && !e.histerese_pct) {
    const a = num(v.limiar_atencao)
    const c = num(v.limiar_critico)
    const h = num(v.histerese_pct)
    if (a >= c) e.limiar_critico = 'O limiar crítico precisa ser maior que o de atenção.'
    else if (a - h < 0) e.histerese_pct = 'Atenção menos a histerese não pode ficar abaixo de 0.'
    else if (c - h <= a) e.histerese_pct = 'O fechamento do crítico precisa ficar acima do limiar de atenção: reduza a histerese.'
  }
  return e
}

/** Corpo completo para CRIAR (todos os campos como número). */
export function corpoDaLixeira(v: ValoresLixeira): Record<string, string | number> {
  return {
    codigo: v.codigo.trim(),
    descricao: v.descricao.trim(),
    latitude: num(v.latitude),
    longitude: num(v.longitude),
    altura_util_mm: num(v.altura_util_mm),
    zona_morta_mm: num(v.zona_morta_mm),
    volume_util_l: num(v.volume_util_l),
    limiar_atencao: num(v.limiar_atencao),
    limiar_critico: num(v.limiar_critico),
    histerese_pct: num(v.histerese_pct),
    intervalo_envio_s: num(v.intervalo_envio_s),
  }
}

/** Corpo do PATCH: só o que mudou. Sem mudança, objeto vazio (a tela nem envia). */
export function corpoDaEdicao(inicial: ValoresLixeira, atual: ValoresLixeira): Record<string, string | number> {
  const novo = corpoDaLixeira(atual)
  const antigo = corpoDaLixeira(inicial)
  return Object.fromEntries(Object.entries(novo).filter(([chave, valor]) => valor !== antigo[chave]))
}
