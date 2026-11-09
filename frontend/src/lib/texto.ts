/** Minúsculas e sem acento, para busca textual ("refeitorio" encontra "Refeitório"). */
export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
}
