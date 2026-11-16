import { afterEach, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { erroApi, leitura, lixeiraDetalhe, resposta } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { FormularioLixeira } from './FormularioLixeira'

const comLeituras = (extra = {}) => lixeiraDetalhe({ ultima_leitura: leitura({ ocupacao: 50 }), ...extra })
const semLeituras = (extra = {}) => lixeiraDetalhe({ ultima_leitura: null, ...extra })

const dialogo = () => within(screen.getByRole('dialog'))
const campo = (rotulo: RegExp) => dialogo().getByLabelText(rotulo) as HTMLInputElement
const seletor = () => dialogo().getByLabelText(/Modelo do recipiente/) as HTMLSelectElement
const botaoAvancado = () => dialogo().getByRole('button', { name: /Configurações avançadas/ })
const painelAvancado = () => document.getElementById(botaoAvancado().getAttribute('aria-controls') ?? '') as HTMLElement
const escolher = (modelo: string) => fireEvent.change(seletor(), { target: { value: modelo } })
const digitar = (rotulo: RegExp, valor: string) => fireEvent.change(campo(rotulo), { target: { value: valor } })
const criarLixeira = () => fireEvent.click(dialogo().getByRole('button', { name: /Criar lixeira/ }))
const salvar = () => fireEvent.click(dialogo().getByRole('button', { name: /Salvar alterações/ }))
type Vistas = ReturnType<typeof simularRede>
const posts = (vistas: Vistas) => vistas.filter((v) => v.metodo === 'POST')
const patches = (vistas: Vistas) => vistas.filter((v) => v.metodo === 'PATCH')

const aceitarPost = (r: { metodo: string }) => (r.metodo === 'POST' ? resposta(201, { lixeira: semLeituras() }) : undefined)

function abrirCriacao(extras: Parameters<typeof simularRede>[0] = [], codigosExistentes?: readonly string[]) {
  document.cookie = 'XSRF-TOKEN=t; path=/'
  const vistas = simularRede(extras)
  renderizar(<FormularioLixeira aberto aoFechar={() => {}} codigosExistentes={codigosExistentes} />, '/', { usuario: USUARIOS.admin })
  return vistas
}

function abrirEdicao(lixeira = comLeituras(), extras: Parameters<typeof simularRede>[0] = []) {
  document.cookie = 'XSRF-TOKEN=t; path=/'
  const vistas = simularRede(extras)
  renderizar(<FormularioLixeira aberto aoFechar={() => {}} lixeira={lixeira} />, '/', { usuario: USUARIOS.admin })
  return vistas
}

function preencherEssencial(modelo: string, codigo = 'REN-021', descricao = 'Pátio') {
  digitar(/^Código/, codigo)
  digitar(/^Descrição/, descricao)
  escolher(modelo)
}

afterEach(() => document.documentElement.classList.remove('dark'))

// ---------------------------------------------------------------------------------------------------
describe('criar: só o essencial na frente', () => {
  it('abre com Código, Descrição e Modelo; o resto fica fora da área principal', () => {
    abrirCriacao()
    expect(campo(/^Código/)).toBeTruthy()
    expect(campo(/^Descrição/)).toBeTruthy()
    expect(seletor().value).toBe('') // nada escolhido em silêncio
    expect(campo(/^Descrição/).placeholder).toBe('Lixeira do corredor — Bloco A')
    // Sem latitude/longitude, sem geometria e sem limiares na área principal.
    expect(dialogo().queryByLabelText(/Latitude/)).toBeNull()
    expect(dialogo().queryByLabelText(/Longitude/)).toBeNull()
    expect(dialogo().queryByLabelText(/Altura útil/)).toBeNull()
    expect(dialogo().queryByLabelText(/Volume útil/)).toBeNull()
    expect(botaoAvancado().getAttribute('aria-expanded')).toBe('false')
    expect(painelAvancado().hidden).toBe(true)
  })

  it('a ressalva está NA TELA: os modelos são referência do projeto, não medida padrão de mercado', () => {
    abrirCriacao()
    expect(dialogo().getByText(/configurações de referência adotadas neste projeto/)).toBeTruthy()
    expect(dialogo().getByText(/não medidas padrão de mercado/)).toBeTruthy()
    const rotulos = [...seletor().options].map((o) => o.textContent)
    expect(rotulos).toEqual([
      'Selecione o modelo…',
      'Pequeno — 10 L (referência: 260 mm)',
      'Médio — 30 L (referência: 380 mm)',
      'Grande — 50 L (referência: 520 mm)',
      'Personalizado — informar as medidas',
    ])
  })

  // Etapa 29: o texto da localização na criação mudou (agora há duas opções); o comportamento completo
  // está em FormularioLixeira.localizacao.test.tsx.
  it('sem localização por padrão: avisa e explica que será definida no mapa (sem coordenadas inventadas)', () => {
    abrirCriacao()
    expect(dialogo().getByText('Localização não definida.')).toBeTruthy()
    expect(dialogo().getByText(/definir o ponto\s+no mapa/)).toBeTruthy()
  })

  it('código, descrição e modelo continuam obrigatórios: nada sai sem eles', () => {
    const vistas = abrirCriacao()
    criarLixeira()
    expect(dialogo().getByText('Informe o código.')).toBeTruthy()
    expect(dialogo().getByText('Informe a descrição.')).toBeTruthy()
    expect(dialogo().getByText('Escolha o modelo do recipiente.')).toBeTruthy()
    // O erro de modelo não vira erros confusos de campos técnicos que ainda nem aparecem.
    expect(dialogo().queryByText(/Informe um inteiro de 1 em diante, em mm/)).toBeNull()
    expect(posts(vistas)).toHaveLength(0)
  })
})

describe('criar: modelos do recipiente', () => {
  it.each([
    ['pequeno', 'Pequeno', 260, 20, 10],
    ['medio', 'Médio', 380, 20, 30],
    ['grande', 'Grande', 520, 20, 50],
  ])('%s preenche %i mm / %i mm / %i L e envia exatamente isso à API', async (id, nome, altura, zona, litros) => {
    const vistas = abrirCriacao([aceitarPost])
    preencherEssencial(id)
    // Resumo do modelo visível, com unidades.
    const resumo = dialogo().getByLabelText(`Medidas do modelo ${nome}`)
    expect(resumo.textContent).toContain(`${altura} mm`)
    expect(resumo.textContent).toContain(`${zona} mm`)
    expect(resumo.textContent).toContain(`${litros} L`)
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    const corpo = posts(vistas)[0]?.corpo as Record<string, unknown>
    expect(corpo).toMatchObject({ altura_util_mm: altura, zona_morta_mm: zona, volume_util_l: litros })
  })

  it('o corpo mantém o contrato atual: mesmos campos e tipos, números JSON, sem organizacao_id nem "modelo"', async () => {
    const vistas = abrirCriacao([aceitarPost])
    preencherEssencial('medio', 'REN-030', 'Sala 3')
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    const corpo = posts(vistas)[0]?.corpo as Record<string, unknown>
    expect(Object.keys(corpo).sort()).toEqual(
      ['altura_util_mm', 'codigo', 'descricao', 'histerese_pct', 'intervalo_envio_s', 'latitude', 'limiar_atencao', 'limiar_critico', 'longitude', 'volume_util_l', 'zona_morta_mm'],
    )
    expect(corpo).toEqual({
      codigo: 'REN-030', descricao: 'Sala 3', latitude: 0, longitude: 0, altura_util_mm: 380, zona_morta_mm: 20, volume_util_l: 30,
      limiar_atencao: 70, limiar_critico: 90, histerese_pct: 5, intervalo_envio_s: 900,
    })
    expect(Object.values(corpo).filter((x) => typeof x !== 'string' && typeof x !== 'number')).toEqual([])
  })

  it('sem localização, a criação envia exatamente (0, 0): a convenção atual, sem inventar coordenadas', async () => {
    const vistas = abrirCriacao([aceitarPost])
    preencherEssencial('pequeno')
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    const corpo = posts(vistas)[0]?.corpo as { latitude: number; longitude: number }
    expect(corpo.latitude).toBe(0)
    expect(corpo.longitude).toBe(0)
  })

  it('trocar de modelo atualiza os três valores juntos (nunca meio a meio)', async () => {
    const vistas = abrirCriacao([aceitarPost])
    preencherEssencial('pequeno')
    escolher('grande')
    expect(dialogo().getByLabelText('Medidas do modelo Grande').textContent).toMatch(/520 mm.*20 mm.*50 L/)
    escolher('medio')
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.corpo).toMatchObject({ altura_util_mm: 380, zona_morta_mm: 20, volume_util_l: 30 })
  })

  it('o aviso de calibração aparece ao escolher um modelo', () => {
    abrirCriacao()
    expect(dialogo().queryByText(/As dimensões precisam corresponder ao recipiente/)).toBeNull()
    escolher('pequeno')
    expect(dialogo().getByText(/As dimensões precisam corresponder ao recipiente e à posição do sensor\. Confirme as medidas antes de receber as primeiras leituras\./)).toBeTruthy()
    expect(dialogo().queryByText(/a geometria fica bloqueada para preservar o histórico/)).toBeNull()
  })
})

