import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { CartaoLixeira } from '@/features/lixeiras/componentes/CartaoLixeira'
import { lixeiraResumo } from '@/test/fabricas'
import { renderizar } from '@/test/ambiente'
import { BarraOcupacao, IndicadorConectividade, SeloEstado, SeloOrigem } from './indicadores'

describe('SeloEstado: status como preenchimento com texto escuro', () => {
  it.each([
    ['normal', 'Normal', 'bg-status-normal', 'text-status-normal-texto'],
    ['atencao', 'Atenção', 'bg-status-atencao', 'text-status-atencao-texto'],
    ['critico', 'Crítico', 'bg-status-critico', 'text-status-critico-texto'],
  ] as const)('%s', (estado, rotulo, fundo, texto) => {
    renderizar(<SeloEstado estado={estado} />)
    const selo = screen.getByText(rotulo)
    expect(selo.className).toContain(fundo)
    expect(selo.className).toContain(texto)
  })
})

describe('SeloOrigem: real × simulado pela FORMA', () => {
  it('real é sólido; simulado é hachurado e tracejado; sem dispositivo é só contorno', () => {
    renderizar(
      <>
        <SeloOrigem origem="real" />
        <SeloOrigem origem="simulado" />
        <SeloOrigem origem="sem_dispositivo" />
      </>,
    )
    const real = screen.getByText('Real')
    const simulado = screen.getByText('Simulado')
    const sem = screen.getByText('Sem dispositivo')
    expect(real.className).toContain('bg-solido')
    expect(real.className).not.toContain('border-dashed')
    expect(simulado.className).toContain('hachura')
    expect(simulado.className).toContain('border-dashed')
    expect(sem.className).not.toContain('bg-solido')
  })
})

describe('IndicadorConectividade: outra dimensão que o estado', () => {
  const dispositivo = (conectividade: 'online' | 'offline' | 'nunca_comunicou') => lixeiraResumo({ conectividade }).dispositivo

  it('online, offline e nunca comunicou têm texto próprio', () => {
    renderizar(
      <>
        <IndicadorConectividade dispositivo={dispositivo('online')} />
        <IndicadorConectividade dispositivo={dispositivo('offline')} />
        <IndicadorConectividade dispositivo={dispositivo('nunca_comunicou')} />
      </>,
    )
    expect(screen.getByText('Online')).toBeTruthy()
    expect(screen.getByText('Offline')).toBeTruthy()
    expect(screen.getByText('Nunca comunicou')).toBeTruthy()
  })

  it('lixeira sem dispositivo: "Sem dispositivo", nunca "Offline"', () => {
    renderizar(<IndicadorConectividade dispositivo={null} />)
    expect(screen.getByText('Sem dispositivo')).toBeTruthy()
    expect(screen.queryByText('Offline')).toBeNull()
  })
})

describe('BarraOcupacao e cartão: ausência de leitura nunca vira 0 %', () => {
  it('valor nulo: imagem "Sem leitura", sem medidor', () => {
    renderizar(<BarraOcupacao valor={null} estado="normal" />)
    expect(screen.getByRole('img', { name: 'Sem leitura de ocupação' })).toBeTruthy()
    expect(screen.queryByRole('meter')).toBeNull()
  })

  it('valor presente: medidor com aria-valuenow', () => {
    renderizar(<BarraOcupacao valor={42} estado="atencao" />)
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('42')
  })

  it('cartão sem leitura mostra "Sem leitura" e "Nenhuma leitura", e nenhum "0%"', () => {
    const { container } = renderizar(<CartaoLixeira lixeira={lixeiraResumo({ ocupacao: null })} mostrarOrganizacao={false} />)
    expect(screen.getByText('Sem leitura')).toBeTruthy()
    expect(screen.getByText('Nenhuma leitura')).toBeTruthy()
    expect(container.textContent).not.toMatch(/\b0\s*%/)
  })

  it('cartão com leitura 0 % mostra 0 (zero medido é diferente de ausente)', () => {
    renderizar(<CartaoLixeira lixeira={lixeiraResumo({ ocupacao: 0 })} mostrarOrganizacao={false} />)
    expect(screen.queryByText('Sem leitura')).toBeNull()
  })

  it('crítico + offline (Etapa 37): sem banner vermelho; a informação continua em Offline, no estado e na leitura', () => {
    const { container } = renderizar(<CartaoLixeira lixeira={lixeiraResumo({ ocupacao: 95, estado: 'critico', conectividade: 'offline' })} mostrarOrganizacao={false} />)
    expect(screen.queryByText(/Sem comunicação/)).toBeNull()
    expect(screen.queryByText(/nível real pode ser maior/)).toBeNull()
    expect(container.querySelector('.bg-status-critico\\/15')).toBeNull()
    expect(screen.getByText('Offline')).toBeTruthy()
    expect(screen.getByText('Crítico')).toBeTruthy()
    expect(screen.getByText('95')).toBeTruthy()
    expect(screen.getByText(/Leitura/)).toBeTruthy()
  })

  it('online: continua identificado como Online', () => {
    renderizar(<CartaoLixeira lixeira={lixeiraResumo({ ocupacao: 50, conectividade: 'online' })} mostrarOrganizacao={false} />)
    expect(screen.getByText('Online')).toBeTruthy()
  })
})
