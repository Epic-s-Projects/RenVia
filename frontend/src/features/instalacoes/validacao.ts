/**
 * Validação de cortesia do formulário de instalação (o Laravel é a garantia). Números vão como
 * número JSON (a API recusa texto no lugar de número).
 */
export function validarInstalacao(v: { lixeiraId: string; dispositivoId: string; comPeso: boolean; pesoOffset: string; pesoEscala: string }): Record<string, string> {
  const e: Record<string, string> = {}
  if (!v.lixeiraId) e.lixeira_id = 'Escolha a lixeira.'
  if (!v.dispositivoId) e.dispositivo_id = 'Escolha o dispositivo.'
  if (v.comPeso) {
    if (!/^-?\d+$/.test(v.pesoOffset.trim())) e.peso_offset = 'Informe um número inteiro.'
    const escala = v.pesoEscala.trim().replace(',', '.')
    if (!/^\d+(\.\d{1,4})?$/.test(escala) || Number(escala) <= 0) e.peso_escala = 'Informe um número positivo, com até 4 casas.'
  }
  return e
}
