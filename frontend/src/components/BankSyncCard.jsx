import { useMemo, useState } from 'react'
import { Check, CreditCard, HelpCircle, Landmark, Link2, Unlink, X } from 'lucide-react'
import {
  bankCardOptions,
  dismissBankReviewTransaction,
  latestBankBalances,
  matchCardByLastFour,
  readBankReviewQueue,
  unidentifiedBankRecords,
  writeBankReviewQueue,
} from '../lib/bankMessages.js'
import { listVaultCards } from '../lib/cardVault.js'
import CustomSelect from './ui/CustomSelect.jsx'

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

const STATUS_TEXT = {
  on: 'Auto-sync on',
  unreachable: 'Auto-sync paired · companion not reachable',
  unpaired: 'Auto-sync not paired',
}

export default function BankSyncCard({ data, importBankTransactions, assignBankCard, bankAutoSync, setToast }) {
  // Review queue lives in localStorage; re-read on every render (auto-sync
  // imports change `data`) and bump a version after local queue edits.
  const [, setQueueVersion] = useState(0)
  const queue = readBankReviewQueue()
  const refreshQueue = () => setQueueVersion(version => version + 1)
  const [pairingCode, setPairingCode] = useState('')
  const [cards] = useState(listVaultCards)
  const balances = useMemo(() => latestBankBalances(data, cards), [data, cards])
  const unidentified = useMemo(() => unidentifiedBankRecords(data), [data])
  const cardOptions = useMemo(() => bankCardOptions(data, cards), [data, cards])
  const status = bankAutoSync?.autoSyncStatus || 'unpaired'

  const approve = transaction => {
    importBankTransactions([transaction], { force: true })
    refreshQueue()
  }

  const dismiss = transaction => {
    writeBankReviewQueue(dismissBankReviewTransaction(queue, transaction))
    refreshQueue()
    setToast('Bank transaction dismissed')
  }

  const pair = () => {
    if (!pairingCode.trim()) return
    bankAutoSync?.pairBankSync(pairingCode)
    setPairingCode('')
  }

  const assign = (record, value) => {
    const option = cardOptions.find(item => `${item.lastFour}|${item.cardLabel}` === value)
    if (option) assignBankCard?.(record.id, option)
  }

  return (
    <section className="card bank-sync-card" aria-label="Bank sync">
      <div className="bank-sync-head">
        <div>
          <div className="eyebrow">BANK SYNC</div>
          <h3>Latest bank balances</h3>
          <p>
            {STATUS_TEXT[status]}
            {queue.lastImportAt ? ` · Last import ${when(queue.lastImportAt)}` : ''}
            {` · ${queue.pending.length} pending review`}
            {unidentified.length ? ` · ${unidentified.length} unidentified` : ''}
          </p>
        </div>
        <span className="bank-sync-icon"><Landmark size={17} /></span>
      </div>

      {status === 'unpaired' ? (
        <div className="bank-pair">
          <label htmlFor="bank-pairing-code">Pair with GudzzOS Bank Sync</label>
          <div>
            <input
              id="bank-pairing-code"
              value={pairingCode}
              onChange={event => setPairingCode(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter') pair() }}
              placeholder="Pairing code from the companion app"
              autoComplete="off"
            />
            <button className="primary-btn" onClick={pair} disabled={!pairingCode.trim()}>
              <Link2 size={14} /> Pair
            </button>
          </div>
          <small>Bank transactions then sync here automatically. Messages are parsed on your phone; raw SMS is never stored.</small>
        </div>
      ) : (
        <div className="bank-pair-row">
          <span>{status === 'on'
            ? 'New bank transactions appear here automatically.'
            : 'Open GudzzOS Bank Sync on your phone to resume automatic sync.'}</span>
          <button className="secondary-btn bank-unpair" onClick={() => bankAutoSync?.unpairBankSync()}>
            <Unlink size={13} /> Unpair
          </button>
        </div>
      )}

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

      {unidentified.length > 0 && (
        <div className="bank-review-list">
          <div className="bank-review-title"><HelpCircle size={13} /> Unidentified — pick the card</div>
          {unidentified.map(record => (
            <article className="bank-review-row bank-unidentified-row" key={record.id}>
              <div className="bank-review-main">
                <b>{record.details.merchant || record.title || 'Bank transaction'}</b>
                <span>
                  {record.kind === 'expenses' ? 'Spending' : 'Funds added'} · {when(record.details.occurredAt)}
                  {record.details.reference ? ` · Ref ${record.details.reference}` : ''}
                </span>
              </div>
              <strong className={record.kind === 'income' ? 'bank-credit' : ''}>
                {record.kind === 'income' ? '+' : '−'}{money(record.amount, record.details.currency)}
              </strong>
              <div className="bank-review-actions">
                <CustomSelect
                  ariaLabel={`Select card for ${record.details.merchant || record.title || 'transaction'}`}
                  value=""
                  placeholder={cardOptions.length ? 'Select card' : 'No cards yet'}
                  options={cardOptions.map(option => ({
                    value: `${option.lastFour}|${option.cardLabel}`,
                    label: option.label,
                  }))}
                  onChange={value => assign(record, value)}
                />
              </div>
            </article>
          ))}
          {!cardOptions.length && (
            <p className="bank-sync-empty">Add a card in Card wallet, or import a transaction with a known card, to assign these.</p>
          )}
        </div>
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
                    {transaction.lastFour
                      ? ` · ${card?.label || card?.title || `Card ending ${transaction.lastFour}`}`
                      : ' · Unidentified'}
                    {transaction.reference ? ` · Ref ${transaction.reference}` : ''}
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
    </section>
  )
}
