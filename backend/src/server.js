import 'dotenv/config'
import express from 'express'
import session from 'express-session'
import connectPgSimple from 'connect-pg-simple'
import helmet from 'helmet'
import cors from 'cors'
import bcrypt from 'bcryptjs'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { sendNotification, setVapidDetails } from 'web-push'
import { isSafeWalletMetadata } from './security/wallet-metadata.js'
import { dispatchDueNotifications } from './notifications/dispatcher.js'
import { pushSubscriptionSchema } from './notifications/subscription-schema.js'
import { resolve } from 'node:path'
import { pool } from './db.js'

const app = express()
const PgStore = connectPgSimple(session)
const port = Number(process.env.PORT || 3001)
const allowedOrigins = new Set((process.env.FRONTEND_ORIGIN || 'http://localhost:5173').split(',').map(value => value.trim()).filter(Boolean))
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must have at least 32 characters')
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1)
// A Secure cookie is silently dropped by express-session on plain HTTP, which
// made login appear to succeed while every sync request returned 401.
// Default to Secure only when production runs behind the HTTPS proxy
// (TRUST_PROXY=true, e.g. Cloudflare Tunnel); override with COOKIE_SECURE.
const cookieSecure = process.env.COOKIE_SECURE !== undefined
  ? process.env.COOKIE_SECURE === 'true'
  : process.env.NODE_ENV === 'production' && process.env.TRUST_PROXY === 'true'
app.disable('x-powered-by')
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))
app.use(cors({ origin(origin, callback) { if (!origin || allowedOrigins.has(origin)) callback(null, true); else callback(new Error('Origin is not allowed')) }, credentials: true }))
app.use(express.json({ limit: '1mb' }))
app.use(session({ name: 'gudzzos.sid', secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false,
  store: new PgStore({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
  cookie: { httpOnly: true, sameSite: 'strict', secure: cookieSecure, maxAge: 7 * 24 * 60 * 60 * 1000 } }))

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false })
const kinds = ['tasks','events','notes','reminders','income','debts','expenses','budgets','savings','courses','goals','habits','projects','wallet']
const authBody = z.object({ email: z.string().email().max(254).transform(value => value.toLowerCase()), password: z.string().min(12).max(200) })
const workspaceRecord = z.object({ id: z.string().uuid(), kind: z.enum(kinds), title: z.string().trim().min(1).max(240), description: z.string().max(20_000).default(''), category: z.string().max(120).default(''), amount: z.number().nonnegative().max(999_999_999_999).optional(), date: z.string().date().optional().or(z.literal('')), recurrence: z.string().max(40).optional(), status: z.string().max(40).default(''), progress: z.number().int().min(0).max(100).optional(), priority: z.string().max(20).optional(), done: z.boolean().default(false), createdAt: z.number().optional(), updatedAt: z.number().optional(), time: z.string().max(20).optional(), details: z.record(z.string(), z.unknown()).optional() }).superRefine((record, context) => { if (record.kind === 'wallet' && !isSafeWalletMetadata(record.details || {})) context.addIssue({ code: 'custom', path: ['details'], message: 'Wallet records accept metadata only: holderName, lastFour, expiryMonth, expiryYear, billingLabel' }) })
const syncOperation = z.object({ operationId: z.string().uuid(), action: z.enum(['upsert','delete']), kind: z.enum(kinds), id: z.string().uuid(), baseUpdatedAt: z.number().nullable(), record: workspaceRecord.optional() }).refine(value => value.action === 'delete' || Boolean(value.record), 'Upsert operation requires a record')

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'authentication_required' })
  next()
}
const authRoutes = express.Router()
authRoutes.post('/register', authLimiter, async (req, res, next) => {
  try {
    if (process.env.ALLOW_REGISTRATION !== 'true') return res.status(403).json({ error: 'registration_closed' })
    const body = authBody.parse(req.body)
    const hash = await bcrypt.hash(body.password, 12)
    const client = await pool.connect()
    let result
    try {
      await client.query('BEGIN')
      await client.query('SELECT pg_advisory_xact_lock(841739201)')
      const count = await client.query('SELECT count(*)::int AS count FROM users')
      if (count.rows[0].count > 0) { await client.query('ROLLBACK'); return res.status(403).json({ error: 'registration_closed' }) }
      result = await client.query('INSERT INTO users(email,password_hash) VALUES($1,$2) ON CONFLICT(email) DO NOTHING RETURNING id,email', [body.email, hash])
      await client.query('COMMIT')
    } catch(error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
    if (!result.rowCount) return res.status(409).json({ error: 'account_exists' })
    req.session.userId = result.rows[0].id
    res.status(201).json({ user: result.rows[0] })
  } catch (error) { next(error) }
})
authRoutes.post('/login', authLimiter, async (req, res, next) => {
  try {
    const body = authBody.parse(req.body)
    const result = await pool.query('SELECT id,email,password_hash FROM users WHERE email=$1', [body.email])
    const user = result.rows[0]
    if (!user || !await bcrypt.compare(body.password, user.password_hash)) return res.status(401).json({ error: 'invalid_credentials' })
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()))
    req.session.userId = user.id
    res.json({ user: { id: user.id, email: user.email } })
  } catch (error) { next(error) }
})
authRoutes.get('/me', requireAuth, async (req, res) => {
  const result = await pool.query('SELECT id,email FROM users WHERE id=$1', [req.session.userId])
  if (!result.rowCount) return res.status(401).json({ error: 'authentication_required' })
  res.json({ user: result.rows[0] })
})
authRoutes.post('/logout', requireAuth, (req, res, next) => req.session.destroy(error => error ? next(error) : res.clearCookie('gudzzos.sid', { httpOnly: true, sameSite: 'strict', secure: cookieSecure }).status(204).end()))
app.use('/api/auth', authRoutes)

