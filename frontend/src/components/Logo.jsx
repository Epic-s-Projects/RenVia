import logo from '../assets/logo_fundo_claro.svg'
import assinatura from '../assets/assinatura_fundo_escuro.svg'
// Marca "R" (cabeçalho, fundo claro) e assinatura "RenVia" (rodapé/login, fundo escuro)
export const Logo = () => <img className="logo" src={logo} alt="RenVia" />
export const Word = () => <img className="word" src={assinatura} alt="RenVia" />
