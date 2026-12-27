import { useState } from 'react'
import { formatCurrency } from '../lib/currency.js'
import { ArrowDownLeft, ArrowUpRight, CalendarDays, CreditCard, Minus, Plus, TrendingDown, TrendingUp } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { expenseDistribution, monthSummary, percentChange, yearSummary } from '../lib/finance.js'
import FinanceWallet from './FinanceWallet.jsx'
import CardVault from './CardVault.jsx'
import { DateRangePicker } from './ui/DatePicker.jsx'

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

export default function FinanceAnalytics({ data, add, remove, editItem, setToast }) {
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
  const hasFinanceData = (data.income?.length || 0) + (data.debts?.length || 0) + (data.expenses?.length || 0) > 0
  const monthName = currentDate.toLocaleDateString(undefined, { month: 'long' })
  const chartProps = { margin: { top: 8, right: 5, bottom: 0, left: -20 } }
  const axes = <><CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#eaeaea"/><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill:'#888',fontSize:10 }}/><YAxis axisLine={false} tickLine={false} tick={{ fill:'#999',fontSize:9 }} tickFormatter={v=>v>=1000?`${(v/1000).toFixed(0)}k`:v}/><Tooltip formatter={value=>formatCurrency(value)} contentStyle={{border:'1px solid #e5e5e5',borderRadius:10,fontSize:11}}/></>
  return <>
    <div className="finance-control-row"><div className="finance-tabs">{['Overview','Income','Debts','Expenses','Card wallet'].map(name=><button key={name} className={tab===name?'selected':''} onClick={()=>setTab(name)}>{name}</button>)}</div><span className="finance-period"><CalendarDays size={14}/>{monthName} {currentDate.getFullYear()}</span></div>
    {tab === 'Card wallet' && <><FinanceWallet cards={data.wallet || []} add={() => add('wallet')} editItem={item => editItem({ ...item, kind: 'wallet' })} remove={id => remove('wallet', id)}/><CardVault setToast={setToast} /></>}
    <div className="finance-summary"><div className="finance-balance"><div className="eyebrow">AVAILABLE BALANCE · {monthName.toUpperCase()}</div><strong>{formatCurrency(current.available)}</strong><span><span className="balance-dot"/>Received income − paid debts − daily expenses</span></div><div className="finance-stats">{[['Expected income',current.expectedIncome],['Received',current.receivedIncome],['Monthly debts',current.monthlyDebts],['Paid debts',current.paidDebts],['Daily expenses',current.dailyExpenses],['Remaining budget',current.remainingBudget]].map(([label,value])=><div key={label}><span>{label}</span><b>{formatCurrency(value)}</b></div>)}</div></div>
    {tab==='Overview' && <>
      <div className="comparison-grid">{[['Income',current.expectedIncome,previous.expectedIncome,false],['Expenses',current.dailyExpenses,previous.dailyExpenses,true],['Debts',current.monthlyDebts,previous.monthlyDebts,true],['Savings',current.savings,previous.savings,false]].map(([label,now,before,inverse])=><section className="card comparison-card" key={label}><span>{label}</span><b>{formatCurrency(now)}</b><Change current={now} previous={before} inverse={inverse}/></section>)}</div>
      <section className="card net-change-card"><div><div className="eyebrow">MONTH-OVER-MONTH</div><h3>Net balance change</h3><span>Current available balance compared with {previousDate.toLocaleDateString(undefined,{month:'long'})}.</span></div><strong className={current.available-previous.available>=0?'positive':'negative'}>{current.available-previous.available>0?'+':''}{formatCurrency(current.available-previous.available)}</strong></section>
      {hasFinanceData ? <div className="finance-analytics-grid">
        <ChartCard label="CURRENT VS PREVIOUS MONTH" title="Income & expenses"><ResponsiveContainer width="100%" height="100%"><LineChart data={lineData} {...chartProps}>{axes}<Line type="monotone" dataKey="income" name="Income" stroke="#262626" strokeWidth={2.2} dot={{r:3}}/><Line type="monotone" dataKey="expenses" name="Expenses" stroke="#9b9b9b" strokeWidth={2} dot={{r:3}}/></LineChart></ResponsiveContainer></ChartCard>
        <ChartCard label="MONTH OVER MONTH" title="Monthly comparison"><ResponsiveContainer width="100%" height="100%"><BarChart data={lineData} {...chartProps}>{axes}<Bar dataKey="income" name="Income" fill="#262626" radius={[3,3,0,0]}/><Bar dataKey="expenses" name="Expenses" fill="#858585" radius={[3,3,0,0]}/><Bar dataKey="debts" name="Debts" fill="#c4c4c4" radius={[3,3,0,0]}/></BarChart></ResponsiveContainer></ChartCard>
        <ChartCard label={`${year} · JANUARY TO DECEMBER`} title="Income vs debts"><ResponsiveContainer width="100%" height="100%"><BarChart data={annual.months} {...chartProps}>{axes}<Bar dataKey="income" name="Income" fill="#303030" radius={[3,3,0,0]}/><Bar dataKey="debts" name="Debts" fill="#b5b5b5" radius={[3,3,0,0]}/></BarChart></ResponsiveContainer></ChartCard>
        <ChartCard label={`${monthName.toUpperCase()} · SPENDING`} title="Expense distribution" className="pie-card">{distribution.length?<><ResponsiveContainer width="100%" height="155"><PieChart><Pie data={distribution} dataKey="value" nameKey="name" innerRadius={43} outerRadius={65} paddingAngle={2}>{distribution.map((entry,index)=><Cell key={entry.name} fill={COLORS[index%COLORS.length]}/>)}</Pie><Tooltip formatter={value=>formatCurrency(value)}/></PieChart></ResponsiveContainer><div className="pie-legend">{distribution.map((entry,index)=><span key={entry.name}><i style={{background:COLORS[index%COLORS.length]}}/>{entry.name}<b>{formatCurrency(entry.value)}</b></span>)}</div></>:<div className="chart-empty">Add dated expenses with categories to see where money goes.</div>}</ChartCard>
        <ChartCard label={`${year} · SAVINGS AFTER RECORDED OUTFLOW`} title="Savings trend"><ResponsiveContainer width="100%" height="100%"><AreaChart data={annual.months} {...chartProps}>{axes}<Area type="monotone" dataKey="savings" name="Savings" stroke="#333" fill="#cfcfcf" fillOpacity={.5} strokeWidth={2}/></AreaChart></ResponsiveContainer></ChartCard>
        <ChartCard label={`${year} · YEARLY OVERVIEW`} title="Monthly income, expenses & debts" className="wide-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={annual.months} {...chartProps}>{axes}<Line type="monotone" dataKey="income" name="Income" stroke="#262626" strokeWidth={2}/><Line type="monotone" dataKey="expenses" name="Expenses" stroke="#888" strokeWidth={2}/><Line type="monotone" dataKey="debts" name="Debts" stroke="#c0c0c0" strokeWidth={2}/></LineChart></ResponsiveContainer></ChartCard>
      </div> : <section className="card"><div className="chart-empty">No income, debts, or expenses recorded yet. Add your first entry and the charts will appear here.</div></section>}
      <section className="card yearly-card"><div className="yearly-heading"><div><div className="eyebrow">YEARLY PERFORMANCE</div><h3>Financial year at a glance</h3></div><select aria-label="Select year" value={year} onChange={e=>setYear(Number(e.target.value))}>{Array.from({length:8},(_,i)=>currentDate.getFullYear()-5+i).map(y=><option key={y}>{y}</option>)}</select></div><div className="yearly-metrics">{[['Expected income',annual.totals.income],['Received income',annual.totals.received],['Expenses',annual.totals.expenses],['Monthly debts',annual.totals.debts],['Debt payments',annual.totals.paidDebts],['Yearly savings',annual.totals.savings],['Average income',annual.avgIncome],['Average expenses',annual.avgExpenses]].map(([label,value])=><div key={label}><span>{label}</span><b>{formatCurrency(value)}</b></div>)}</div><div className="yearly-highlights"><span>Best financial month <b>{annual.bestMonth.label} · {formatCurrency(annual.bestMonth.savings)}</b></span><span>Highest spending <b>{annual.highestSpend.label} · {formatCurrency(annual.highestSpend.expenses)}</b></span></div></section>
      <section className="card monthly-table-card"><div className="section-title"><div><div className="eyebrow">ACTUAL RECORDS · {year}</div><h3>January through December</h3></div></div><div className="monthly-table-wrap"><table className="monthly-table"><thead><tr><th>Month</th><th>Income</th><th>Received</th><th>Expenses</th><th>Debts</th><th>Savings</th></tr></thead><tbody>{annual.months.map(row=><tr key={row.month}><td>{row.label}</td><td>{formatCurrency(row.income)}</td><td>{formatCurrency(row.received)}</td><td>{formatCurrency(row.expenses)}</td><td>{formatCurrency(row.debts)}</td><td>{formatCurrency(row.savings)}</td></tr>)}</tbody></table></div></section>
    </>}
    {tab !== 'Card wallet' && <><div className="finance-range-filter"><span>Filter records by date</span><DateRangePicker startDate={range.startDate} endDate={range.endDate} onChange={setRange}/></div><div className="finance-records">{visible.map(group=><section className="card finance-list" key={group.kind}><div className="section-title"><div><div className="eyebrow">{group.name.toUpperCase()}</div><h3>{group.title} · {formatCurrency(group.amount)}</h3></div><button className="secondary-btn" onClick={()=>add(group.kind)}><Plus size={15}/>Add {group.name.toLowerCase().slice(0,-1)||group.name.toLowerCase()}</button></div>{filtered(group.rows,selectedMonth).length?filtered(group.rows,selectedMonth).map(row=><div className="finance-row" key={row.id}><span className="finance-row-icon"><group.icon size={15}/></span><div className="finance-row-info"><b>{row.title}</b><span>{row.category||group.name} · {row.date}{row.recurrence?` · ${row.recurrence}`:''}</span></div><span className={`payment-status ${row.status==='received'||row.status==='paid'?'paid':''}`}>{row.status==='received'?'Received':row.status==='paid'?'Paid':group.kind==='expenses'?'Recorded':'Expected'}</span><strong>{formatCurrency(row.amount)}</strong><button className="quiet-icon" aria-label={`Edit ${row.title}`} onClick={()=>editItem({...row,kind:group.kind})}><Plus size={15}/></button><button className="quiet-icon" aria-label={`Delete ${row.title}`} onClick={()=>remove(group.kind,row.id)}><Minus size={15}/></button></div>):<div className="chart-empty">No {group.name.toLowerCase()} recorded for this period.</div>}</section>)}</div></>}
  </>
}