const pushPublicKey = process.env.VAPID_PUBLIC_KEY || ''
if (pushPublicKey && process.env.VAPID_PRIVATE_KEY) setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.invalid', pushPublicKey, process.env.VAPID_PRIVATE_KEY)
app.get('/api/notifications/config', requireAuth, (_req, res) => res.json({ publicKey: pushPublicKey }))
app.get('/api/notifications/preferences', requireAuth, async (req, res, next) => {
  try { const result = await pool.query('SELECT tasks,events,reminders FROM notification_preferences WHERE user_id=$1', [req.session.userId]); res.json(result.rows[0] || { tasks: true, events: true, reminders: true }) } catch (error) { next(error) }
})
app.put('/api/notifications/preferences', requireAuth, async (req, res, next) => {
  const parsed = z.object({ tasks: z.boolean(), events: z.boolean(), reminders: z.boolean() }).strict().safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_preferences' })
  try { const { tasks, events, reminders } = parsed.data; await pool.query(`INSERT INTO notification_preferences(user_id,tasks,events,reminders) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET tasks=EXCLUDED.tasks,events=EXCLUDED.events,reminders=EXCLUDED.reminders,updated_at=now()`, [req.session.userId,tasks,events,reminders]); res.json(parsed.data) } catch (error) { next(error) }
})
app.post('/api/notifications/subscriptions', requireAuth, async (req, res, next) => {
  if (!pushPublicKey || !process.env.VAPID_PRIVATE_KEY) return res.status(503).json({ error: 'push_not_configured' })
  const parsed = pushSubscriptionSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_subscription' })
  try { await pool.query('INSERT INTO push_subscriptions(user_id,endpoint,subscription) VALUES($1,$2,$3) ON CONFLICT(user_id,endpoint) DO UPDATE SET subscription=EXCLUDED.subscription', [req.session.userId,parsed.data.endpoint,parsed.data]); res.status(204).end() } catch (error) { next(error) }
})
const notificationTestLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false })
app.post('/api/notifications/test', requireAuth, notificationTestLimiter, async (req, res, next) => {
  if (!pushPublicKey || !process.env.VAPID_PRIVATE_KEY) return res.status(503).json({ error: 'push_not_configured' })
  try {
    const result = await pool.query('SELECT id,subscription FROM push_subscriptions WHERE user_id=$1', [req.session.userId])
    if (!result.rowCount) return res.status(409).json({ error: 'no_subscriptions' })
    const payload = JSON.stringify({ title: 'GudzzOS test notification', body: 'The server accepted a push request for this device.', url: '/?page=Settings', tag: `gudzzos-test-${Date.now()}` })
    const outcomes = await Promise.all(result.rows.map(async row => {
      try { await sendNotification(row.subscription, payload); return true }
      catch (error) { if (error.statusCode === 404 || error.statusCode === 410) await pool.query('DELETE FROM push_subscriptions WHERE id=$1 AND user_id=$2', [row.id, req.session.userId]); return false }
    }))
    const accepted = outcomes.filter(Boolean).length
    console.info(JSON.stringify({ component: 'web_push', event: 'test_send_complete', attempted: outcomes.length, accepted, rejected: outcomes.length - accepted }))
    res.status(accepted ? 200 : 502).json({ attempted: outcomes.length, accepted, rejected: outcomes.length - accepted })
  } catch (error) { next(error) }
})
app.delete('/api/notifications/subscriptions', requireAuth, async (req, res, next) => {
  const parsed = z.object({ endpoint: z.string().url().max(2048) }).strict().safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_subscription' })
  try { await pool.query('DELETE FROM push_subscriptions WHERE user_id=$1 AND endpoint=$2', [req.session.userId,parsed.data.endpoint]); res.status(204).end() } catch (error) { next(error) }
})

