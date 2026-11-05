// Renderiza um SVG monocromático como máscara: a cor vem do CSS (color / currentColor)
export default function Icon({ src, size = 32, className = '' }) {
  const u = `url(${src})`
  return <span aria-hidden="true" className={'icon ' + className}
    style={{ width: size, height: size, WebkitMaskImage: u, maskImage: u }} />
}
