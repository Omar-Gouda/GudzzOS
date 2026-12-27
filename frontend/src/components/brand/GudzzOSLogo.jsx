import { motion, useReducedMotion } from 'motion/react'

/** GudzzOS Glass G mark: layered glass panels around the G, with optional wordmark. */
export default function GudzzOSLogo({ compact = false, animated = false, loading = false, className = '' }) {
  const reduceMotion = useReducedMotion()
  const shouldAnimate = animated && !reduceMotion
  return <span className={`gudzz-logo ${compact ? 'compact' : ''} ${loading ? 'loading-mark' : ''} ${className}`}>
    <motion.svg className="gudzz-logo-mark" viewBox="0 0 40 40" role="img" aria-label="GudzzOS" initial={shouldAnimate ? { opacity: 0, scale: .82, rotate: -8 } : false} animate={shouldAnimate ? { opacity: 1, scale: 1, rotate: 0 } : {}} transition={{ type: 'spring', stiffness: 230, damping: 19 }}>
      <rect x="2.5" y="2.5" width="35" height="35" rx="11" fill="currentColor"/>
      <rect x="6.5" y="6.5" width="27" height="27" rx="8.5" fill="none" stroke="#737373" strokeWidth="1.1"/>
      <rect x="9.5" y="9.5" width="21" height="21" rx="6.5" fill="none" stroke="#525252" strokeWidth=".8"/>
      <path d="M26.8 14.3a9.2 9.2 0 1 0 1.4 9.6h-7.1v-5.1h12.2v2.7c0 7.5-5.4 12.6-13 12.6a14.2 14.2 0 1 1 10.4-24l-3.9 4.2Z" fill="var(--logo-cutout,#fff)" transform="translate(-.5 -1.2) scale(.9)"/>
    </motion.svg>
    {!compact && <span className="gudzz-logo-word">Gudzz<span>OS</span></span>}
  </span>
}
