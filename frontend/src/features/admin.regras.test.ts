import { describe, expect, it } from 'vitest'
import { dispositivoAdm, lixeiraDetalhe, lixeiraResumo, usuarioAdm } from '@/test/fabricas'
import { USUARIOS } from '@/test/ambiente'
import { navegacaoPara } from '@/components/layout/navegacao'
import { inicioDoPapel, podeAdministrar, podeAdministrarOrganizacoes, podeAdministrarUsuarios, podeVerOperacao } from './auth/permissoes'
import { daMesmaOrganizacao, motivoDispositivoIndisponivel, motivoLixeiraIndisponivel } from './instalacoes/elegibilidade'
import { validarInstalacao } from './instalacoes/validacao'
import { VALORES_PADRAO, corpoDaEdicao, corpoDaLixeira, validarLixeira, valoresDe } from './lixeiras/admin/validacao'
import { cnpjNoFormato, mascararCnpj } from './organizacoes/cnpj'
import { validarOrganizacao } from './organizacoes/validacao'
import { PAPEIS_ATRIBUIVEIS, ehUltimoAdminAtivo, permissoesSobre } from './usuarios/regras'
import { validarPrimeiroAcesso, validarSenhaPropria } from './auth/senhaPropria'
import { validarUsuario } from './usuarios/validacao'

