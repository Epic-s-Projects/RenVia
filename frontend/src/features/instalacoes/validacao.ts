/**
 * Validação de cortesia do formulário de instalação (o Laravel é a garantia). O formulário comum só pede a
 * lixeira e o dispositivo; a observação é opcional. Calibração de peso não faz parte deste formulário
 * (CLAUDE.md §16): o contrato da API continua a aceitá-la, mas ela é validada só pelo Laravel.
 */
export function validarInstalacao(v: { lixeiraId: string; dispositivoId: string }): Record<string, string> {
  const e: Record<string, string> = {}
  if (!v.lixeiraId) e.lixeira_id = 'Escolha a lixeira.'
  if (!v.dispositivoId) e.dispositivo_id = 'Escolha o dispositivo.'
  return e
}