app.get('/api/health', async (_req, res, next) => {
  try { await pool.query('SELECT 1'); res.json({ status: 'online', database: 'connected' }) }
  catch (error) { next(error) }
})

app.get('/api/sync', requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(`SELECT id,kind,title,description,category,amount,record_date,recurrence,status,progress,priority,is_done,details,client_updated_at,created_at,updated_at,deleted_at
      FROM workspace_records WHERE user_id=$1 ORDER BY updated_at`, [req.session.userId])
    res.json({ records: result.rows.map(row => ({ id: row.id, kind: row.kind, title: row.title, description: row.description, category: row.category, amount: row.amount === null ? undefined : Number(row.amount), date: String(row.record_date || '').slice(0,10), recurrence: row.recurrence || '', status: row.status, progress: row.progress ?? undefined, priority: row.priority || undefined, done: row.is_done, details: row.details, createdAt: new Date(row.created_at).getTime(), updatedAt: new Date(row.client_updated_at).getTime(), deletedAt: row.deleted_at ? new Date(row.deleted_at).getTime() : null })) })
  } catch (error) { next(error) }
})

if (process.env.NODE_ENV === 'production') {
  const frontendDist = resolve(process.cwd(), '../frontend/dist')
  app.use(express.static(frontendDist, { index: false, maxAge: '1h' }))
  app.get(/.*/, (req, res, next) => req.path.startsWith('/api/') ? next() : res.sendFile(resolve(frontendDist, 'index.html')))
}

