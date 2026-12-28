export const USERNAME_KEY = 'gudzzos-username'
export const USERNAME_MAX = 40

export function cleanUsername(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, USERNAME_MAX)
}

/** Greeting word for a device-local hour: morning 05-12, afternoon 12-17,
 *  evening 17-22, night 22-05. */
export function greetingForHour(hour) {
  if (hour >= 5 && hour < 12) return 'Good morning'
  if (hour >= 12 && hour < 17) return 'Good afternoon'
  if (hour >= 17 && hour < 22) return 'Good evening'
  return 'Good night'
}

export function greetingText(date = new Date(), username = '') {
  const name = cleanUsername(username)
  const greeting = greetingForHour(date.getHours())
  return name ? `${greeting}, ${name}` : greeting
}

export function getUsername() {
  try { return cleanUsername(localStorage.getItem(USERNAME_KEY)) } catch { return '' }
}

export function setUsername(value) {
  const name = cleanUsername(value)
  try {
    if (name) localStorage.setItem(USERNAME_KEY, name)
    else localStorage.removeItem(USERNAME_KEY)
  } catch { /* storage unavailable; greeting still updates for the session */ }
  return name
}