describe('navegação por papel (esconder item não é autorização, mas evita oferecer o que dá 403)', () => {
  const rotulos = (papel: 'superadmin' | 'admin' | 'operador') => navegacaoPara(papel).flatMap((s) => s.itens.map((i) => i.rotulo))

  it('organizações só para o superadmin: admin e operador nem veem o item', () => {
    expect(rotulos('superadmin')).toContain('Organizações')
    expect(rotulos('admin')).not.toContain('Organizações')
    expect(rotulos('operador')).not.toContain('Organizações')
  })

  // Etapa 24 (invertido): antes o superadmin via Usuários, Dispositivos, Lixeiras e Alertas.
  it('superadmin: menu INSTITUCIONAL, só Organizações (nada operacional, nada de usuários)', () => {
    expect(rotulos('superadmin')).toEqual(['Organizações'])
    expect(navegacaoPara('superadmin').map((s) => s.titulo)).toEqual(['Administração institucional'])
    // Sem o item Alertas, o contador da sidebar nem é montado: nenhuma consulta a /alertas.
    expect(navegacaoPara('superadmin').flatMap((s) => s.itens).some((i) => i.contador === 'alertas')).toBe(false)
  })

  it('usuários: só o admin; operador e superadmin não', () => {
    expect(rotulos('admin')).toContain('Usuários')
    expect(rotulos('operador')).not.toContain('Usuários')
    expect(rotulos('superadmin')).not.toContain('Usuários')
  })

  it('admin e operador mantêm o menu operacional (dispositivos: operador só lê)', () => {
    for (const p of ['admin', 'operador'] as const) {
      expect(rotulos(p)).toEqual(expect.arrayContaining(['Lixeiras', 'Alertas', 'Dispositivos']))
    }
  })

  it('as telas administrativas deixaram de ser "em breve"', () => {
    const itens = [...navegacaoPara('admin'), ...navegacaoPara('superadmin')].flatMap((s) => s.itens)
    for (const rotulo of ['Dispositivos', 'Usuários', 'Organizações']) expect(itens.find((i) => i.rotulo === rotulo)?.disponivel).toBe(true)
  })

  it('permissões de ação (Etapa 24: o superadmin não administra nada operacional)', () => {
    expect([podeAdministrar('superadmin'), podeAdministrar('admin'), podeAdministrar('operador')]).toEqual([false, true, false])
    expect([podeVerOperacao('superadmin'), podeVerOperacao('admin'), podeVerOperacao('operador')]).toEqual([false, true, true])
    expect([podeAdministrarUsuarios('superadmin'), podeAdministrarUsuarios('admin'), podeAdministrarUsuarios('operador')]).toEqual([false, true, false])
    expect([podeAdministrarOrganizacoes('superadmin'), podeAdministrarOrganizacoes('admin'), podeAdministrarOrganizacoes('operador')]).toEqual([true, false, false])
    expect([inicioDoPapel('superadmin'), inicioDoPapel('admin'), inicioDoPapel('operador')]).toEqual(['/organizacoes', '/lixeiras', '/lixeiras'])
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
    const p = permissoesSobre(a1, USUARIOS.admin, [a1, op])
    expect(p.desativar).toMatch(/último administrador ativo de FHO/)
    expect(permissoesSobre(op, USUARIOS.admin, [a1, op]).desativar).toBeNull()
  })

  it('ninguém muda o próprio papel nem se desativa; o próprio nome/e-mail pode editar', () => {
    const eu = usuarioAdm({ id: USUARIOS.admin.id, papel: 'admin' })
    const p = permissoesSobre(eu, USUARIOS.admin, [eu, usuarioAdm({ id: 99, papel: 'admin' })])
    expect(p.editarPapel).toMatch(/próprio papel/)
    expect(p.desativar).toMatch(/a si mesmo/)
    expect(p.editar).toBeNull()
    expect(p.redefinirSenha).not.toBeNull()
  })

  it('um superadmin na lista (defensivo: o servidor nunca o devolve ao admin) não é administrável', () => {
    const outro = usuarioAdm({ id: 50, papel: 'superadmin', organizacao: null })
    const p = permissoesSobre(outro, USUARIOS.admin, [outro])
    expect(p.editar).toMatch(/Superadmins/)
    expect(p.redefinirSenha).toMatch(/Superadmins/)
    expect(p.desativar).not.toBeNull()
  })

  // Etapa 24: não há senha no cadastro (o servidor gera a temporária) nem organização (é a do admin).
  it('validação de cortesia do cadastro: só nome e e-mail', () => {
    expect(validarUsuario({ name: 'A', email: 'a@b.co' })).toEqual({})
    expect(validarUsuario({ name: '', email: 'a@b.co' }).name).toBeDefined()
    expect(validarUsuario({ name: 'A', email: 'sem-arroba' }).email).toBeDefined()
  })

  it('validação do PRIMEIRO ACESSO: só nova (8+) e confirmação; "diferente da temporária" é do servidor', () => {
    expect(validarPrimeiroAcesso({ nova: 'minha-senha-1', confirmacao: 'minha-senha-1' })).toEqual({})
    expect(validarPrimeiroAcesso({ nova: '1234567', confirmacao: '1234567' }).password).toMatch(/8 caracteres/)
    expect(validarPrimeiroAcesso({ nova: '', confirmacao: '' }).password).toBeDefined()
    expect(validarPrimeiroAcesso({ nova: 'minha-senha-1', confirmacao: 'outra' }).password_confirmation).toBeDefined()
    // Nenhum campo de senha atual/temporária entra na validação.
    expect(Object.keys(validarPrimeiroAcesso({ nova: '', confirmacao: 'x' }))).toEqual(['password', 'password_confirmation'])
  })

  it('validação da senha PRÓPRIA: atual obrigatória, nova com 8+, diferente da atual, confirmação igual', () => {
    expect(validarSenhaPropria({ atual: 'Tmp4-abcd', nova: 'minha-senha-1', confirmacao: 'minha-senha-1' })).toEqual({})
    expect(validarSenhaPropria({ atual: '', nova: 'minha-senha-1', confirmacao: 'minha-senha-1' }).senha_atual).toBeDefined()
    expect(validarSenhaPropria({ atual: 'x', nova: '1234567', confirmacao: '1234567' }).password).toMatch(/8 caracteres/)
    expect(validarSenhaPropria({ atual: 'mesma-senha-1', nova: 'mesma-senha-1', confirmacao: 'mesma-senha-1' }).password).toMatch(/diferente/)
    expect(validarSenhaPropria({ atual: 'x', nova: 'minha-senha-1', confirmacao: 'outra' }).password_confirmation).toBeDefined()
  })
})

