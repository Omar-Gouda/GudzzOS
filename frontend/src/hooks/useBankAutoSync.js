import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BANK_AUTO_SYNC_INTERVAL_MS,
  readBankPairingCode,
  syncBankTransactionsOnce,
  writeBankPairingCode,
} from '../lib/bankAutoSync.js'

/**
 * Keeps GudzzOS in sync with the phone companion automatically: one pass
 * on load, on window focus / tab becoming visible, and every 20s while
 * visible. Status is one of 'unpaired' | 'on' | 'unreachable' and is the
 * only surface for failures — polling never toasts.
 */
export function useBankAutoSync({ ready, importBankTransactions }) {
  const [pairingCode, setPairingCode] = useState(readBankPairingCode)
  const [status, setStatus] = useState(() => (readBankPairingCode() ? 'unreachable' : 'unpaired'))
  const importRef = useRef(importBankTransactions)
  const runningRef = useRef(false)
  const codeRef = useRef(pairingCode)
  useEffect(() => { importRef.current = importBankTransactions }, [importBankTransactions])
  useEffect(() => { codeRef.current = pairingCode }, [pairingCode])

  const runOnce = useCallback(async () => {
    const code = codeRef.current
    if (!code || runningRef.current) return
    runningRef.current = true
    try {
      await syncBankTransactionsOnce({
        code,
        importTransactions: (transactions, options) => importRef.current(transactions, options),
      })
      if (codeRef.current === code) setStatus('on')
    } catch {
      if (codeRef.current === code) setStatus('unreachable')
    } finally {
      runningRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!ready || !pairingCode) return undefined
    queueMicrotask(runOnce)
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') runOnce()
    }, BANK_AUTO_SYNC_INTERVAL_MS)
    const onFocus = () => runOnce()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') runOnce()
    }
    addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(timer)
      removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [ready, pairingCode, runOnce])

  const pair = useCallback(code => {
    const clean = writeBankPairingCode(code)
    codeRef.current = clean
    setPairingCode(clean)
    setStatus(clean ? 'unreachable' : 'unpaired')
    // Immediate first pass so Omar sees the status flip without waiting
    // for the next poll; the effect also runs, guarded by runningRef.
    if (clean) queueMicrotask(runOnce)
    return clean
  }, [runOnce])

  const unpair = useCallback(() => {
    writeBankPairingCode('')
    codeRef.current = ''
    setPairingCode('')
    setStatus('unpaired')
  }, [])

  return { autoSyncStatus: pairingCode ? status : 'unpaired', pairBankSync: pair, unpairBankSync: unpair }
}
