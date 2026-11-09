import { describe, expect, it } from 'vitest'
import { dispositivoAdm, lixeiraDetalhe, lixeiraResumo, usuarioAdm } from '@/test/fabricas'
import { USUARIOS } from '@/test/ambiente'
import { navegacaoPara } from '@/components/layout/navegacao'
import { podeAdministrar, podeAdministrarOrganizacoes, podeAdministrarUsuarios } from './auth/permissoes'
import { daMesmaOrganizacao, motivoDispositivoIndisponivel, motivoLixeiraIndisponivel } from './instalacoes/elegibilidade'
import { validarInstalacao } from './instalacoes/validacao'
import { VALORES_PADRAO, corpoDaEdicao, corpoDaLixeira, validarLixeira, valoresDe } from './lixeiras/admin/validacao'
import { cnpjNoFormato, cnpjValido, mascararCnpj } from './organizacoes/cnpj'
import { validarOrganizacao } from './organizacoes/validacao'
import { PAPEIS_ATRIBUIVEIS, ehUltimoAdminAtivo, permissoesSobre } from './usuarios/regras'
import { validarNovaSenha, validarUsuario } from './usuarios/validacao'

describe('navegação por papel (esconder item não é autorização, mas evita oferecer o que dá 403)', () => {
  const rotulos = (papel: 'superadmin' | 'admin' | 'operador') => navegacaoPara(papel).flatMap((s) => s.itens.map((i) => i.rotulo))

  it('organizações só para o superadmin: admin e operador nem veem o item', () => {
    expect(rotulos('superadmin')).toContain('Organizações')
    expect(rotulos('admin')).not.toContain('Organizações')
    expect(rotulos('operador')).not.toContain('Organizações')
  })

  it('usuários: superadmin e admin; operador não', () => {
    expect(rotulos('superadmin')).toContain('Usuários')
    expect(rotulos('admin')).toContain('Usuários')
    expect(rotulos('operador')).not.toContain('Usuários')
  })

  it('dispositivos: todos os papéis (operador só lê)', () => {
    for (const p of ['superadmin', 'admin', 'operador'] as const) expect(rotulos(p)).toContain('Dispositivos')
  })

  it('as telas administrativas deixaram de ser "em breve"', () => {
    const itens = navegacaoPara('superadmin').flatMap((s) => s.itens)
    for (const rotulo of ['Dispositivos', 'Usuários', 'Organizações']) expect(itens.find((i) => i.rotulo === rotulo)?.disponivel).toBe(true)
  })

  it('permissões de ação', () => {
    expect([podeAdministrar('superadmin'), podeAdministrar('admin'), podeAdministrar('operador')]).toEqual([true, true, false])
    expect([podeAdministrarUsuarios('admin'), podeAdministrarUsuarios('operador')]).toEqual([true, false])
    expect([podeAdministrarOrganizacoes('superadmin'), podeAdministrarOrganizacoes('admin'), podeAdministrarOrganizacoes('operador')]).toEqual([true, false, false])
  })
})