app.post('/api/sync', requireAuth, async (req, res, next) => {
  const parsed = z.object({ operations: z.array(syncOperation).max(500) }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_sync_batch', issues: parsed.error.issues })
  const client = await pool.connect()
  const applied = []
  const duplicates = []
  const conflicts = []
  try {
    await client.query('BEGIN')
    for (const operation of parsed.data.operations) {
      const claimed = await client.query('INSERT INTO applied_sync_operations(user_id,operation_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING operation_id', [req.session.userId, operation.operationId])
      if (!claimed.rowCount) { duplicates.push(operation.operationId); continue }
      const found = await client.query('SELECT client_updated_at FROM workspace_records WHERE id=$1 AND user_id=$2 FOR UPDATE', [operation.id, req.session.userId])
      const existing = found.rows[0]
      const base = operation.baseUpdatedAt === null ? null : Number(operation.baseUpdatedAt)
      const serverVersion = existing ? new Date(existing.client_updated_at).getTime() : null
      if ((existing && base !== serverVersion) || (!existing && base !== null)) {
        await client.query('DELETE FROM applied_sync_operations WHERE user_id=$1 AND operation_id=$2', [req.session.userId, operation.operationId])
        conflicts.push({ operationId: operation.operationId, id: operation.id, kind: operation.kind, serverUpdatedAt: serverVersion })
        continue
      }
      if (operation.action === 'delete') {
        if (existing) await client.query('UPDATE workspace_records SET deleted_at=now(),updated_at=now(),client_updated_at=now() WHERE id=$1 AND user_id=$2', [operation.id, req.session.userId])
        await client.query('DELETE FROM notification_jobs WHERE user_id=$1 AND record_id=$2 AND sent_at IS NULL', [req.session.userId,operation.id])
      } else {
        const row = workspaceRecord.parse(operation.record)
        if (row.id !== operation.id || row.kind !== operation.kind) throw new Error('Operation and record identity mismatch')
        const clientUpdatedAt = new Date(row.updatedAt || Date.now())
        await client.query(`INSERT INTO workspace_records(id,user_id,kind,title,description,category,amount,record_date,recurrence,status,progress,priority,is_done,details,client_updated_at,created_at,updated_at,deleted_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,NULLIF($8,'')::date,$9,$10,$11,$12,$13,$14,$15,to_timestamp($16/1000.0),now(),NULL)
          ON CONFLICT(id) DO UPDATE SET kind=EXCLUDED.kind,title=EXCLUDED.title,description=EXCLUDED.description,category=EXCLUDED.category,amount=EXCLUDED.amount,record_date=EXCLUDED.record_date,recurrence=EXCLUDED.recurrence,status=EXCLUDED.status,progress=EXCLUDED.progress,priority=EXCLUDED.priority,is_done=EXCLUDED.is_done,details=EXCLUDED.details,client_updated_at=EXCLUDED.client_updated_at,updated_at=now(),deleted_at=NULL
          WHERE workspace_records.user_id=EXCLUDED.user_id`, [row.id, req.session.userId, row.kind, row.title, row.description, row.category, row.amount ?? null, row.date || '', row.recurrence || null, row.status, row.progress ?? null, row.priority || null, row.done, row.details || { time: row.time || '' }, clientUpdatedAt, row.createdAt || Date.now()])
        await client.query('DELETE FROM notification_jobs WHERE user_id=$1 AND record_id=$2 AND sent_at IS NULL', [req.session.userId,row.id])
        const notificationAt = Number(row.details?.notificationAt)
        if (['tasks','events','reminders'].includes(row.kind) && !row.done && Number.isFinite(notificationAt) && notificationAt > Date.now()) await client.query('INSERT INTO notification_jobs(user_id,record_id,kind,title,scheduled_at) VALUES($1,$2,$3,$4,to_timestamp($5/1000.0)) ON CONFLICT DO NOTHING', [req.session.userId,row.id,row.kind,row.title,notificationAt])
      }
      applied.push(operation.operationId)
    }
    await client.query('COMMIT')
    res.json({ applied, duplicates, conflicts, serverTime: Date.now() })
  } catch (error) { await client.query('ROLLBACK'); next(error) }
  finally { client.release() }
})

app.use((error, _req, res, _next) => {
  if (error instanceof z.ZodError) return res.status(400).json({ error: 'invalid_request', issues: error.issues })
  if (error.code === '23505') return res.status(409).json({ error: 'record_conflict' })
  if (error.message === 'Origin is not allowed') return res.status(403).json({ error: 'origin_not_allowed' })
  console.error('GudzzOS API error', error.message)
  res.status(500).json({ error: 'internal_error' })
})

const server = app.listen(port, '127.0.0.1', () => console.log(`GudzzOS API listening on http://127.0.0.1:${port}`))
let notificationCycleRunning = false
const pushTimer = setInterval(async () => {
  if (!pushPublicKey || !process.env.VAPID_PRIVATE_KEY || notificationCycleRunning) return
  notificationCycleRunning = true
  try {
    await dispatchDueNotifications({ pool, sendPush: sendNotification, logger: event => console.info(JSON.stringify({ component: 'web_push', ...event })) })
  } catch (error) { console.error(JSON.stringify({ component: 'web_push', event: 'scheduler_cycle_failed', code: error.code || error.name || 'unknown' })) }
  finally { notificationCycleRunning = false }
}, 20_000)
pushTimer.unref?.()
async function shutdown() { server.close(); await pool.end(); process.exit(0) }
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