describe('criar: Personalizado', () => {
  it('revela os três campos técnicos, com unidades, e UM aviso só (conferir as medidas + bloqueio futuro)', () => {
    abrirCriacao()
    escolher('personalizado')
    for (const rotulo of [/Altura útil/, /Zona morta/, /Volume útil/]) expect(campo(rotulo)).toBeTruthy()
    const campos = dialogo().getByLabelText(/Altura útil/).closest('.grid') as HTMLElement
    expect(campos.textContent).toContain('mm')
    expect(campos.textContent).toContain('L')
    expect((campo(/Zona morta/)).value).toBe('20')
    // Etapa 29: dois avisos empilhados viraram um (a informação do bloqueio continua, contra o 409).
    expect(dialogo().getByText('Confira as medidas do recipiente e a posição do sensor antes de receber leituras. Depois disso, a geometria ficará bloqueada para preservar o histórico.')).toBeTruthy()
    expect(dialogo().queryByText(/As dimensões precisam corresponder ao recipiente/)).toBeNull()
    expect(dialogo().queryByText(/Depois que a lixeira receber leituras, a geometria fica bloqueada/)).toBeNull()
  })

  it('aceita valores próprios e os envia como número', async () => {
    const vistas = abrirCriacao([aceitarPost])
    preencherEssencial('personalizado', 'REN-031', 'Cozinha')
    digitar(/Altura útil/, '310')
    digitar(/Zona morta/, '25')
    digitar(/Volume útil/, '18,5')
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.corpo).toMatchObject({ altura_util_mm: 310, zona_morta_mm: 25, volume_util_l: 18.5 })
  })

  it.each([
    ['altura vazia', { altura: '', zona: '20', volume: '10' }, /Informe um inteiro de 1 em diante, em mm/],
    ['altura zero', { altura: '0', zona: '20', volume: '10' }, /Informe um inteiro de 1 em diante, em mm/],
    ['altura decimal', { altura: '26,5', zona: '20', volume: '10' }, /Informe um inteiro de 1 em diante, em mm/],
    ['zona morta >= altura', { altura: '260', zona: '260', volume: '10' }, /menor que a altura útil/],
    ['zona morta negativa', { altura: '260', zona: '-1', volume: '10' }, /inteiro de 0 em diante/],
    ['volume zero', { altura: '260', zona: '20', volume: '0' }, /volume maior que 0/],
    ['volume acima do limite', { altura: '260', zona: '20', volume: '10000' }, /até 9999,99/],
    ['volume com 3 casas', { altura: '260', zona: '20', volume: '1,234' }, /até 2 casas/],
  ])('valor personalizado inválido (%s) é rejeitado antes de sair', (_, v, mensagem) => {
    const vistas = abrirCriacao()
    preencherEssencial('personalizado')
    digitar(/Altura útil/, v.altura)
    digitar(/Zona morta/, v.zona)
    digitar(/Volume útil/, v.volume)
    criarLixeira()
    expect(dialogo().getByText(mensagem)).toBeTruthy()
    expect(posts(vistas)).toHaveLength(0)
  })

  it('trocar para um modelo NÃO apaga as medidas personalizadas sem aviso: guarda, avisa e devolve', () => {
    abrirCriacao()
    escolher('personalizado')
    digitar(/Altura útil/, '310')
    digitar(/Volume útil/, '18')
    escolher('pequeno')
    expect(dialogo().getByRole('status').textContent).toMatch(/medidas personalizadas foram guardadas e substituídas pelas do modelo Pequeno/)
    expect(dialogo().queryByLabelText(/Altura útil/)).toBeNull()
    escolher('personalizado')
    expect(campo(/Altura útil/).value).toBe('310')
    expect(campo(/Volume útil/).value).toBe('18')
    expect(dialogo().queryByRole('status')).toBeNull()
  })

  it('de um modelo para Personalizado, parte das medidas do modelo (editáveis)', () => {
    abrirCriacao()
    escolher('grande')
    escolher('personalizado')
    expect(campo(/Altura útil/).value).toBe('520')
    expect(campo(/Zona morta/).value).toBe('20')
    expect(campo(/Volume útil/).value).toBe('50')
  })
})

