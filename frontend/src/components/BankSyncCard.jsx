import { useMemo, useState } from 'react'
import { Check, CreditCard, Landmark, X } from 'lucide-react'
import {
  dismissBankReviewTransaction,
  latestBankBalances,
  matchCardByLastFour,
  parseBankMessage,
  readBankReviewQueue,
  writeBankReviewQueue,
} from '../lib/bankMessages.js'
import { listVaultCards } from '../lib/cardVault.js'

const money = (amount, currency) => {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency', currency: currency || 'EGP', maximumFractionDigits: 2,
    }).format(Number(amount) || 0)
  } catch {
    return `${Number(amount || 0).toLocaleString()} ${currency || 'EGP'}`
  }
}

const when = epoch => epoch
  ? new Date(epoch).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  })
  : 'Time not provided'

export default function BankSyncCard({ data, importBankTransactions, setToast }) {
  const [queue, setQueue] = useState(readBankReviewQueue)
  const [message, setMessage] = useState('')
  const [cards] = useState(listVaultCards)
  const balances = useMemo(() => latestBankBalances(data, cards), [data, cards])

  const refreshQueue = () => setQueue(readBankReviewQueue())

  const approve = transaction => {
    importBankTransactions([transaction], { force: true })
    refreshQueue()
  }

  const dismiss = transaction => {
    setQueue(writeBankReviewQueue(dismissBankReviewTransaction(queue, transaction.fingerprint)))
    setToast('Bank transaction dismissed')
  }

  const importPasted = () => {
    const transaction = parseBankMessage(message)
    if (!transaction) {
      setToast('That message does not look like a completed bank transaction')
      return
    }
    importBankTransactions([transaction])
    setMessage('')
    refreshQueue()
  }

  return (
    <section className="card bank-sync-card" aria-label="Bank sync">
      <div className="bank-sync-head">
        <div>
          <div className="eyebrow">BANK SYNC</div>
          <h3>Latest bank balances</h3>
          <p>
            {queue.lastImportAt
              ? `Last import ${when(queue.lastImportAt)} · ${queue.pending.length} pending review`
              : `No bank import yet · ${queue.pending.length} pending review`}
          </p>
        </div>
        <span className="bank-sync-icon"><Landmark size={17} /></span>
      </div>

      {balances.length ? (
        <div className="bank-balance-grid">
          {balances.map(balance => (
            <article className="bank-balance" key={`${balance.lastFour}-${balance.currency}`}>
              <span><CreditCard size={14} /> {balance.cardLabel || `Card ending ${balance.lastFour}`}</span>
              <strong>{money(balance.balanceAfter, balance.currency)}</strong>
              <small>•••• {balance.lastFour} · {when(balance.occurredAt)}</small>
            </article>
          ))}
        </div>
      ) : (
        <p className="bank-sync-empty">Balances appear here after a bank message includes the balance after a transaction.</p>
      )}

      {queue.pending.length > 0 && (
        <div className="bank-review-list">
          <div className="bank-review-title">Needs review</div>
          {queue.pending.map(transaction => {
            const card = matchCardByLastFour(transaction.lastFour, cards)
            return (
              <article className="bank-review-row" key={transaction.fingerprint}>
                <div className="bank-review-main">
                  <b>{transaction.merchant || transaction.sender || 'Bank transaction'}</b>
                  <span>
                    {transaction.direction === 'debit' ? 'Spending' : 'Funds added'} · {when(transaction.occurredAt)}
                    {transaction.lastFour ? ` · ${card?.label || card?.title || `Card ending ${transaction.lastFour}`}` : ' · Card not identified'}
                  </span>
                </div>
                <strong className={transaction.direction === 'credit' ? 'bank-credit' : ''}>
                  {transaction.direction === 'credit' ? '+' : '−'}{money(transaction.amount, transaction.currency)}
                </strong>
                <div className="bank-review-actions">
                  <button className="secondary-btn" onClick={() => approve(transaction)}>
                    <Check size={14} /> Approve
                  </button>
                  <button className="secondary-btn" onClick={() => dismiss(transaction)}>
                    <X size={14} /> Dismiss
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      <div className="bank-paste">
        <label htmlFor="bank-message-paste">Import bank message</label>
        <div>
          <textarea
            id="bank-message-paste"
            value={message}
            onChange={event => setMessage(event.target.value)}
            placeholder="Paste one bank SMS…"
            rows={2}
          />
          <button className="primary-btn" onClick={importPasted} disabled={!message.trim()}>
            Import
          </button>
        </div>
        <small>Parsed on this device. The pasted message itself is not stored.</small>
      </div>
    </section>
  )
}
