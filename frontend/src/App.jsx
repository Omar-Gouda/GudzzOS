import { Suspense, lazy, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Activity, Bell, BookOpen, CalendarDays, Check, CheckCircle2, Clock3, Download, FolderKanban, Goal, LayoutDashboard, Moon, MoreHorizontal, Plus, Search, Settings, Sun, Wallet } from 'lucide-react'
const FinanceAnalytics = lazy(() => import('./components/FinanceAnalytics.jsx'))
import { monthSummary } from './lib/finance.js'
import SideDock from './components/navigations/SideDock.jsx'
import './App.css'
import './styles/refinements.css'
import './styles/ui-primitives.css'
import Dashboard from './components/Dashboard.jsx'
import Collection from './components/Collection.jsx'
import GudzzOSLogo from './components/brand/GudzzOSLogo.jsx'
import { InitialLoader, InlineLoader } from './components/ui/Loader.jsx'
import ItemModal from './components/ui/ItemModal.jsx'
import CalendarView from './components/CalendarView.jsx'
import NotificationsSettings from './components/NotificationsSettings.jsx'
import SearchOverlay from './components/SearchOverlay.jsx'
import ConfirmationDialog from './components/ui/ConfirmationDialog.jsx'

const DB_NAME = 'gudzzos-local-v1'
const sections = {
  Home: { icon: LayoutDashboard, kind: 'home', title: 'Your space', eyebrow: 'OVERVIEW' },
  Tasks: { icon: CheckCircle2, kind: 'tasks', title: 'Tasks', eyebrow: 'MAKE IT HAPPEN' },
  Calendar: { icon: CalendarDays, kind: 'events', title: 'Calendar', eyebrow: 'YOUR SCHEDULE' },
  Notes: { icon: BookOpen, kind: 'notes', title: 'Notes', eyebrow: 'THOUGHTS & IDEAS' },
  Reminders: { icon: Bell, kind: 'reminders', title: 'Reminders', eyebrow: 'DON’T FORGET' },
  Finance: { icon: Wallet, kind: 'finance', title: 'Finances', eyebrow: 'MONEY, IN PERSPECTIVE' },
  Learning: { icon: BookOpen, kind: 'courses', title: 'Learning', eyebrow: 'KEEP GROWING' },
  Goals: { icon: Goal, kind: 'goals', title: 'Goals', eyebrow: 'A LITTLE FURTHER' },
  Habits: { icon: Activity, kind: 'habits', title: 'Habits', eyebrow: 'SHOW UP DAILY' },
  Projects: { icon: FolderKanban, kind: 'projects', title: 'Projects', eyebrow: 'THINGS IN MOTION' },
  Settings: { icon: Settings, kind: 'settings', title: 'Settings', eyebrow: 'MAKE IT YOURS' },
}
const makeId = () => crypto.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => { const value=Math.random()*16|0; return (char==='x'?value:(value&0x3|0x8)).toString(16) })
const today = () => { const date=new Date(); return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}` }
const formatDate = date => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const initial = {
  tasks: [], events: [], notes: [], reminders: [], income: [], debts: [], expenses: [], courses: [], goals: [], habits: [], projects: [], wallet: [],
}
function normalizeData(value) { const data={...initial,...(value&&typeof value==='object'?value:{})};for(const kind of Object.keys(initial))if(!Array.isArray(data[kind]))data[kind]=[];return data }
function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2)
    request.onupgradeneeded = () => { const db=request.result; if(!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'key' }); if(!db.objectStoreNames.contains('operations')) db.createObjectStore('operations', { keyPath: 'operationId' }) }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
async function readData() {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const req = db.transaction('records').objectStore('records').get('workspace')
    req.onsuccess = () => resolve(normalizeData(req.result?.value))
    req.onerror = () => reject(req.error)
  })
}
async function writeData(value) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite')
    tx.objectStore('records').put({ key: 'workspace', value: normalizeData(value) })
    tx.oncomplete = resolve
    tx.onerror = () => reject(tx.error)
  })
}
async function queueDiff(previous, next) {
  const db=await openDb();const tx=db.transaction('operations','readwrite');const store=tx.objectStore('operations');const request=store.getAll()
  request.onsuccess=()=>{const existing=request.result;const byRecord=new Map();for(const operation of existing){const key=`${operation.kind}:${operation.id}`;byRecord.set(key,[...(byRecord.get(key)||[]),operation])}
    const put=(kind,id,action,record,old)=>{const key=`${kind}:${id}`;const pending=byRecord.get(key)||[];const baseUpdatedAt=pending.length?pending[0].baseUpdatedAt:(old?.updatedAt??null);pending.forEach(op=>store.delete(op.operationId));if(action==='delete'&&pending.some(op=>op.action==='upsert'&&op.baseUpdatedAt===null))return;store.put({operationId:makeId(),action,kind,id,baseUpdatedAt,record})}
    for(const kind of Object.keys(next)){const before=new Map((previous[kind]||[]).map(row=>[row.id,row]));const after=new Map((next[kind]||[]).map(row=>[row.id,row]));for(const [id,row] of after){const old=before.get(id);if(!old||JSON.stringify(old)!==JSON.stringify(row))put(kind,id,'upsert',row,old)}for(const [id,row] of before)if(!after.has(id))put(kind,id,'delete',undefined,row)}
  }
  await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Operation queue update was aborted'))})
}
async function getQueuedOperations(){const db=await openDb();return new Promise((resolve,reject)=>{const req=db.transaction('operations').objectStore('operations').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
async function clearQueuedOperations(ids){if(!ids.length)return;const db=await openDb();const tx=db.transaction('operations','readwrite');const store=tx.objectStore('operations');ids.forEach(id=>store.delete(id));await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)})}
function App() {
  const [data, setData] = useState(initial)
  const [ready, setReady] = useState(false)
  const [page, setPage] = useState(() => { const requested = new URLSearchParams(location.search).get('page'); return sections[requested] ? requested : 'Home' })
  const [modal, setModal] = useState(false)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [edit, setEdit] = useState(null)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [filter, setFilter] = useState('All')
  const [dark, setDark] = useState(false)
  const [sync, setSync] = useState('Local changes saved')
  const [online, setOnline] = useState(navigator.onLine)
  const [user, setUser] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [pendingCount, setPendingCount] = useState(0)
  const [toast, setToast] = useState('')
  const [moreOpen, setMoreOpen] = useState(false)
  const lastDataRef = useRef(null)
  const latestDataRef = useRef(initial)
  const persistChainRef = useRef(Promise.resolve())
  const syncingRef = useRef(false)
  const apiBase = import.meta.env.VITE_API_URL || ''
  const config = sections[page]

  const syncWithServer = useCallback(async () => {
    if(syncingRef.current||!navigator.onLine||!user)return
    syncingRef.current=true;setSync('Synchronizing…')
    try {
      const queued=await getQueuedOperations();const serverWins=new Set()
      for(let offset=0;offset<queued.length;offset+=500){const batch=queued.slice(offset,offset+500);const response=await fetch(`${apiBase}/api/sync`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({operations:batch})});if(!response.ok)throw new Error(`Sync request failed (${response.status})`);const result=await response.json();result.conflicts.forEach(conflict=>serverWins.add(conflict.id));await clearQueuedOperations([...result.applied,...result.duplicates,...result.conflicts.map(conflict=>conflict.operationId)])}
      let response=await fetch(`${apiBase}/api/sync`,{credentials:'include'});if(!response.ok)throw new Error(`Sync download failed (${response.status})`);let remote=await response.json();const remoteVersions=new Map(remote.records.map(row=>[row.id,row]));const localSnapshot=latestDataRef.current||initial;const toUpload=[]
      for(const kind of Object.keys(localSnapshot)){for(const record of localSnapshot[kind]||[]){const serverRecord=remoteVersions.get(record.id);if(serverWins.has(record.id))continue;if(!serverRecord){toUpload.push({operationId:makeId(),action:'upsert',kind,id:record.id,baseUpdatedAt:null,record});continue}if(Number(record.updatedAt||0)>Number(serverRecord.updatedAt||0)){toUpload.push({operationId:makeId(),action:'upsert',kind,id:record.id,baseUpdatedAt:serverRecord.updatedAt,record})}}}
      if(toUpload.length){for(let offset=0;offset<toUpload.length;offset+=500){const upload=await fetch(`${apiBase}/api/sync`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({operations:toUpload.slice(offset,offset+500)})});if(!upload.ok)throw new Error(`Initial local import failed (${upload.status})`);const uploadResult=await upload.json();if(uploadResult.conflicts.length)setToast(`${uploadResult.conflicts.length} record conflict(s); server copy kept`)}response=await fetch(`${apiBase}/api/sync`,{credentials:'include'});if(!response.ok)throw new Error(`Sync download failed (${response.status})`);remote=await response.json()}
      const remoteData={...initial};for(const row of remote.records){if(row.deletedAt){remoteData[row.kind]=remoteData[row.kind].filter(item=>item.id!==row.id);continue}const {kind,...record}=row;remoteData[kind].push({...record,time:record.details?.time||''})}
      const left=await getQueuedOperations();for(const operation of left){if(operation.action==='delete')remoteData[operation.kind]=remoteData[operation.kind].filter(row=>row.id!==operation.id);else remoteData[operation.kind]=[operation.record,...remoteData[operation.kind].filter(row=>row.id!==operation.id)]}
      lastDataRef.current=remoteData;latestDataRef.current=remoteData;setData(remoteData);await writeData(remoteData);setPendingCount(left.length);const serverIds=new Set(remote.records.filter(row=>!row.deletedAt).map(row=>row.id));const localIds=new Set(Object.values(remoteData).flat().map(row=>row.id));const countsMatch=serverIds.size===localIds.size&&[...serverIds].every(id=>localIds.has(id));if(left.length)setSync('Pending changes');else if(countsMatch)setSync(`Synced · ${serverIds.size} records verified`);else{setSync('Sync verification failed');setToast('Server and local record counts differ; check the workspace before relying on sync')}
    }catch(error){setSync(navigator.onLine?'Sync failed · local data is safe':'Offline · changes saved locally');setToast(error.message==='Failed to fetch'?'Server unavailable; saved locally':error.message)}finally{syncingRef.current=false}
  }, [apiBase, user])
  useEffect(() => { readData().then(value=>{lastDataRef.current=value;setData(value)}).catch(() => setToast('Could not open local database')).finally(() => setReady(true)) }, [])
  useEffect(()=>{latestDataRef.current=data},[data])
  useEffect(() => {if(!ready)return;const onlineHandler=()=>setOnline(true);const offlineHandler=()=>setOnline(false);addEventListener('online',onlineHandler);addEventListener('offline',offlineHandler);return()=>{removeEventListener('online',onlineHandler);removeEventListener('offline',offlineHandler)}},[ready])
  useEffect(() => {if(!ready)return;getQueuedOperations().then(rows=>setPendingCount(rows.length)).catch(()=>{});if(!online){queueMicrotask(()=>setSync('Offline · changes saved locally'));return}if(user)queueMicrotask(()=>syncWithServer())},[ready,online,user,syncWithServer])
  useEffect(() => {if(!ready)return;persistChainRef.current=persistChainRef.current.catch(()=>{}).then(async()=>{const previous=lastDataRef.current;if(previous&&previous!==data)await queueDiff(previous,data);await writeData(data);lastDataRef.current=data;const operations=await getQueuedOperations();setPendingCount(operations.length);if(user&&online)await syncWithServer();else setSync(online?'Local changes saved':'Offline · changes saved locally')}).catch(()=>setSync('Local save failed'))},[data,ready,online,user,syncWithServer])
  useEffect(()=>{if(!ready)return;fetch(`${apiBase}/api/auth/me`,{credentials:'include'}).then(response=>response.ok?response.json():null).then(result=>{if(result?.user)setUser(result.user)}).catch(()=>{}).finally(()=>setAuthReady(true))},[apiBase,ready])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2600); return () => clearTimeout(t) }, [toast])
  useEffect(() => { let timer; const reveal = () => { document.documentElement.classList.add('scrolling'); clearTimeout(timer); timer = setTimeout(() => document.documentElement.classList.remove('scrolling'), 750) }; addEventListener('scroll', reveal, { passive: true, capture: true }); return () => { removeEventListener('scroll', reveal, true); clearTimeout(timer); document.documentElement.classList.remove('scrolling') } }, [])
  useEffect(() => { const shortcut = event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen(true) } }; addEventListener('keydown', shortcut); return () => removeEventListener('keydown', shortcut) }, [])
  // Translate notification deep links after the local record set is available.
  useEffect(() => {
    if (!ready) return
    const params = new URLSearchParams(location.search)
    const recordId = params.get('recordId')
    if (!recordId) return
    let found = false
    for (const [kind, rows] of Object.entries(data)) {
      const item = rows.find(row => row.id === recordId)
      if (!item) continue
      const destination = { events: 'Calendar', reminders: 'Reminders', tasks: 'Tasks' }[kind]
      if (destination) startTransition(() => { setPage(destination); setEdit({ kind, item }); setModal(true) })
      found = true
      break
    }
    if (found) { params.delete('recordId'); const queryString = params.toString(); history.replaceState(null, '', `${location.pathname}${queryString ? `?${queryString}` : ''}${location.hash}`) }
  }, [data, ready])

  async function signIn(email,password,create=false){const response=await fetch(`${apiBase}/api/auth/${create?'register':'login'}`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});const result=await response.json();if(!response.ok)throw new Error(result.error||'Sign-in failed');setUser(result.user);setToast(create?'Account created':'Signed in');return result.user}
  async function signOut(){await fetch(`${apiBase}/api/auth/logout`,{method:'POST',credentials:'include'});setUser(null);setSync(online?'Local changes saved':'Offline · changes saved locally')}
  async function mergeLocalToServer(){if(!user)return;setSync('Preparing local import…');const response=await fetch(`${apiBase}/api/sync`,{credentials:'include'});if(!response.ok)throw new Error('Could not read server workspace');const remote=await response.json();const serverById=new Map(remote.records.filter(row=>!row.deletedAt).map(row=>[row.id,row]));const db=await openDb();const tx=db.transaction('operations','readwrite');const store=tx.objectStore('operations');for(const kind of Object.keys(data)){for(const row of data[kind]){const saved=serverById.get(row.id);if(!saved||Number(row.updatedAt||0)>Number(saved.updatedAt||0)){store.put({operationId:makeId(),action:'upsert',kind,id:row.id,baseUpdatedAt:saved?.updatedAt??null,record:row})}}}await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});await syncWithServer()}
  const addItem = (kind, item, id) => {
    setData(prev => ({ ...prev, [kind]: id ? prev[kind].map(row => row.id === id ? { ...row, ...item, updatedAt: Date.now() } : row) : [{ ...item, id: makeId(), createdAt: Date.now(), updatedAt: Date.now() }, ...prev[kind]] }))
    setModal(false); setEdit(null); setToast(id ? 'Changes saved' : 'Added to your space')
  }
  const removeItem = (kind, id) => { setData(prev => ({ ...prev, [kind]: prev[kind].filter(row => row.id !== id) })); setToast('Removed') }
  const confirmPendingDelete = () => { if (!pendingDelete) return; removeItem(pendingDelete.kind, pendingDelete.item.id); setPendingDelete(null); setModal(false); setEdit(null) }
  const rescheduleItem = (item, kind, date) => { setData(prev => ({ ...prev, [kind]: prev[kind].map(row => row.id === item.id ? { ...row, date, updatedAt: Date.now() } : row) })); setToast(`Moved to ${formatDate(date)}`) }
  const toggleTask = id => setData(prev => ({ ...prev, tasks: prev.tasks.map(t => t.id === id ? { ...t, done: !t.done, updatedAt: Date.now() } : t) }))
  const startAdd = (kind = config.kind, initialValues = {}) => { setEdit({ kind, initialValues }); setModal(true) }
  const allTasks = data.tasks || []
  const doneCount = allTasks.filter(t => t.done).length
  const thisMonth = today().slice(0, 7)
  const monthlySummary = monthSummary(data, thisMonth)
  const income = monthlySummary.expectedIncome
  const debts = monthlySummary.monthlyDebts
  const expenses = monthlySummary.dailyExpenses
  const chartData = useMemo(() => { const keys = [...Array(6)].map((_, i) => { const d = new Date(); d.setMonth(d.getMonth() - 5 + i); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` }); return keys.map(k => ({ month: new Date(`${k}-02`).toLocaleDateString(undefined, { month: 'short' }), income: data.income.filter(x => (x.date || '').startsWith(k)).reduce((s, x) => s + Number(x.amount || 0), 0), expenses: data.expenses.filter(x => (x.date || '').startsWith(k)).reduce((s, x) => s + Number(x.amount || 0), 0) })) }, [data.income, data.expenses])
  const todayTasks = allTasks.filter(t => !t.done && (!t.date || t.date <= today())).slice(0, 5)
  const upcoming = [...data.events, ...data.reminders].filter(x => x.date >= today()).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4)

  if (!ready) return <div className={`shell ${dark ? 'dark' : ''}`}><InitialLoader/></div>
  return <div className={`shell ${dark ? 'dark' : ''}`}>
    <SideDock page={page} onNavigate={name=>{setPage(name);setFilter('All')}} taskCount={allTasks.filter(t=>!t.done).length}/>
    <main className="main">
      <header className="topbar"><div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><b>{page}</b></div><div className="top-actions"><span className={`top-sync ${online?'online':'offline'}`} title={sync}><i/>{sync}</span><button className="icon-btn search-action" aria-label="Search workspace" title="Search workspace · Ctrl+K" onClick={()=>setSearchOpen(true)}><Search size={16}/></button><button className="icon-btn" title="Theme" onClick={() => setDark(!dark)}>{dark ? <Sun size={17}/> : <Moon size={17}/>}</button><GudzzOSLogo compact animated className="header-logo"/></div></header>
      <div className="page-wrap"><AnimatePresence mode="wait"><motion.div key={page} initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }} transition={{ duration: .18 }}>
        <div className="page-heading"><div><div className="eyebrow">{config.eyebrow}</div><h1>{page === 'Home' ? <span className="hand-headline">A good day starts here.</span> : config.title}</h1><p>{page === 'Home' ? new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : subtitle(page)}</p></div>{page !== 'Settings' && <button className="primary-btn" onClick={() => startAdd()}><Plus size={16}/>{page === 'Home' ? 'Quick add' : `New ${singular(page)}`}</button>}</div>
        {!ready ? <div className="loading"><span className="loader"/>Opening your space…</div> : page === 'Home' ? <Dashboard data={data} todayTasks={todayTasks} doneCount={doneCount} upcoming={upcoming} income={income} debts={debts} expenses={expenses} available={monthlySummary.available} chartData={chartData} add={startAdd} toggleTask={toggleTask} navigate={setPage}/>
          : page === 'Calendar' ? <CalendarView data={data} add={startAdd} editItem={(item, kind) => { setEdit({ kind, item }); setModal(true) }} removeItem={removeItem} toggleTask={toggleTask} reschedule={rescheduleItem}/>
          : page === 'Finance' ? <Suspense fallback={<InlineLoader label="Loading finance"/>}><FinanceAnalytics data={data} add={startAdd} remove={removeItem} editItem={item => { setEdit({ kind: item.kind, item }); setModal(true) }}/></Suspense>
          : page === 'Settings' ? <SettingsPage dark={dark} setDark={setDark} data={data} setToast={setToast} user={user} authReady={authReady} online={online} sync={sync} pendingCount={pendingCount} onSignIn={signIn} onSignOut={signOut} onMerge={mergeLocalToServer}/>
          : <Collection page={page} data={data} query={query} filter={filter} setFilter={setFilter} add={startAdd} remove={removeItem} editItem={item => { setEdit({ kind: config.kind, item }); setModal(true) }} toggleTask={toggleTask}/>}
      </motion.div></AnimatePresence></div>
    </main>
    {moreOpen && <div className="mobile-more">{['Reminders','Finance','Learning','Goals','Habits','Projects','Settings'].map(name=>{const Icon=sections[name].icon;return <button key={name} onClick={()=>{setPage(name);setMoreOpen(false)}}><Icon size={16}/>{name}</button>})}</div>}
    {searchOpen && <SearchOverlay data={data} query={query} setQuery={setQuery} onClose={()=>setSearchOpen(false)} onSelect={item=>{setPage(item.page);setEdit({kind:item.kind,item});setModal(true);setSearchOpen(false);setQuery('')}}/>}
    <nav className="mobile-nav">{['Home', 'Tasks', 'Calendar', 'Notes', 'More'].map(name => { const Icon = name === 'More' ? MoreHorizontal : sections[name].icon; return <button key={name} className={page === name || (name === 'More' && !['Home','Tasks','Calendar','Notes'].includes(page)) ? 'active' : ''} onClick={() => name === 'More' ? setMoreOpen(v=>!v) : (setPage(name),setMoreOpen(false))}><Icon size={19}/><span>{name}</span></button> })}</nav>
    <AnimatePresence>{modal && <ItemModal key={`${edit?.kind}-${edit?.item?.id || 'new'}`} kind={edit?.kind || config.kind} item={edit?.item} initialValues={edit?.initialValues} onClose={() => { setModal(false); setEdit(null) }} onDelete={(kind,item)=>setPendingDelete({kind,item})} onSave={(item) => addItem(edit?.kind || config.kind, item, edit?.item?.id)}/>}</AnimatePresence>
    {pendingDelete && <ConfirmationDialog title={`Delete “${pendingDelete.item.title}”?`} onCancel={()=>setPendingDelete(null)} onConfirm={confirmPendingDelete}/>}
    <AnimatePresence>{toast && <motion.div className="toast" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}><Check size={15}/>{toast}</motion.div>}</AnimatePresence>
  </div>
}
function subtitle(page) { return ({ Tasks: 'One thing at a time.', Calendar: 'Make room for what matters.', Notes: 'A home for your thoughts.', Reminders: 'The little things, remembered.', Finance: 'A clearer view of your money.', Learning: 'Curiosity looks good on you.', Goals: 'Progress over perfection.', Habits: 'Small steps, repeated.', Projects: 'Keep the moving parts together.' })[page] }
function singular(page) { return ({ Tasks: 'task', Calendar: 'event', Notes: 'note', Reminders: 'reminder', Finance: 'entry', Learning: 'course', Goals: 'goal', Habits: 'habit', Projects: 'project' })[page] }
function SettingsPage({ dark, setDark, data, setToast, user, authReady, online, sync, pendingCount, onSignIn, onSignOut, onMerge }) {
  const [backupStatus, setBackupStatus] = useState('')
  const exportData = async () => { setBackupStatus('Preparing backup…'); await new Promise(resolve => requestAnimationFrame(resolve)); const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `gudzzos-backup-${today()}.json`; a.click(); URL.revokeObjectURL(url); setBackupStatus('Backup downloaded.'); setToast('Backup downloaded') }
  const importData = e => { const file = e.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onprogress = event => { if (event.lengthComputable) setBackupStatus(`Reading backup · ${Math.round(event.loaded / event.total * 100)}%`) }; reader.onload = async () => { setBackupStatus('Validating and restoring backup…'); try { const parsed = JSON.parse(reader.result); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error(); for (const key of Object.keys(initial)) if (parsed[key] !== undefined && !Array.isArray(parsed[key])) throw Error(); await writeData(normalizeData(parsed)); setBackupStatus('Restore complete. Reloading…'); location.reload() } catch { setBackupStatus('Restore failed. Current data was kept.'); setToast('That backup file could not be read') } }; reader.readAsText(file) }
  return <div className="settings-layout"><section className="card settings-card"><div className="settings-section-title"><span className="settings-icon"><Sun size={17}/></span><div><h3>Appearance</h3><p>Choose a comfortable look for your workspace.</p></div></div><label className="setting-line"><div><b>Dark mode</b><span>Use a darker palette in low light.</span></div><input type="checkbox" checked={dark} onChange={e=>setDark(e.target.checked)}/></label><div className="setting-line"><div><b>Motion</b><span>Your system’s reduced motion preference is respected.</span></div><span className="setting-value">Automatic</span></div></section><section className="card settings-card"><div className="settings-section-title"><span className="settings-icon"><Download size={17}/></span><div><h3>Your data</h3><p>Everything is stored on this device in IndexedDB.</p></div></div><div className="setting-line"><div><b>Export backup</b><span>Download a JSON copy of your GudzzOS data.</span></div><button className="secondary-btn" onClick={exportData}><Download size={15}/>Export</button></div><div className="setting-line"><div><b>Restore backup</b><span>Replace this device’s data with a backup file.</span></div><label className="secondary-btn file-btn">Choose file<input type="file" accept="application/json" onChange={importData}/></label></div><div className="setting-line"><div><b>Workspace records</b><span>Tasks, events, money and more.</span></div><span className="setting-value">{Object.values(data).reduce((sum,arr)=>sum+(arr?.length||0),0)} items</span></div><p className="backup-state" role="status">{backupStatus}</p></section><NotificationsSettings user={user}/><ServerAccount user={user} authReady={authReady} online={online} sync={sync} pendingCount={pendingCount} onSignIn={onSignIn} onSignOut={onSignOut} onMerge={onMerge}/></div>
}
function ServerAccount({user,authReady,online,sync,pendingCount,onSignIn,onSignOut,onMerge}){
  const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [create,setCreate]=useState(false);const [error,setError]=useState('');const [busy,setBusy]=useState(false);const [syncBusy,setSyncBusy]=useState(false)
  async function syncNow(){setSyncBusy(true);setError('');try{await onMerge()}catch(err){setError(err.message)}finally{setSyncBusy(false)}}
  async function submit(event){event.preventDefault();setBusy(true);setError('');try{await onSignIn(email,password,create);setPassword('')}catch(err){setError(err.message)}finally{setBusy(false)}}
  return <section className="card settings-card"><div className="settings-section-title"><span className="settings-icon"><Activity size={17}/></span><div><h3>Self-hosted sync & account</h3><p>PostgreSQL is authoritative when your GudzzOS API is available.</p></div></div>{!online?<div className="notice-box"><span className="notice-mark"><Clock3 size={16}/></span><p><b>Offline.</b> Local changes remain in IndexedDB and wait for the connection to return.</p></div>:!authReady?<div className="notice-box"><span className="notice-mark"><Clock3 size={16}/></span><p>Checking your local GudzzOS server session…</p></div>:user?<><div className="account-row"><div><b>{user.email}</b><span>Signed in · {pendingCount} pending local changes</span></div><span className="server-sync-label">{sync}</span></div><div className="account-actions"><button className="secondary-btn" disabled={syncBusy||!online} onClick={syncNow}>{syncBusy?'Synchronizing?':'Sync now'}</button><button className="secondary-btn" onClick={onSignOut}>Sign out</button></div></>:<><div className="notice-box"><span className="notice-mark"><Clock3 size={16}/></span><p><b>Local data remains available.</b> Sign in to a running self-hosted GudzzOS API. On first sync, local records are uploaded additively; the server version wins if the same record was changed on another device.</p></div><form className="account-form" onSubmit={submit}><label className="form-field"><span>Email</span><input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><label className="form-field"><span>Password · at least 12 characters</span><input type="password" minLength="12" required autoComplete={create?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/></label>{error&&<p className="account-error">{error}</p>}<div className="account-actions"><button className="primary-btn" disabled={busy||!online}>{busy?'Connecting…':create?'Create account':'Sign in'}</button><button type="button" className="link-btn" onClick={()=>{setCreate(!create);setError('')}}>{create?'I already have an account':'Create an account'}</button></div></form></>}</section>
}
export default App