describe('criar: configurações avançadas', () => {
  it('começam recolhidas, com os padrões 70 / 90 / 5 e 15 minutos, e abrem e fecham', () => {
    abrirCriacao()
    const botao = botaoAvancado()
    expect(botao.getAttribute('aria-expanded')).toBe('false')
    expect(painelAvancado().hidden).toBe(true)
    // O resumo recolhido já diz o que há lá dentro.
    expect(botao.textContent).toMatch(/atenção em 70 %, crítico em 90 %, histerese 5 pts · envio a cada 15 minutos/)

    expect(campo(/Atenção abre em/).value).toBe('70')
    expect(campo(/Crítico abre em/).value).toBe('90')
    expect(campo(/Histerese/).value).toBe('5')
    expect(campo(/Intervalo de envio/).value).toBe('15')

    fireEvent.click(botao)
    expect(botao.getAttribute('aria-expanded')).toBe('true')
    expect(painelAvancado().hidden).toBe(false)
    expect(painelAvancado().contains(campo(/Atenção abre em/))).toBe(true)
    fireEvent.click(botao)
    expect(botao.getAttribute('aria-expanded')).toBe('false')
    expect(painelAvancado().hidden).toBe(true)
  })

  it('o botão é um <button> nativo (Enter e Espaço funcionam) ligado ao painel por aria-controls', () => {
    abrirCriacao()
    const botao = botaoAvancado()
    expect(botao.tagName).toBe('BUTTON')
    expect(botao.getAttribute('type')).toBe('button') // não envia o formulário
    expect(painelAvancado()).toBeTruthy()
  })

  it('mostra unidades legíveis: % , pts e min', () => {
    abrirCriacao()
    const painel = painelAvancado()
    expect(painel.textContent).toContain('%')
    expect(painel.textContent).toContain('pts')
    expect(painel.textContent).toContain('min')
    expect(painel.textContent).toContain('= 900 segundos')
  })

  it('15 minutos vão como 900 segundos; outros valores convertem certo', async () => {
    const vistas = abrirCriacao([aceitarPost])
    preencherEssencial('pequeno')
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.corpo).toMatchObject({ intervalo_envio_s: 900 })
  })

  it.each([
    ['30', 1800],
    ['1', 60],
    ['0,5', 30],
    ['1,5', 90],
    ['60', 3600],
  ])('%s minutos enviam %i segundos', async (minutos, segundos) => {
    const vistas = abrirCriacao([aceitarPost])
    preencherEssencial('pequeno')
    digitar(/Intervalo de envio/, minutos)
    expect(painelAvancado().textContent).toContain(`= ${segundos} segundos`)
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    const corpo = posts(vistas)[0]?.corpo as { intervalo_envio_s: unknown }
    expect(corpo.intervalo_envio_s).toBe(segundos)
  })

  it.each([['0'], ['0,01'], ['abc'], [''], ['-5']])('intervalo inválido (%s) é barrado e abre as configurações avançadas com o erro', (valor) => {
    const vistas = abrirCriacao()
    preencherEssencial('pequeno')
    digitar(/Intervalo de envio/, valor)
    criarLixeira()
    expect(botaoAvancado().getAttribute('aria-expanded')).toBe('true')
    expect(dialogo().getByText(/Informe o intervalo em minutos/)).toBeTruthy()
    expect(posts(vistas)).toHaveLength(0)
  })

  it('as regras entre limiares continuam valendo (e o erro aparece com a seção aberta)', () => {
    const vistas = abrirCriacao()
    preencherEssencial('pequeno')
    digitar(/Atenção abre em/, '90')
    digitar(/Crítico abre em/, '90')
    criarLixeira()
    expect(dialogo().getByText(/limiar crítico precisa ser maior que o de atenção/)).toBeTruthy()
    expect(botaoAvancado().getAttribute('aria-expanded')).toBe('true')
    digitar(/Atenção abre em/, '70')
    digitar(/Crítico abre em/, '74')
    criarLixeira()
    expect(dialogo().getByText(/acima do limiar de atenção/)).toBeTruthy()
    expect(posts(vistas)).toHaveLength(0)
  })

  it('limiares e histerese alterados vão no corpo', async () => {
    const vistas = abrirCriacao([aceitarPost])
    preencherEssencial('pequeno')
    digitar(/Atenção abre em/, '60')
    digitar(/Crítico abre em/, '85')
    digitar(/Histerese/, '10')
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.corpo).toMatchObject({ limiar_atencao: 60, limiar_critico: 85, histerese_pct: 10 })
  })

  it('mostra a geometria do modelo como consulta (sem campos) enquanto não é Personalizado', () => {
    abrirCriacao()
    escolher('medio')
    expect(painelAvancado().textContent).toMatch(/definida pelo modelo Médio.*380 mm.*20 mm.*30 L/)
    expect(painelAvancado().querySelector('input[id*="altura"]')).toBeNull()
  })
})