describe('organizações: CNPJ', () => {
  it('a máscara é aplicada enquanto digita e ignora o que não é dígito', () => {
    expect(mascararCnpj('11222333000181')).toBe('11.222.333/0001-81')
    expect(mascararCnpj('11.222')).toBe('11.222')
    expect(mascararCnpj('abc11x222333000181999')).toBe('11.222.333/0001-81')
    expect(mascararCnpj('')).toBe('')
  })

  it('valida SÓ o formato: 14 dígitos na máscara (os dígitos verificadores não são conferidos)', () => {
    expect(cnpjNoFormato('11.222.333/0001-81')).toBe(true) // verificadores válidos
    expect(cnpjNoFormato('11.222.333/0001-82')).toBe(true) // verificadores inválidos
    expect(cnpjNoFormato('11.111.111/1111-11')).toBe(true) // fictício de dígitos iguais
    expect(cnpjNoFormato('00.000.000/0000-00')).toBe(true)
    expect(cnpjNoFormato('11222333000181')).toBe(false) // sem máscara
    expect(cnpjNoFormato('11.222.333/0001-8')).toBe(false) // 13 dígitos
    expect(cnpjNoFormato('11.222.333/0001-811')).toBe(false) // 15 dígitos
    expect(cnpjNoFormato('11.222.333/0001-8A')).toBe(false)
    expect(cnpjNoFormato('')).toBe(false)
  })

  it('a máscara nunca produz mais de 14 dígitos e completa o CNPJ fictício', () => {
    expect(mascararCnpj('11111111111111')).toBe('11.111.111/1111-11')
    expect(mascararCnpj('111111111111119999')).toBe('11.111.111/1111-11')
    expect(mascararCnpj('1111111111111')).toBe('11.111.111/1111-1')
  })

  const ok = { nome: 'X', cnpj: '11.222.333/0001-81', tipo: 'empresa' as const, email: 'a@b.co', telefone: '(19) 98250-1287', cidade: 'C', estado: 'SP' }

  it('o formulário exige os campos', () => {
    expect(validarOrganizacao(ok)).toEqual({})
    expect(Object.keys(validarOrganizacao({ nome: '', cnpj: '', tipo: '', email: '', telefone: '', cidade: '', estado: '' })).length).toBe(7)
  })

  it('o formulário aceita CNPJ com verificadores inválidos, de dígitos iguais e o 11.111.111/1111-11', () => {
    for (const cnpj of ['11.222.333/0001-82', '11.111.111/1111-11', '00.000.000/0000-00', '11.222.333/0001-81']) {
      expect(validarOrganizacao({ ...ok, cnpj }).cnpj).toBeUndefined()
    }
  })

  it('o formulário recusa CNPJ vazio ou incompleto, com mensagem própria', () => {
    expect(validarOrganizacao({ ...ok, cnpj: '' }).cnpj).toBe('Informe o CNPJ.')
    expect(validarOrganizacao({ ...ok, cnpj: '11.222.333/0001-8' }).cnpj).toMatch(/incompleto.*14 dígitos/)
    expect(validarOrganizacao({ ...ok, cnpj: '11222333000181' }).cnpj).toMatch(/14 dígitos/)
  })
})

describe('organizações: telefone', () => {
  const ok = { nome: 'X', cnpj: '11.222.333/0001-81', tipo: 'empresa' as const, email: 'a@b.co', telefone: '(19) 98250-1287', cidade: 'C', estado: 'SP' }

  it('exige o celular completo, (XX) XXXXX-XXXX', () => {
    expect(validarOrganizacao(ok).telefone).toBeUndefined()
    expect(validarOrganizacao({ ...ok, telefone: '' }).telefone).toBe('Informe o telefone.')
    expect(validarOrganizacao({ ...ok, telefone: '(19) 98250-128' }).telefone).toMatch(/incompleto.*9 dígitos/)
    expect(validarOrganizacao({ ...ok, telefone: '(19) 3000-0000' }).telefone).toMatch(/incompleto/)
    expect(validarOrganizacao({ ...ok, telefone: '19982501287' }).telefone).toMatch(/incompleto/)
  })

  it('na edição, um telefone antigo que não foi mexido (fixo de 10 dígitos) não bloqueia o salvamento', () => {
    const antigo = { ...ok, telefone: '(19) 3000-0000' }
    expect(validarOrganizacao(antigo, antigo).telefone).toBeUndefined()
    // mexeu no telefone: passa a valer a regra do celular completo
    expect(validarOrganizacao({ ...antigo, telefone: '(19) 3000-000' }, antigo).telefone).toMatch(/incompleto/)
    // telefone vazio nunca passa, nem na edição
    expect(validarOrganizacao({ ...antigo, telefone: '' }, antigo).telefone).toBe('Informe o telefone.')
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
