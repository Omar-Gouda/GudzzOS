import GudzzOSLogo from '../brand/GudzzOSLogo.jsx'

/** Full-screen, immediate startup state while local IndexedDB opens. */
export function InitialLoader() {
  return <main className="initial-loader" aria-live="polite" aria-busy="true"><GudzzOSLogo loading animated/><span>Opening your space</span><span className="loader-track"><i/></span></main>
}

/** Small inline fallback for lazy page and chart chunks. */
export function InlineLoader({ label = 'Loading' }) {
  return <div className="inline-loader" role="status"><span className="loader-spinner"/>{label}</div>
}

/** Stable block skeleton used only while a data section is actually loading. */
export function Skeleton({ rows = 3, className = '' }) {
  return <div className={`skeleton-stack ${className}`} role="status" aria-label="Loading content">{Array.from({ length: rows }, (_, index) => <span className="skeleton-row" key={index}/>)}</div>
}
