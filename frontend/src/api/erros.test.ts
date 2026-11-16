import { describe, expect, it } from 'vitest'
import { ErroApi, ErroConexao } from './cliente'
import { MENSAGEM_403, MENSAGEM_404, camposSemLugar, descreverErro, erroDoCampo } from './erros'

const falha = (status: number, codigo: string, detalhes: Record<string, unknown> = {}, mensagem = 'texto do servidor', retry: number | null = null) =>
  new ErroApi(status, { codigo, mensagem, detalhes }, retry)

/**
 * A ordem do backend: papel (403) → validação (422) → organização (404) → Policy (403) → regra (409).
 * A interface a reflete: cada classe de erro mostra só o que aquela etapa pode dizer.
 */
describe('descreverErro: a ordem papel → validação → scope → Policy → regra', () => {
  it('403 vem ANTES da validação: nunca mostra erro de campo, mesmo que o corpo traga detalhes', () => {
    const d = descreverErro(falha(403, 'acesso_negado', { codigo: ['O campo código é obrigatório.'] }))
    expect(d.classe).toBe('permissao')
    expect(d.mensagem).toBe(MENSAGEM_403)
    expect(d.campos).toEqual({})
    expect(erroDoCampo(d, 'codigo')).toBeUndefined()
  })

  it('422 mostra os erros por campo, e a mensagem geral manda conferir os campos', () => {
    const d = descreverErro(falha(422, 'validacao_falhou', { cnpj: ['CNPJ inválido.'], email: ['E-mail inválido.', 'outra'] }))
    expect(d.classe).toBe('validacao')
    expect(d.mensagem).toMatch(/Confira os campos/)
    expect(erroDoCampo(d, 'cnpj')).toBe('CNPJ inválido.')
    expect(erroDoCampo(d, 'email')).toBe('E-mail inválido.')
  })

  it('404 tem UMA mensagem: igual para "não existe" e "é de outra organização" (o backend também não distingue)', () => {
    const inexistente = descreverErro(falha(404, 'recurso_nao_encontrado', {}, 'Recurso não encontrado.'))
    const outraOrganizacao = descreverErro(falha(404, 'recurso_nao_encontrado', {}, 'Recurso não encontrado.'))
    expect(inexistente.mensagem).toBe(MENSAGEM_404)
    expect(outraOrganizacao.mensagem).toBe(inexistente.mensagem)
    expect(inexistente.classe).toBe('nao_encontrado')
    // Mesmo se o texto do servidor mudasse, a decisão é pelo status, nunca pelo texto.
    expect(descreverErro(falha(404, 'rota_nao_encontrada', {}, 'outro texto')).mensagem).toBe(MENSAGEM_404)
  })

  it('id do CORPO de outra organização volta como 422 IGUAL ao de id inexistente: a tela não distingue', () => {
    const outra = descreverErro(falha(422, 'validacao_falhou', { dispositivo_id: ['O dispositivo informado não existe.'] }))
    const inexistente = descreverErro(falha(422, 'validacao_falhou', { dispositivo_id: ['O dispositivo informado não existe.'] }))
    expect(outra).toEqual(inexistente)
    expect(erroDoCampo(outra, 'dispositivo_id')).toBe('O dispositivo informado não existe.')
  })

  it('403 da Policy (depois do scope) é a mesma permissão negada', () => {
    expect(descreverErro(falha(403, 'acesso_negado')).classe).toBe('permissao')
  })

  it.each([
    ['geometria_com_leituras', /geometria está bloqueada.*já tem leituras.*removidas por quem administra o banco.*procedimento excepcional/i],
    ['lixeira_com_instalacao_ativa', /já tem um dispositivo instalado/i],
    ['dispositivo_com_instalacao_ativa', /já está instalado em outra lixeira/i],
    ['instalacao_ativa_existente', /instalação ativa/i],
    ['instalacao_encerrada', /já foi encerrada/i],
    ['periodo_invalido', /mesmo instante/i],
    ['ultimo_admin', /sem nenhum administrador ativo/i],
    ['alerta_resolvido', /já foi resolvido/i],
  ])('409 %s vira informação clara, decidida pelo CÓDIGO (não pelo texto do servidor)', (codigo, esperado) => {
    const d = descreverErro(falha(409, codigo, {}, 'MENSAGEM CRUA EM INGLÊS'))
    expect(d.classe).toBe('conflito')
    expect(d.mensagem).toMatch(esperado)
    expect(d.mensagem).not.toMatch(/CRUA/)
  })

  it('409 de código desconhecido cai na mensagem do servidor (nada é engolido)', () => {
    expect(descreverErro(falha(409, 'codigo_novo', {}, 'Conflito novo.')).mensagem).toBe('Conflito novo.')
  })

  it('401, 429, 5xx e rede', () => {
    expect(descreverErro(falha(401, 'nao_autenticado')).classe).toBe('sessao')
    expect(descreverErro(falha(429, 'limite_excedido', {}, 'm', 30)).mensagem).toMatch(/30 s/)
    expect(descreverErro(falha(500, 'erro_interno')).classe).toBe('outro')
    expect(descreverErro(new ErroConexao(null)).classe).toBe('conexao')
    expect(descreverErro(new Error('x')).classe).toBe('outro')
  })

  it('camposSemLugar devolve os erros de campos que o formulário não tem (nada some em silêncio)', () => {
    const d = descreverErro(falha(422, 'validacao_falhou', { codigo: ['a'], campo_inesperado: ['b'] }))
    expect(camposSemLugar(d, ['codigo'])).toEqual(['b'])
    expect(camposSemLugar(null, ['codigo'])).toEqual([])
  })
})
