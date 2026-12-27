import { Area, AreaChart, ResponsiveContainer } from 'recharts'

export default function DashboardTrend({ data }) {
  return <ResponsiveContainer width="100%" height="78"><AreaChart data={data}><Area type="monotone" dataKey="income" stroke="#313131" strokeWidth={1.8} fill="#dedede" fillOpacity={.45}/><Area type="monotone" dataKey="expenses" stroke="#a5a5a5" strokeWidth={1.5} fill="transparent"/></AreaChart></ResponsiveContainer>
}