describe('criar: código sugerido (não é reserva)', () => {
  it('sugere o próximo a partir da lista carregada e o campo continua editável', () => {
    abrirCriacao([], ['REN-001', 'REN-020', 'REN-007'])
    expect(campo(/^Código/).value).toBe('REN-021')
    expect(campo(/^Código/).disabled).toBe(false)
    expect(dialogo().getByText(/não é reserva/)).toBeTruthy()
    digitar(/^Código/, 'ABC-9')
    expect(campo(/^Código/).value).toBe('ABC-9')
  })

  it('sem lista ou sem padrão reconhecível, o campo fica vazio (sem chute)', () => {
    abrirCriacao([], undefined)
    expect(campo(/^Código/).value).toBe('')
  })

  it('sem padrão numérico nos códigos existentes: sem sugestão', () => {
    abrirCriacao([], ['PATIO', 'BLOCO-A'])
    expect(campo(/^Código/).value).toBe('')
  })

  it('o código repetido (422, duas pessoas ao mesmo tempo) aparece no campo com mensagem clara', async () => {
    abrirCriacao([(r) => (r.metodo === 'POST' ? erroApi(422, 'validacao_falhou', 'x', { codigo: ['Já existe uma lixeira com este codigo nesta organização.'] }) : undefined)], ['REN-001'])
    expect(campo(/^Código/).value).toBe('REN-002')
    digitar(/^Descrição/, 'Pátio')
    escolher('pequeno')
    criarLixeira()
    expect(await dialogo().findByText('Já existe uma lixeira com este codigo nesta organização.')).toBeTruthy()
    // Sem falha de conexão antes: nenhuma insinuação de "pode já ter sido criada".
    expect(dialogo().queryByText(/pode ter sido concluída. Confira a lista/)).toBeNull()
  })
})