describe('usuários: papéis e a regra do último admin', () => {
  it('o formulário NUNCA oferece superadmin: nenhum superadmin é criado nem promovido pela API', () => {
    expect([...PAPEIS_ATRIBUIVEIS]).toEqual(['admin', 'operador'])
    expect(PAPEIS_ATRIBUIVEIS as readonly string[]).not.toContain('superadmin')
  })

  const a1 = usuarioAdm({ id: 11, papel: 'admin' })
  const op = usuarioAdm({ id: 12, papel: 'operador' })
  const outraOrg = usuarioAdm({ id: 13, papel: 'admin', organizacao: { id: 2, nome: 'Outra' } })

  it('é o último admin ativo quando é o único admin ativo da organização', () => {
    expect(ehUltimoAdminAtivo(a1, [a1, op, outraOrg])).toBe(true) // o admin da outra organização não conta
  })

  it('com outro admin ATIVO na mesma organização, não é o último; admin inativo não conta', () => {
    expect(ehUltimoAdminAtivo(a1, [a1, usuarioAdm({ id: 14, papel: 'admin' })])).toBe(false)
    expect(ehUltimoAdminAtivo(a1, [a1, usuarioAdm({ id: 14, papel: 'admin', ativo: false })])).toBe(true)
  })

  it('operador e usuário inativo nunca são "o último admin"', () => {
    expect(ehUltimoAdminAtivo(op, [a1, op])).toBe(false)
    expect(ehUltimoAdminAtivo({ ...a1, ativo: false }, [{ ...a1, ativo: false }])).toBe(false)
  })

  it('desativar o último admin: indisponível, com o motivo (o 409 do servidor é a garantia; o aviso é cortesia)', () => {
    const p = permissoesSobre(a1, USUARIOS.superadmin, [a1, op])
    expect(p.desativar).toMatch(/último administrador ativo de FHO/)
    expect(permissoesSobre(op, USUARIOS.superadmin, [a1, op]).desativar).toBeNull()
  })

  it('ninguém muda o próprio papel nem se desativa; o próprio nome/e-mail pode editar', () => {
    const eu = usuarioAdm({ id: USUARIOS.admin.id, papel: 'admin' })
    const p = permissoesSobre(eu, USUARIOS.admin, [eu, usuarioAdm({ id: 99, papel: 'admin' })])
    expect(p.editarPapel).toMatch(/próprio papel/)
    expect(p.desativar).toMatch(/a si mesmo/)
    expect(p.editar).toBeNull()
    expect(p.redefinirSenha).not.toBeNull()
  })

  it('superadmin: não administra outro superadmin (nem redefine a senha dele); edita o próprio nome', () => {
    const outro = usuarioAdm({ id: 50, papel: 'superadmin', organizacao: null })
    const p = permissoesSobre(outro, USUARIOS.superadmin, [outro])
    expect(p.editar).not.toBeNull()
    expect(p.redefinirSenha).toMatch(/superadmin/)
    expect(p.desativar).not.toBeNull()
    const eu = usuarioAdm({ id: USUARIOS.superadmin.id, papel: 'superadmin', organizacao: null })
    expect(permissoesSobre(eu, USUARIOS.superadmin, [eu]).editar).toBeNull()
  })

  it('validação de cortesia: e-mail, senha mínima de 8 e confirmação', () => {
    const base = { name: 'A', email: 'a@b.co', password: '12345678', confirmacao: '12345678', criando: true, exigeOrganizacao: false, organizacaoId: '' }
    expect(validarUsuario(base)).toEqual({})
    expect(validarUsuario({ ...base, email: 'sem-arroba' }).email).toBeDefined()
    expect(validarUsuario({ ...base, password: '123', confirmacao: '123' }).password).toMatch(/8 caracteres/)
    expect(validarUsuario({ ...base, confirmacao: 'outra' }).password_confirmation).toBeDefined()
    expect(validarUsuario({ ...base, exigeOrganizacao: true }).organizacao_id).toBeDefined()
    expect(validarNovaSenha('1234567', '1234567').password).toBeDefined()
  })
})

describe('organizações: CNPJ', () => {
  it('a máscara é aplicada enquanto digita e ignora o que não é dígito', () => {
    expect(mascararCnpj('11222333000181')).toBe('11.222.333/0001-81')
    expect(mascararCnpj('11.222')).toBe('11.222')
    expect(mascararCnpj('abc11x222333000181999')).toBe('11.222.333/0001-81')
    expect(mascararCnpj('')).toBe('')
  })

  it('formato e dígitos verificadores', () => {
    expect(cnpjNoFormato('11.222.333/0001-81')).toBe(true)
    expect(cnpjNoFormato('11222333000181')).toBe(false)
    expect(cnpjValido('11.222.333/0001-81')).toBe(true)
    expect(cnpjValido('11.222.333/0001-82')).toBe(false)
    expect(cnpjValido('00.000.000/0000-00')).toBe(false)
  })

  it('o formulário exige os campos e o CNPJ válido', () => {
    const ok = { nome: 'X', cnpj: '11.222.333/0001-81', tipo: 'empresa' as const, email: 'a@b.co', telefone: '1', cidade: 'C', estado: 'SP' }
    expect(validarOrganizacao(ok)).toEqual({})
    expect(Object.keys(validarOrganizacao({ nome: '', cnpj: '', tipo: '', email: '', telefone: '', cidade: '', estado: '' })).length).toBe(7)
    expect(validarOrganizacao({ ...ok, cnpj: '11.222.333/0001-82' }).cnpj).toMatch(/inválido/)
  })
})

