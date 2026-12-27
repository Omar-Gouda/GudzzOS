/* Minimal Web Push worker: notifications are created only from authenticated server payloads. */
self.addEventListener('push', event => {
  if (!event.data) return
  let message
  try { message = event.data.json() } catch { message = { title: 'GudzzOS reminder', body: event.data.text() } }
  event.waitUntil(self.registration.showNotification(message.title || 'GudzzOS reminder', {
    body: message.body || 'You have something coming up.',
    tag: message.tag || 'gudzzos-reminder',
    data: { url: message.url || '/' },
    icon: '/favicon.svg',
  }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  const requested = new URL(event.notification.data?.url || '/', self.location.origin)
  const target = requested.origin === self.location.origin ? requested.href : `${self.location.origin}/`
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const existing = windows.find(client => client.url.startsWith(self.location.origin))
    if (existing) return existing.navigate(target).then(() => existing.focus())
    return self.clients.openWindow(target)
  }))
})