describe('criar: falha de rede (a operação pode ter sido concluída)', () => {
  it('avisa e orienta a conferir a lista antes de tentar de novo (pelo tratamento central dos erros)', async () => {
    abrirCriacao([(r) => (r.metodo === 'POST' ? (Promise.reject(new TypeError('rede')) as never) : undefined)])
    preencherEssencial('pequeno')
    criarLixeira()
    const aviso = await dialogo().findByRole('alert')
    expect(aviso.textContent).toMatch(/Não foi possível falar com o servidor/)
    expect(aviso.textContent).toMatch(/pode ter sido concluída mesmo sem resposta/)
    expect(aviso.textContent).toMatch(/confira a lista antes de tentar de novo/)
    // O formulário continua aberto, com o que foi digitado.
    expect(campo(/^Código/).value).toBe('REN-021')
    expect(campo(/^Descrição/).value).toBe('Pátio')
  })

  it('se a nova tentativa der 422 de código repetido, explica que provavelmente a primeira JÁ criou a lixeira', async () => {
    let tentativas = 0
    abrirCriacao([
      (r) => {
        if (r.metodo !== 'POST') return undefined
        tentativas += 1
        return tentativas === 1
          ? (Promise.reject(new TypeError('rede')) as never)
          : erroApi(422, 'validacao_falhou', 'x', { codigo: ['Já existe uma lixeira com este codigo nesta organização.'] })
      },
    ])
    preencherEssencial('pequeno')
    criarLixeira()
    await dialogo().findByText(/Não foi possível falar com o servidor/)
    criarLixeira()
    expect(await dialogo().findByText('Já existe uma lixeira com este codigo nesta organização.')).toBeTruthy()
    expect(dialogo().getByText(/tentativa anterior terminou em falha de conexão e pode ter sido concluída/)).toBeTruthy()
    expect(dialogo().getByText(/Confira a lista de lixeiras antes de mudar o código/)).toBeTruthy()
  })
})

describe('criar: continua sendo da organização do admin', () => {
  // Etapa 24 (invertido): só o admin cadastra, e a organização é sempre a dele.
  it('não há seletor de organização e /organizacoes nunca é consultado', async () => {
    const vistas = abrirCriacao([aceitarPost])
    expect(dialogo().queryByLabelText(/Organização/)).toBeNull()
    preencherEssencial('personalizado', 'REN-030', 'X')
    digitar(/Altura útil/, '300')
    digitar(/Volume útil/, '5')
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(vistas.some((v) => v.url.includes('/organizacoes'))).toBe(false)
    expect(posts(vistas)[0]?.corpo).not.toHaveProperty('organizacao_id')
  })
})