describe('lixeira: formulário', () => {
  const preenchido = { ...VALORES_PADRAO, codigo: 'REN-021', descricao: 'Pátio', altura_util_mm: '260', volume_util_l: '10' }

  it('padrões do contrato, e válido quando preenchido', () => {
    expect(VALORES_PADRAO).toMatchObject({ zona_morta_mm: '20', limiar_atencao: '70', limiar_critico: '90', histerese_pct: '5', intervalo_envio_s: '900', latitude: '0', longitude: '0' })
    expect(validarLixeira(preenchido)).toEqual({})
  })

  it('espelha as regras entre campos dos CHECKs (cortesia; o servidor decide)', () => {
    expect(validarLixeira({ ...preenchido, zona_morta_mm: '260' }).zona_morta_mm).toMatch(/menor que a altura/)
    expect(validarLixeira({ ...preenchido, limiar_atencao: '90', limiar_critico: '90' }).limiar_critico).toMatch(/maior que o de atenção/)
    expect(validarLixeira({ ...preenchido, limiar_atencao: '3', histerese_pct: '5' }).histerese_pct).toMatch(/abaixo de 0/)
    expect(validarLixeira({ ...preenchido, limiar_atencao: '70', limiar_critico: '74', histerese_pct: '5' }).histerese_pct).toMatch(/acima do limiar de atenção/)
  })

  it('números: faixas e casas decimais', () => {
    expect(validarLixeira({ ...preenchido, latitude: '91' }).latitude).toBeDefined()
    expect(validarLixeira({ ...preenchido, longitude: '-22,1234567' }).longitude).toBeDefined() // 7 casas
    expect(validarLixeira({ ...preenchido, volume_util_l: '0' }).volume_util_l).toBeDefined()
    expect(validarLixeira({ ...preenchido, volume_util_l: '10000' }).volume_util_l).toBeDefined()
    expect(validarLixeira({ ...preenchido, altura_util_mm: '26,5' }).altura_util_mm).toBeDefined()
    expect(validarLixeira({ ...preenchido, histerese_pct: '21' }).histerese_pct).toBeDefined()
  })

  it('envia NÚMERO JSON (a API recusa texto no lugar de número), aceitando vírgula decimal', () => {
    const corpo = corpoDaLixeira({ ...preenchido, volume_util_l: '10,5', latitude: '-22,123456' })
    expect(corpo.altura_util_mm).toBe(260)
    expect(corpo.volume_util_l).toBe(10.5)
    expect(corpo.latitude).toBe(-22.123456)
    expect(typeof corpo.codigo).toBe('string')
  })

  it('o PATCH leva só o que mudou: a geometria travada nunca vai junto', () => {
    const inicial = valoresDe(lixeiraDetalhe())
    expect(corpoDaEdicao(inicial, inicial)).toEqual({})
    expect(corpoDaEdicao(inicial, { ...inicial, limiar_atencao: '60', descricao: 'Nova' })).toEqual({ limiar_atencao: 60, descricao: 'Nova' })
  })
})

describe('instalação: elegibilidade e validação', () => {
  it('lixeira desativada ou já com dispositivo não pode receber instalação, e diz por quê', () => {
    expect(motivoLixeiraIndisponivel(lixeiraResumo({ ativo: false }))).toBe('lixeira desativada')
    expect(motivoLixeiraIndisponivel(lixeiraResumo())).toMatch(/já tem ESP32-001 instalado/)
    expect(motivoLixeiraIndisponivel(lixeiraResumo({ dispositivo: null, origem: 'sem_dispositivo' }))).toBeNull()
  })

  it('dispositivo desativado ou já instalado não pode ser instalado, e diz onde', () => {
    expect(motivoDispositivoIndisponivel(dispositivoAdm({ ativo: false }))).toBe('dispositivo desativado')
    expect(motivoDispositivoIndisponivel(dispositivoAdm({ instalacao_ativa: { id: 1, lixeira: { id: 3, codigo: 'REN-003' } } }))).toBe('já instalado em REN-003')
    expect(motivoDispositivoIndisponivel(dispositivoAdm())).toBeNull()
  })

  it('só entra o que é da MESMA organização', () => {
    const a = dispositivoAdm({ id: 1, organizacao: { id: 1, nome: 'A' } })
    const b = dispositivoAdm({ id: 2, organizacao: { id: 2, nome: 'B' } })
    expect(daMesmaOrganizacao([a, b], 1).map((d) => d.id)).toEqual([1])
    expect(daMesmaOrganizacao([a, b], null)).toHaveLength(2)
  })

  it('calibração de peso: offset inteiro e escala POSITIVA com até 4 casas, juntos', () => {
    const base = { lixeiraId: '1', dispositivoId: '2', comPeso: true, pesoOffset: '8123', pesoEscala: '21,5' }
    expect(validarInstalacao(base)).toEqual({})
    expect(validarInstalacao({ ...base, pesoEscala: '0' }).peso_escala).toBeDefined()
    expect(validarInstalacao({ ...base, pesoEscala: '-1' }).peso_escala).toBeDefined()
    expect(validarInstalacao({ ...base, pesoEscala: '1,23456' }).peso_escala).toBeDefined()
    expect(validarInstalacao({ ...base, pesoOffset: '1,5' }).peso_offset).toBeDefined()
    expect(validarInstalacao({ ...base, comPeso: false, pesoOffset: '', pesoEscala: '' })).toEqual({})
    expect(validarInstalacao({ ...base, lixeiraId: '' }).lixeira_id).toBeDefined()
  })
})
