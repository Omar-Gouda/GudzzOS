import { useState } from 'react'
import { formatCurrency } from '../lib/currency.js'
import { ArrowDownLeft, ArrowUpRight, CalendarDays, CreditCard, Download, Minus, Pencil, PiggyBank, Plus, Trash2, Target, TrendingDown, TrendingUp, Upload } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { budgetStatus, cashFlowForecast, debtPayoff, expenseDistribution, financeToCsv, monthSummary, parseFinanceCsv, percentChange, savingsProgress, subscriptionSummary, yearSummary } from '../lib/finance.js'
import CardVault from './CardVault.jsx'
import BankSyncCard from './BankSyncCard.jsx'
import { DateRangePicker } from './ui/DatePicker.jsx'
import OverflowTabs from './ui/OverflowTabs.jsx'
import CustomSelect from './ui/CustomSelect.jsx'

const COLORS = ['#262626','#525252','#777','#a3a3a3','#c4c4c4','#dedede']
const monthKey = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`
function Change({ current, previous, inverse = false }) {
  const change = percentChange(current, previous)
  if (change === null) return <small className="comparison-change neutral"><Minus size={11}/> No previous data</small>
  const positive = inverse ? change <= 0 : change >= 0
  const Icon = change === 0 ? Minus : change > 0 ? TrendingUp : TrendingDown
  return <small className={`comparison-change ${change === 0 ? 'neutral' : positive ? 'positive' : 'negative'}`}><Icon size={11}/>{change > 0 ? '+' : ''}{change.toFixed(1)}% vs last month</small>
}
function ChartCard({ label, title, children, className = '' }) { return <section className={`card finance-chart-card ${className}`}><div className="section-title"><div><div className="eyebrow">{label}</div><h3>{title}</h3></div></div><div className="finance-chart">{children}</div></section> }

function SpendingPie({ distribution }) {
  const total = distribution.reduce((sum, entry) => sum + entry.value, 0) || 1
  return <div className="pie-layout">
    <div className="pie-donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={distribution} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="88%" paddingAngle={2} stroke="none">{distribution.map((entry,index)=><Cell key={entry.name} fill={COLORS[index%COLORS.length]}/>)}</Pie><Tooltip formatter={value=>formatCurrency(value)}/></PieChart></ResponsiveContainer>
    <div className="pie-total"><span>Total</span><b>{formatCurrency(total)}</b></div></div>
    <div className="pie-legend">{distribution.map((entry,index)=><span key={entry.name}><i style={{background:COLORS[index%COLORS.length]}}/><em>{entry.name}</em><small>{Math.round(entry.value/total*100)}%</small><b>{formatCurrency(entry.value)}</b></span>)}</div>
  </div>
}
export default function FinanceAnalytics({ data, add, remove, editItem, setToast, importFinance, importBankTransactions, assignBankCard, assignBankCardGroup, cleanupSuspectBankImports, bankAutoSync }) {
  const currentDate = new Date()
  const [tab, setTab] = useState('Overview')
  const [range, setRange] = useState({ startDate: '', endDate: '' })
  const [year, setYear] = useState(currentDate.getFullYear())
  const selectedMonth = monthKey(currentDate)
  const previousDate = new Date(currentDate.getFullYear(), currentDate.getMonth()-1, 1)
  const previousMonth = monthKey(previousDate)
  const current = monthSummary(data, selectedMonth)
  const previous = monthSummary(data, previousMonth)
  const annual = yearSummary(data, year)
  const distribution = expenseDistribution(data.expenses, selectedMonth)
  const budgets = budgetStatus(data, selectedMonth)
  const subscriptions = subscriptionSummary(data, selectedMonth)
  const forecast = cashFlowForecast(data, selectedMonth, 3)
  const exportCsv = () => {
    const blob = new Blob([financeToCsv(data)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `gudzzos-finance-${selectedMonth}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }
  const importCsv = async file => {
    if (!file) return
    try {
      const rows = parseFinanceCsv(await file.text())
      importFinance(rows)
    } catch (error) {
      setToast(error.message || 'Could not import that CSV')
    }
  }
  const lineData = (() => {
    const keys = [previousMonth, selectedMonth]
    return keys.map((month, i) => {
      const values = monthSummary(data, month)
      return { month: i === 0 ? 'Previous' : 'Current', income: values.expectedIncome, expenses: values.dailyExpenses,
        debts: values.monthlyDebts, savings: values.savings }
    })
  })()
  const groups = [
    { name: 'Income', kind: 'income', title: 'Monthly income', rows: data.income || [], amount: current.expectedIncome, icon: ArrowDownLeft },
    { name: 'Debts', kind: 'debts', title: 'Monthly debts', rows: data.debts || [], amount: current.monthlyDebts, icon: CreditCard },
    { name: 'Expenses', kind: 'expenses', title: 'Daily expenses', rows: data.expenses || [], amount: current.dailyExpenses, icon: ArrowUpRight },
  ]
  const filtered = (rows, month) => range.startDate || range.endDate ? rows.filter(row => row.date && (!range.startDate || row.date >= range.startDate) && (!range.endDate || row.date <= range.endDate)) : rows.filter(row => (row.date || '').startsWith(month))
  const visible = tab === 'Overview' ? groups : groups.filter(row => row.name === tab)
  const hasFinanceData = (data.income?.length || 0) + (data.debts?.length || 0) + (data.expenses?.length || 0) + (data.budgets?.length || 0) + (data.savings?.length || 0) > 0
  const monthName = currentDate.toLocaleDateString(undefined, { month: 'long' })
  const chartProps = { margin: { top: 8, right: 5, bottom: 0, left: -20 } }
  const axes = <><CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#eaeaea"/><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill:'#888',fontSize:10 }}/><YAxis axisLine={false} tickLine={false} tick={{ fill:'#999',fontSize:9 }} tickFormatter={v=>v>=1000?`${(v/1000).toFixed(0)}k`:v}/><Tooltip formatter={value=>formatCurrency(value)} contentStyle={{border:'1px solid #e5e5e5',borderRadius:10,fontSize:11}}/></>
  return <>
    <div className="finance-control-row"><OverflowTabs label="Finance sections" primary={['Overview','Income','Expenses','Card wallet']} overflow={['Debts','Budgets','Savings','Reports']} value={tab} onChange={setTab} />{tab !== 'Card wallet' && <span className="finance-period"><CalendarDays size={14}/>{monthName} {currentDate.getFullYear()}</span>}
    {tab !== 'Card wallet' && <span className="finance-csv-actions">
      <button className="secondary-btn" onClick={exportCsv}><Download size={14}/> Export CSV</button>
      <label className="secondary-btn file-btn"><Upload size={14}/> Import CSV<input type="file" accept=".csv,text/csv" onChange={event => importCsv(event.target.files?.[0])}/></label>
    </span>}</div>
    {tab === 'Card wallet' && <CardVault setToast={setToast} />}
    {tab !== 'Card wallet' && <div className="finance-summary"><div className="finance-balance"><div className="eyebrow">AVAILABLE BALANCE · {monthName.toUpperCase()}</div><strong>{formatCurrency(current.available)}</strong><span><span className="balance-dot"/>Received income − paid debts − daily expenses</span></div><div className="finance-stats">{[['Expected income',current.expectedIncome],['Received',current.receivedIncome],['Monthly debts',current.monthlyDebts],['Paid debts',current.paidDebts],['Daily expenses',current.dailyExpenses],['Remaining budget',current.remainingBudget]].map(([label,value])=><div key={label}><span>{label}</span><b>{formatCurrency(value)}</b></div>)}</div></div>}
    {tab === 'Overview' && <BankSyncCard data={data} importBankTransactions={importBankTransactions} assignBankCard={assignBankCard} assignBankCardGroup={assignBankCardGroup} cleanupSuspectBankImports={cleanupSuspectBankImports} bankAutoSync={bankAutoSync} setToast={setToast} />}
    {['Overview', 'Reports'].includes(tab) && <>
      <div className="comparison-grid">{[['Income',current.expectedIncome,previous.expectedIncome,false],['Expenses',current.dailyExpenses,previous.dailyExpenses,true],['Debts',current.monthlyDebts,previous.monthlyDebts,true],['Savings',current.savings,previous.savings,false]].map(([label,now,before,inverse])=><section className="card comparison-card" key={label}><span>{label}</span><b>{formatCurrency(now)}</b><Change current={now} previous={before} inverse={inverse}/></section>)}</div>
      <section className="card net-change-card"><div><div className="eyebrow">MONTH-OVER-MONTH</div><h3>Net balance change</h3><span>Current available balance compared with {previousDate.toLocaleDateString(undefined,{month:'long'})}.</span></div><strong className={current.available-previous.available>=0?'positive':'negative'}>{current.available-previous.available>0?'+':''}{formatCurrency(current.available-previous.available)}</strong></section>
      {tab === 'Overview' && (
        <div className="finance-analytics-grid overview-charts">
          <ChartCard label="LAST 6 MONTHS" title="Cash flow"><ResponsiveContainer width="100%" height="100%"><BarChart data={lineData} {...chartProps}>{axes}<Bar dataKey="income" name="Income" fill="#262626" radius={[3,3,0,0]}/><Bar dataKey="expenses" name="Expenses" fill="#9b9b9b" radius={[3,3,0,0]}/><Bar dataKey="savings" name="Savings" fill="#d4d4d4" radius={[3,3,0,0]}/></BarChart></ResponsiveContainer></ChartCard>
          <ChartCard label={`${monthName.toUpperCase()} · SPENDING`} title="Where money goes" className="pie-card">{distribution.length?<SpendingPie distribution={distribution}/>:<div className="chart-empty">Add dated expenses with categories to see where money goes.</div>}</ChartCard>
          <ChartCard label="NEXT THREE MONTHS" title="Forecast net"><ResponsiveContainer width="100%" height="100%"><AreaChart data={forecast} {...chartProps}><CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#eaeaea"/><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill:'#888',fontSize:10 }}/><YAxis axisLine={false} tickLine={false} tick={{ fill:'#999',fontSize:9 }} tickFormatter={v=>v>=1000?`${(v/1000).toFixed(0)}k`:v}/><Tooltip formatter={value=>formatCurrency(value)} contentStyle={{border:'1px solid #e5e5e5',borderRadius:10,fontSize:11}}/><Area type="monotone" dataKey="net" name="Net" stroke="#333" fill="#cfcfcf" fillOpacity={.5} strokeWidth={2}/></AreaChart></ResponsiveContainer></ChartCard>
          <ChartCard label="THIS MONTH" title="Budget usage">{budgets.length?<div className="budget-chart">{budgets.slice(0,6).map(row=><div key={row.id}><span>{row.category}<b>{row.percent}%</b></span><i><em style={{width:`${Math.min(100,row.percent)}%`}} className={row.over?'over':''}/></i></div>)}</div>:<div className="chart-empty">Add a category budget to chart usage here.</div>}</ChartCard>
        </div>
      )}
      <div className="finance-insights">
        <section className="card finance-insight-card">
          <div className="section-title"><div><div className="eyebrow">CASH-FLOW FORECAST</div><h3>Next three months</h3></div></div>
          {forecast.map(row => <div className="finance-insight-row" key={row.month}><span>{row.label}</span><small>{formatCurrency(row.income)} in · {formatCurrency(row.outflow)} out</small><b className={row.net >= 0 ? 'positive' : 'negative'}>{row.net > 0 ? '+' : ''}{formatCurrency(row.net)}</b></div>)}
        </section>
        <section className="card finance-insight-card">
          <div className="section-title"><div><div className="eyebrow">SUBSCRIPTIONS</div><h3>{formatCurrency(subscriptions.monthlyCost)} / month</h3></div><button className="link-btn" onClick={() => setTab('Expenses')}>Manage</button></div>
          {subscriptions.subscriptions.length ? subscriptions.subscriptions.slice(0, 4).map(row => <div className="finance-insight-row" key={row.id}><span>{row.title}</span><small>{row.recurrence || 'one time'}</small><b>{formatCurrency(row.amount)}</b></div>) : <div className="chart-empty">Mark a recurring expense as a subscription to track it here.</div>}
          {subscriptions.subscriptions.length > 0 && <small className="finance-insight-note">About {formatCurrency(subscriptions.yearlyCost)} per year at the current rate.</small>}
        </section>
        <section className="card finance-insight-card">
          <div className="section-title"><div><div className="eyebrow">BUDGET WARNINGS</div><h3>{budgets.filter(row => row.over).length} over · {budgets.filter(row => row.warning).length} near limit</h3></div><button className="link-btn" onClick={() => setTab('Budgets')}>Budgets</button></div>
          {budgets.length ? budgets.slice(0, 4).map(row => <div className="finance-insight-row" key={row.id}><span>{row.category}</span><small>{formatCurrency(row.spent)} of {formatCurrency(row.limit)}</small><b className={row.over ? 'negative' : ''}>{row.percent}%</b></div>) : <div className="chart-empty">Add a category budget to get remaining-amount warnings.</div>}
        </section>
      </div>
      {tab === 'Reports' && (hasFinanceData ? <div className="finance-analytics-grid">
        <ChartCard label="CURRENT VS PREVIOUS MONTH" title="Income & expenses"><ResponsiveContainer width="100%" height="100%"><LineChart data={lineData} {...chartProps}>{axes}<Line type="monotone" dataKey="income" name="Income" stroke="#262626" strokeWidth={2.2} dot={{r:3}}/><Line type="monotone" dataKey="expenses" name="Expenses" stroke="#9b9b9b" strokeWidth={2} dot={{r:3}}/></LineChart></ResponsiveContainer></ChartCard>
        <ChartCard label="MONTH OVER MONTH" title="Monthly comparison"><ResponsiveContainer width="100%" height="100%"><BarChart data={lineData} {...chartProps}>{axes}<Bar dataKey="income" name="Income" fill="#262626" radius={[3,3,0,0]}/><Bar dataKey="expenses" name="Expenses" fill="#858585" radius={[3,3,0,0]}/><Bar dataKey="debts" name="Debts" fill="#c4c4c4" radius={[3,3,0,0]}/></BarChart></ResponsiveContainer></ChartCard>
        <ChartCard label={`${year} · JANUARY TO DECEMBER`} title="Income vs debts"><ResponsiveContainer width="100%" height="100%"><BarChart data={annual.months} {...chartProps}>{axes}<Bar dataKey="income" name="Income" fill="#303030" radius={[3,3,0,0]}/><Bar dataKey="debts" name="Debts" fill="#b5b5b5" radius={[3,3,0,0]}/></BarChart></ResponsiveContainer></ChartCard>
        <ChartCard label={`${monthName.toUpperCase()} · SPENDING`} title="Expense distribution" className="pie-card">{distribution.length?<SpendingPie distribution={distribution}/>:<div className="chart-empty">Add dated expenses with categories to see where money goes.</div>}</ChartCard>
        <ChartCard label={`${year} · SAVINGS AFTER RECORDED OUTFLOW`} title="Savings trend"><ResponsiveContainer width="100%" height="100%"><AreaChart data={annual.months} {...chartProps}>{axes}<Area type="monotone" dataKey="savings" name="Savings" stroke="#333" fill="#cfcfcf" fillOpacity={.5} strokeWidth={2}/></AreaChart></ResponsiveContainer></ChartCard>
        <ChartCard label={`${year} · YEARLY OVERVIEW`} title="Monthly income, expenses & debts" className="wide-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={annual.months} {...chartProps}>{axes}<Line type="monotone" dataKey="income" name="Income" stroke="#262626" strokeWidth={2}/><Line type="monotone" dataKey="expenses" name="Expenses" stroke="#888" strokeWidth={2}/><Line type="monotone" dataKey="debts" name="Debts" stroke="#c0c0c0" strokeWidth={2}/></LineChart></ResponsiveContainer></ChartCard>
      </div> : <section className="card"><div className="chart-empty">No income, debts, or expenses recorded yet. Add your first entry and the charts will appear here.</div></section>)}
      {tab === 'Reports' && <><section className="card yearly-card"><div className="yearly-heading"><div><div className="eyebrow">YEARLY PERFORMANCE</div><h3>Financial year at a glance</h3></div><CustomSelect ariaLabel="Select year" value={year} options={Array.from({length:8},(_,i)=>currentDate.getFullYear()-5+i).map(y=>({value:y,label:String(y)}))} onChange={value=>setYear(Number(value))} /></div><div className="yearly-metrics">{[['Expected income',annual.totals.income],['Received income',annual.totals.received],['Expenses',annual.totals.expenses],['Monthly debts',annual.totals.debts],['Debt payments',annual.totals.paidDebts],['Yearly savings',annual.totals.savings],['Average income',annual.avgIncome],['Average expenses',annual.avgExpenses]].map(([label,value])=><div key={label}><span>{label}</span><b>{formatCurrency(value)}</b></div>)}</div><div className="yearly-highlights"><span>Best financial month <b>{annual.bestMonth.label} · {formatCurrency(annual.bestMonth.savings)}</b></span><span>Highest spending <b>{annual.highestSpend.label} · {formatCurrency(annual.highestSpend.expenses)}</b></span></div></section>
      <section className="card monthly-table-card"><div className="section-title"><div><div className="eyebrow">ACTUAL RECORDS · {year}</div><h3>January through December</h3></div></div><div className="monthly-table-wrap"><table className="monthly-table"><thead><tr><th>Month</th><th>Income</th><th>Received</th><th>Expenses</th><th>Debts</th><th>Savings</th></tr></thead><tbody>{annual.months.map(row=><tr key={row.month}><td>{row.label}</td><td>{formatCurrency(row.income)}</td><td>{formatCurrency(row.received)}</td><td>{formatCurrency(row.expenses)}</td><td>{formatCurrency(row.debts)}</td><td>{formatCurrency(row.savings)}</td></tr>)}</tbody></table></div></section>
      </>}
    </>}
    {tab === 'Budgets' && <section className="card finance-plan-card">
      <div className="section-title"><div><div className="eyebrow">MONTHLY CATEGORY BUDGETS</div><h3>Budgets for {monthName}</h3></div><button className="secondary-btn" onClick={() => add('budgets')}><Plus size={15}/> Add budget</button></div>
      {budgets.length ? budgets.map(row => <div className={`finance-plan-row ${row.over ? 'over' : row.warning ? 'warning' : ''}`} key={row.id}>
        <span className="finance-row-icon"><Target size={15}/></span>
        <div className="finance-plan-main"><b>{row.category}</b><span>{formatCurrency(row.spent)} spent of {formatCurrency(row.limit)} · {row.over ? `${formatCurrency(Math.abs(row.remaining))} over` : `${formatCurrency(row.remaining)} remaining`}</span><span className="progress-track"><span style={{ width: `${Math.min(100, row.percent)}%` }}/></span></div>
        <strong>{row.percent}%</strong>
        <button className="quiet-icon" aria-label={`Edit ${row.title}`} onClick={() => editItem({ ...row, kind: 'budgets' })}><Pencil size={15}/></button>
        <button className="quiet-icon" aria-label={`Delete ${row.title}`} onClick={() => remove('budgets', row.id)}><Trash2 size={15}/></button>
      </div>) : <div className="chart-empty">No budgets yet. Add one for Food, Transport, Housing or any category you track.</div>}
    </section>}
    {tab === 'Savings' && <section className="card finance-plan-card">
      <div className="section-title"><div><div className="eyebrow">SAVINGS GOALS</div><h3>Save toward something</h3></div><button className="secondary-btn" onClick={() => add('savings')}><Plus size={15}/> Add savings goal</button></div>
      {(data.savings || []).length ? data.savings.map(row => {
        const progress = savingsProgress(row)
        return <div className="finance-plan-row" key={row.id}>
          <span className="finance-row-icon"><PiggyBank size={15}/></span>
          <div className="finance-plan-main"><b>{row.title}</b><span>{formatCurrency(progress.saved)} saved of {formatCurrency(progress.target)} · {formatCurrency(progress.remaining)} remaining{row.date ? ` · target ${row.date}` : ''}</span><span className="progress-track"><span style={{ width: `${progress.percent}%` }}/></span></div>
          <strong>{progress.percent}%</strong>
          <button className="quiet-icon" aria-label={`Edit ${row.title}`} onClick={() => editItem({ ...row, kind: 'savings' })}><Pencil size={15}/></button>
          <button className="quiet-icon" aria-label={`Delete ${row.title}`} onClick={() => remove('savings', row.id)}><Trash2 size={15}/></button>
        </div>
      }) : <div className="chart-empty">No savings goals yet. Add a target and update the saved amount as you go.</div>}
      {(data.debts || []).length > 0 && <div className="debt-payoff-list">
        <div className="eyebrow">DEBT PAYOFF</div>
        {data.debts.map(row => {
          const payoff = debtPayoff(row)
          return <div className="finance-plan-row" key={row.id}>
            <span className="finance-row-icon"><CreditCard size={15}/></span>
            <div className="finance-plan-main"><b>{row.title}</b><span>{formatCurrency(payoff.paid)} paid of {formatCurrency(payoff.total)} · {formatCurrency(payoff.remaining)} remaining</span><span className="progress-track"><span style={{ width: `${payoff.percent}%` }}/></span></div>
            <strong>{payoff.percent}%</strong>
          </div>
        })}
      </div>}
    </section>}
    {tab !== 'Card wallet' && !['Budgets', 'Savings', 'Reports'].includes(tab) && <><div className="finance-range-filter"><span>Filter records by date</span><DateRangePicker startDate={range.startDate} endDate={range.endDate} onChange={setRange}/></div><div className="finance-records">{visible.map(group=><section className="card finance-list" key={group.kind}><div className="section-title"><div><div className="eyebrow">{group.name.toUpperCase()}</div><h3>{group.title} · {formatCurrency(group.amount)}</h3></div><button className="secondary-btn" onClick={()=>add(group.kind)}><Plus size={15}/>Add {group.name.toLowerCase().slice(0,-1)||group.name.toLowerCase()}</button></div>{filtered(group.rows,selectedMonth).length?filtered(group.rows,selectedMonth).map(row=><div className="finance-row" key={row.id}><span className="finance-row-icon"><group.icon size={15}/></span><div className="finance-row-info"><b title={row.title}>{row.title}</b><span>{row.category||group.name} · {row.date}{row.recurrence?` · ${row.recurrence}`:''}{row.details?.subscription?' · subscription':''}{row.details?.receipt && <> · <a className="receipt-link" href={row.details.receipt.dataUrl} target="_blank" rel="noreferrer">Receipt</a></>}</span></div><div className="finance-row-side"><strong>{formatCurrency(row.amount)}</strong><span className={`payment-status ${row.status==='received'||row.status==='paid'?'paid':''}`}>{row.status==='received'?'Received':row.status==='paid'?'Paid':group.kind==='expenses'?'Recorded':'Expected'}</span></div><div className="finance-row-actions"><button className="quiet-icon" aria-label={`Edit ${row.title}`} onClick={()=>editItem({...row,kind:group.kind})}><Pencil size={15}/></button><button className="quiet-icon" aria-label={`Delete ${row.title}`} onClick={()=>remove(group.kind,row.id)}><Trash2 size={15}/></button></div></div>):<div className="chart-empty">No {group.name.toLowerCase()} recorded for this period.</div>}</section>)}</div></>}
  </>
}