// ---------------------------------------------------------------------------------------------------
describe('editar: preserva o que já está cadastrado', () => {
  it('reconhece o modelo SÓ quando os três valores batem exatamente; senão, Personalizado', () => {
    const casos: [Record<string, number>, string][] = [
      [{ altura_util_mm: 260, zona_morta_mm: 20, volume_util_l: 10 }, 'pequeno'],
      [{ altura_util_mm: 380, zona_morta_mm: 20, volume_util_l: 30 }, 'medio'],
      [{ altura_util_mm: 520, zona_morta_mm: 20, volume_util_l: 50 }, 'grande'],
      [{ altura_util_mm: 260, zona_morta_mm: 20, volume_util_l: 11 }, 'personalizado'],
      [{ altura_util_mm: 261, zona_morta_mm: 20, volume_util_l: 10 }, 'personalizado'],
      [{ altura_util_mm: 260, zona_morta_mm: 25, volume_util_l: 10 }, 'personalizado'],
    ]
    for (const [geometria, esperado] of casos) {
      const { unmount } = renderizar(<FormularioLixeira aberto aoFechar={() => {}} lixeira={semLeituras(geometria)} />, '/', { usuario: USUARIOS.admin })
      expect(seletor().value).toBe(esperado)
      unmount()
    }
  })

  it('geometria personalizada: mostra os valores e não reaplica o modelo Pequeno; o PATCH só leva o que mudou', async () => {
    const lixeira = semLeituras({ altura_util_mm: 300, zona_morta_mm: 25, volume_util_l: 12.5 })
    const vistas = abrirEdicao(lixeira, [(r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira }) : undefined)])
    expect(seletor().value).toBe('personalizado')
    expect(campo(/Altura útil/).value).toBe('300')
    expect(campo(/Zona morta/).value).toBe('25')
    expect(campo(/Volume útil/).value).toBe('12.5')
    digitar(/^Descrição/, 'Outra descrição')
    salvar()
    await waitFor(() => expect(patches(vistas)).toHaveLength(1))
    expect(patches(vistas)[0]?.corpo).toEqual({ descricao: 'Outra descrição' })
  })

  it('limiares e intervalo existentes: os valores atuais aparecem (não os padrões) e nada é reenviado sem mudança', async () => {
    const lixeira = semLeituras({ limiares: { atencao: { abre: 60, fecha: 50 }, critico: { abre: 80, fecha: 70 }, histerese_pct: 10 }, intervalo_envio_s: 1800 })
    const vistas = abrirEdicao(lixeira, [(r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira }) : undefined)])
    expect(campo(/Atenção abre em/).value).toBe('60')
    expect(campo(/Crítico abre em/).value).toBe('80')
    expect(campo(/Histerese/).value).toBe('10')
    expect(campo(/Intervalo de envio/).value).toBe('30')
    expect(seletor().value).toBe('pequeno')
    digitar(/^Descrição/, 'Nova')
    salvar()
    await waitFor(() => expect(patches(vistas)).toHaveLength(1))
    expect(patches(vistas)[0]?.corpo).toEqual({ descricao: 'Nova' })
  })

  it('intervalo que não é múltiplo de um minuto é mostrado sem arredondar o que está gravado', async () => {
    const lixeira = semLeituras({ intervalo_envio_s: 90 })
    const vistas = abrirEdicao(lixeira, [(r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira }) : undefined)])
    expect(campo(/Intervalo de envio/).value).toBe('1,5')
    expect(painelAvancado().textContent).toContain('= 90 segundos')
    digitar(/^Descrição/, 'Nova')
    salvar()
    await waitFor(() => expect(patches(vistas)).toHaveLength(1))
    expect(patches(vistas)[0]?.corpo).not.toHaveProperty('intervalo_envio_s')
  })

  it('mudar o intervalo na edição envia só ele, em segundos', async () => {
    const lixeira = semLeituras()
    const vistas = abrirEdicao(lixeira, [(r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira }) : undefined)])
    digitar(/Intervalo de envio/, '5')
    salvar()
    await waitFor(() => expect(patches(vistas)).toHaveLength(1))
    expect(patches(vistas)[0]?.corpo).toEqual({ intervalo_envio_s: 300 })
  })

  it('localização existente é preservada: aparece como definida e NUNCA é reenviada (nem trocada por 0,0)', async () => {
    const lixeira = semLeituras({ latitude: -22.376053, longitude: -47.370109 })
    const vistas = abrirEdicao(lixeira, [(r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira }) : undefined)])
    expect(dialogo().getByText('Localização definida:')).toBeTruthy()
    expect(dialogo().getByText(/-22,376053, -47,370109/)).toBeTruthy()
    expect(dialogo().queryByText('Localização não definida.')).toBeNull()
    digitar(/^Descrição/, 'Nova');
    salvar()
    await waitFor(() => expect(patches(vistas)).toHaveLength(1))
    const corpo = patches(vistas)[0]?.corpo as Record<string, unknown>
    expect(corpo).not.toHaveProperty('latitude')
    expect(corpo).not.toHaveProperty('longitude')
  })

  it('lixeira sem localização (0, 0) mostra "não definida" e o PATCH também não mexe nela', async () => {
    const lixeira = semLeituras()
    const vistas = abrirEdicao(lixeira, [(r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira }) : undefined)])
    expect(dialogo().getByText('Localização não definida.')).toBeTruthy()
    digitar(/^Descrição/, 'Nova')
    salvar()
    await waitFor(() => expect(patches(vistas)).toHaveLength(1))
    expect(patches(vistas)[0]?.corpo).not.toHaveProperty('latitude')
  })

  it('sem leituras: trocar de modelo é permitido e o PATCH leva só os campos da geometria que mudaram', async () => {
    const lixeira = semLeituras()
    const vistas = abrirEdicao(lixeira, [(r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira }) : undefined)])
    expect(seletor().disabled).toBe(false)
    escolher('grande')
    salvar()
    await waitFor(() => expect(patches(vistas)).toHaveLength(1))
    expect(patches(vistas)[0]?.corpo).toEqual({ altura_util_mm: 520, volume_util_l: 50 }) // a zona morta (20) não mudou
  })

  it('sem leituras e SEM mudança nenhuma: nada é enviado', () => {
    const vistas = abrirEdicao(semLeituras())
    salvar()
    expect(patches(vistas)).toHaveLength(0)
  })

  it('o título e a descrição da edição não falam de "criar"', () => {
    abrirEdicao(semLeituras())
    expect(screen.getByRole('dialog').textContent).toMatch(/Editar REN-001/)
    expect(dialogo().queryByText('Selecione o modelo…')).toBeNull()
  })
})

