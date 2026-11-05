import { useEffect, useRef, useState } from 'react'
// Fade-in + slide-up ao entrar na viewport (escalonado por d)
export function R({ as: T = 'div', d = 0, className = '', children, ...p }) {
  const ref = useRef(null), [on, set] = useState(false)
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => e.isIntersecting && (set(true), o.disconnect()), { threshold: 0.1 })
    o.observe(ref.current); return () => o.disconnect()
  }, [])
  return <T ref={ref} className={`reveal ${on ? 'in' : ''} ${className}`} style={{ '--d': d * 80 + 'ms' }} {...p}>{children}</T>
}
// Contagem animada até o valor final
export function Count({ to, ms = 1100 }) {
  const [v, setV] = useState(0)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setV(to)
    let raf, t0
    const f = (t) => { t0 ??= t; const k = Math.min((t - t0) / ms, 1); setV(Math.round(to * (1 - Math.pow(1 - k, 3)))); k < 1 && (raf = requestAnimationFrame(f)) }
    raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf)
  }, [to, ms])
  return <>{v}</>
}
export const Head = ({ kicker, title, sub }) => (
  <R as="section" className="pagehead"><em>{kicker}</em><h1>{title}</h1>{sub && <p>{sub}</p>}</R>
)
