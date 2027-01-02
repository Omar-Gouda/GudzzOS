import { useMemo, useState } from 'react'
import { Check, ChevronDown, CreditCard, HelpCircle, Landmark, Link2, Eraser, Unlink, X } from 'lucide-react'
import {
  bankCardOptions,
  dismissBankReviewTransaction,
  groupUnidentifiedBankRecords,
  latestBankBalances,
  matchCardByLastFour,
  readBankReviewQueue,
  suspectBankRecords,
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

export default function BankSyncCard({
  data, importBankTransactions, assignBankCard, assignBankCardGroup,
  cleanupSuspectBankImports, bankAutoSync, setToast,
}) {
  // Review queue lives in localStorage; re-read on every render (auto-sync
  // imports change `data`) and bump a version after local queue edits.
  const [, setQueueVersion] = useState(0)
  const queue = readBankReviewQueue()
  const refreshQueue = () => setQueueVersion(version => version + 1)
  const [pairingCode, setPairingCode] = useState('')
  const [reviewOpen, setReviewOpen] = useState(false)
  const [cards] = useState(listVaultCards)
  const balances = useMemo(() => latestBankBalances(data, cards), [data, cards])
  const unidentifiedGroups = useMemo(() => groupUnidentifiedBankRecords(data), [data])
  const unidentifiedCount = unidentifiedGroups.reduce((sum, group) => sum + group.records.length, 0)
  const suspectCount = useMemo(() => suspectBankRecords(data).length, [data])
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

  const assignGroup = (group, value) => {
    const option = cardOptions.find(item => `${item.lastFour}|${item.cardLabel}` === value)
    if (!option) return
    const ids = group.records.map(record => record.id)
    if (assignBankCardGroup) assignBankCardGroup(ids, option)
    else ids.forEach(id => assignBankCard?.(id, option))
  }

  const cleanup = () => {
    cleanupSuspectBankImports?.()
    refreshQueue()
  }

  const summary = [
    STATUS_TEXT[status],
    queue.lastImportAt ? `last import ${when(queue.lastImportAt)}` : '',
    queue.pending.length ? `${queue.pending.length} in review` : '',
    unidentifiedCount ? `${unidentifiedCount} unidentified` : '',
  ].filter(Boolean).join(' · ')

  return (
    <section className="card bank-sync-card" aria-label="Bank sync">
      <div className="bank-sync-head">
        <div>
          <div className="eyebrow">BANK SYNC</div>
          <h3>Bank balances</h3>
          <p>{summary}</p>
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
          <small>Spending lands in Expenses and funds added in Income, automatically. Messages are parsed on your phone; raw SMS is never stored.</small>
        </div>
      ) : (
        <div className="bank-pair-row">
          <span>{status === 'on'
            ? 'Spending → Expenses · funds added → Income, automatically.'
            : 'Open GudzzOS Bank Sync on your phone to resume automatic sync.'}</span>
          <button className="secondary-btn bank-unpair" onClick={() => bankAutoSync?.unpairBankSync()}>
            <Unlink size={13} /> Unpair
          </button>
        </div>
      )}

      {balances.length ? (
        <div className="bank-balance-chips">
          {balances.map(balance => (
            <span className="bank-balance-chip" key={`${balance.lastFour}-${balance.currency}`}>
              <CreditCard size={13} />
              <span>{balance.cardLabel || `•••• ${balance.lastFour}`}</span>
              <strong>{money(balance.balanceAfter, balance.currency)}</strong>
            </span>
          ))}
        </div>
      ) : (
        <p className="bank-sync-empty">Balances appear here after a bank message includes the balance after a transaction.</p>
      )}

      {suspectCount > 0 && cleanupSuspectBankImports && (
        <button className="secondary-btn bank-cleanup" onClick={cleanup}>
          <Eraser size={13} /> Clean up suspect imports ({suspectCount})
        </button>
      )}

      {unidentifiedGroups.length > 0 && (
        <div className="bank-review-list">
          <div className="bank-review-title"><HelpCircle size={13} /> Unidentified — pick the card once per merchant</div>
          {unidentifiedGroups.map(group => (
            <article className="bank-review-row bank-unidentified-row" key={group.key}>
              <div className="bank-review-main">
                <b>{group.label}</b>
                <span>
                  {group.records.length} transaction{group.records.length === 1 ? '' : 's'}
                  {group.latestAt ? ` · latest ${when(group.latestAt)}` : ''}
                </span>
              </div>
              <strong className={group.total > 0 ? 'bank-credit' : ''}>
                {group.total > 0 ? '+' : group.total < 0 ? '−' : ''}
                {money(Math.abs(group.total), group.records[0]?.details?.currency)}
              </strong>
              <div className="bank-review-actions">
                <CustomSelect
                  ariaLabel={`Select card for ${group.label}`}
                  value=""
                  placeholder={cardOptions.length ? 'Select card' : 'No cards yet'}
                  options={cardOptions.map(option => ({
                    value: `${option.lastFour}|${option.cardLabel}`,
                    label: option.label,
                  }))}
                  onChange={value => assignGroup(group, value)}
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
          <button
            className="bank-review-toggle"
            onClick={() => setReviewOpen(open => !open)}
            aria-expanded={reviewOpen}
          >
            Needs review ({queue.pending.length})
            <ChevronDown size={14} className={reviewOpen ? 'bank-chevron-open' : ''} />
          </button>
          {reviewOpen && queue.pending.map(transaction => {
            const card = matchCardByLastFour(transaction.lastFour, cards)
            return (
              <article className="bank-review-row" key={transaction.fingerprint}>
                <div className="bank-review-main">
                  <b>{transaction.merchant || transaction.sender || 'Bank transaction'}</b>
                  <span>
                    {transaction.direction === 'debit' ? 'Spending → Expenses' : 'Funds added → Income'} · {when(transaction.occurredAt)}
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