// ---------------------------------------------------------------------------------------------------
describe('geometria travada: desabilitada COM explicação e com o caminho, não habilitada esperando o 409', () => {
  it('lixeira com leituras: o modelo e a geometria (altura e zona morta) ficam desabilitados', () => {
    abrirEdicao(comLeituras())
    expect(seletor().disabled).toBe(true)
    expect(campo(/Altura útil/).disabled).toBe(true)
    expect(campo(/Zona morta/).disabled).toBe(true)
  })

  it('o texto diz POR QUÊ e o CAMINHO (procedimento excepcional de quem administra o banco)', () => {
    abrirEdicao(comLeituras())
    const texto = screen.getByRole('dialog').textContent ?? ''
    expect(texto).toMatch(/A geometria está bloqueada/)
    expect(texto).toMatch(/porque esta lixeira já tem leituras/)
    expect(texto).toMatch(/Para recalibrar, as leituras anteriores precisam ser removidas por quem administra o banco/)
    expect(texto).toMatch(/procedimento excepcional/)
    expect(texto).toMatch(/não tem tela nem rota para isso/)
    // Sem o convite de calibração de quem ainda pode mudar.
    expect(texto).not.toMatch(/Confirme as medidas antes de receber as primeiras leituras/)
  })

  it('os outros campos continuam editáveis (limiares, histerese, intervalo, volume, descrição)', () => {
    abrirEdicao(comLeituras())
    for (const rotulo of [/Atenção abre em/, /Crítico abre em/, /Histerese/, /Intervalo de envio/, /Volume útil/, /^Descrição/]) expect(campo(rotulo).disabled).toBe(false)
  })

  it('lixeira SEM leituras (ex.: recém-criada): geometria editável e sem aviso de trava', () => {
    abrirEdicao(semLeituras())
    expect(seletor().disabled).toBe(false)
    escolher('personalizado')
    expect(campo(/Altura útil/).disabled).toBe(false)
    expect(campo(/Zona morta/).disabled).toBe(false)
    expect(screen.getByRole('dialog').textContent).not.toMatch(/geometria está bloqueada/)
  })

  it('o PATCH nunca leva a geometria travada, só o que mudou', async () => {
    const vistas = abrirEdicao(comLeituras(), [(r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira: comLeituras() }) : undefined)])
    digitar(/Atenção abre em/, '60')
    salvar()
    await waitFor(() => expect(patches(vistas)).toHaveLength(1))
    expect(patches(vistas)[0]?.corpo).toEqual({ limiar_atencao: 60 })
  })

  it('o volume (que não é travado) pode mudar mesmo com leituras, sem levar altura nem zona', async () => {
    const vistas = abrirEdicao(comLeituras(), [(r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira: comLeituras() }) : undefined)])
    digitar(/Volume útil/, '12')
    salvar()
    await waitFor(() => expect(patches(vistas)).toHaveLength(1))
    expect(patches(vistas)[0]?.corpo).toEqual({ volume_util_l: 12 })
  })

  it('o front não sobrescreve a geometria bloqueada nem por um modelo: o seletor desabilitado ignora a troca', () => {
    abrirEdicao(comLeituras())
    expect(seletor().disabled).toBe(true)
    // (o navegador não dispara change em select desabilitado; o estado e a geometria seguem os gravados)
    expect(campo(/Altura útil/).value).toBe('260')
    expect(campo(/Zona morta/).value).toBe('20')
  })

  it('se o 409 vier mesmo assim: mensagem com o caminho, nada digitado se perde, e a geometria trava sem repetir o pedido', async () => {
    let patchesRecebidos = 0
    const vistas = abrirEdicao(semLeituras(), [
      (r) => {
        if (r.metodo !== 'PATCH') return undefined
        patchesRecebidos += 1
        return erroApi(409, 'geometria_com_leituras', 'Geometry cannot change when readings exist')
      },
    ])
    // A tela achou que não havia leituras (dado velho): o servidor é a garantia.
    escolher('grande')
    digitar(/^Descrição/, 'Descrição que não pode se perder')
    salvar()

    const aviso = await dialogo().findByRole('alert')
    expect(aviso.textContent).toMatch(/A geometria está bloqueada porque esta lixeira já tem leituras\./)
    expect(aviso.textContent).toMatch(/Para recalibrar, as leituras anteriores precisam ser removidas por quem administra o banco — é um procedimento excepcional\./)
    expect(aviso.textContent).not.toMatch(/Geometry cannot change/)
    // O formulário continua aberto, com o que a pessoa digitou.
    expect(campo(/^Descrição/).value).toBe('Descrição que não pode se perder')
    // A geometria voltou ao que está gravado e ficou travada.
    expect(seletor().disabled).toBe(true)
    expect(seletor().value).toBe('pequeno')
    expect(campo(/Altura útil/).disabled).toBe(true)
    expect(campo(/Altura útil/).value).toBe('260')

    // Salvar de novo NÃO repete o pedido recusado: a geometria não vai mais, só o que mudou.
    salvar()
    await waitFor(() => expect(patchesRecebidos).toBe(2))
    expect(patches(vistas)[0]?.corpo).toMatchObject({ altura_util_mm: 520 })
    expect(patches(vistas)[1]?.corpo).toEqual({ descricao: 'Descrição que não pode se perder' })
  })
})

// ---------------------------------------------------------------------------------------------------
describe('formulário de lixeira: erros na ordem do backend', () => {
  it('403 (operador que chegou aqui): só "seu papel não permite", sem erros de campo', async () => {
    abrirEdicao(semLeituras(), [(r) => (r.metodo === 'PATCH' ? erroApi(403, 'acesso_negado', 'Acesso negado', { descricao: ['inválida'] }) : undefined)])
    digitar(/^Descrição/, 'Outra')
    salvar()
    expect((await dialogo().findByRole('alert')).textContent).toMatch(/Seu papel não permite esta ação/)
    expect(screen.getByRole('dialog').textContent).not.toMatch(/inválida/)
  })

  it('422 mostra o erro no campo', async () => {
    abrirEdicao(semLeituras(), [(r) => (r.metodo === 'PATCH' ? erroApi(422, 'validacao_falhou', 'x', { codigo: ['O código já existe nesta organização.'] }) : undefined)])
    digitar(/^Código/, 'REN-002')
    salvar()
    expect(await dialogo().findByText('O código já existe nesta organização.')).toBeTruthy()
  })

  it('422 de um campo escondido (geometria de um modelo, intervalo) não é engolido', async () => {
    abrirEdicao(semLeituras(), [
      (r) => (r.metodo === 'PATCH' ? erroApi(422, 'validacao_falhou', 'x', { altura_util_mm: ['altura inválida no servidor'], intervalo_envio_s: ['intervalo inválido no servidor'] }) : undefined),
    ])
    digitar(/^Descrição/, 'Outra')
    salvar()
    expect(await dialogo().findByText('altura inválida no servidor')).toBeTruthy()
    // O erro do intervalo mantém a seção avançada aberta.
    expect(dialogo().getByText('intervalo inválido no servidor')).toBeTruthy()
    expect(botaoAvancado().getAttribute('aria-expanded')).toBe('true')
  })

  it('404 (lixeira de outra organização ou inexistente): mensagem única', async () => {
    abrirEdicao(semLeituras(), [(r) => (r.metodo === 'PATCH' ? erroApi(404, 'recurso_nao_encontrado') : undefined)])
    digitar(/^Descrição/, 'Outra')
    salvar()
    expect((await dialogo().findByRole('alert')).textContent).toMatch(/não existe ou não pertence à sua organização/)
  })

  it('validação de cortesia impede o envio de zona morta >= altura (nenhuma requisição sai)', () => {
    const vistas = abrirEdicao(semLeituras())
    escolher('personalizado')
    digitar(/Zona morta/, '260')
    salvar()
    expect(screen.getByText(/menor que a altura útil/)).toBeTruthy()
    expect(patches(vistas)).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------------------------------
describe('temas e acessibilidade', () => {
  it.each([['claro', false], ['escuro', true]])('tema %s: mesmos campos, mesmo comportamento', (_, escuro) => {
    if (escuro) document.documentElement.classList.add('dark')
    abrirCriacao()
    escolher('pequeno')
    expect(campo(/^Código/)).toBeTruthy()
    expect(botaoAvancado().getAttribute('aria-expanded')).toBe('false')
    expect(dialogo().getByLabelText('Medidas do modelo Pequeno')).toBeTruthy()
    // Nada de cor fixa no formulário: só tokens do tema.
    expect(screen.getByRole('dialog').innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b|bg-white|text-black/)
  })

  it('todo campo tem rótulo, e o erro liga ao campo por aria (aria-invalid + aria-describedby)', () => {
    abrirCriacao()
    criarLixeira()
    for (const rotulo of [/^Código/, /^Descrição/, /Modelo do recipiente/]) {
      const c = dialogo().getByLabelText(rotulo)
      expect(c.getAttribute('aria-invalid')).toBe('true')
      expect(c.getAttribute('aria-describedby')).toBeTruthy()
    }
  })

  it('a seção avançada não prende a tabulação: o painel recolhido está hidden, aberto não', () => {
    abrirCriacao()
    expect(painelAvancado().hidden).toBe(true)
    fireEvent.click(botaoAvancado())
    expect(painelAvancado().hidden).toBe(false)
  })

  it('o resumo do modelo é uma região viva (muda quando o modelo muda)', () => {
    abrirCriacao()
    escolher('pequeno')
    const resumo = dialogo().getByLabelText('Medidas do modelo Pequeno')
    expect(resumo.getAttribute('aria-live')).toBe('polite')
  })
})
