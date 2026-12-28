export type Locale = "zh-CN" | "en-US"
export type Preference = "auto" | "zh" | "en"
export type Language = Readonly<{ preference: Preference, locale: Locale }>

const storageKey = "eachroot.monitor.language"
const listeners = new Set<() => void>()

export function detectLanguage(languages: readonly string[]): Locale {
  for (const language of languages) {
    const primary = language.toLowerCase().split(/[-_]/, 1)[0]
    if (primary === "zh") return "zh-CN"
    if (primary === "en") return "en-US"
  }
  return "en-US"
}

export function preferenceOf(value: unknown): Preference {
  return value === "zh" || value === "en" ? value : "auto"
}

function savedPreference(): Preference {
  try {
    return preferenceOf(window.localStorage.getItem(storageKey))
  } catch {
    return "auto"
  }
}

function resolve(preference: Preference): Language {
  if (preference !== "auto") return { preference, locale: preference === "zh" ? "zh-CN" : "en-US" }
  const languages = typeof window === "undefined" ? [] : [...(navigator.languages ?? []), navigator.language || ""]
  return { preference, locale: detectLanguage(languages) }
}

let current = resolve(savedPreference())
export const getLanguage = () => current

export function subscribeLanguage(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function update(preference: Preference) {
  const next = resolve(preference)
  if (next.locale === current.locale && next.preference === current.preference) return
  current = next
  if (typeof document !== "undefined") document.documentElement.lang = current.locale
  listeners.forEach(listener => listener())
}

export function setLanguage(value: string) {
  const preference = preferenceOf(value)
  try {
    if (preference === "auto") window.localStorage.removeItem(storageKey)
    else window.localStorage.setItem(storageKey, preference)
  } catch {
    // Storage can be disabled. Keep the per-page choice.
  }
  update(preference)
}

if (typeof window !== "undefined") {
  document.documentElement.lang = current.locale
  window.addEventListener("languagechange", () => update(current.preference))
  window.addEventListener("storage", event => {
    if (event.key === storageKey || event.key === null) update(savedPreference())
  })
}

// Tuples give the singular and plural English forms for the first argument.
export type Message = string | readonly [string, string]

// The Chinese UI copy doubles as the key and fallback. Only interpolate the
// original template once so node names and messages stay literal.
export function createTranslator(messages: Readonly<Record<string, Message>>, locale: () => Locale) {
  return (source: string, ...args: unknown[]) => {
    const message = locale() === "en-US" && Object.hasOwn(messages, source) ? messages[source] : undefined
    const text = !message ? source : typeof message === "string" ? message : message[args[0] === 1 ? 0 : 1]
    if (!args.length) return text
    return text.replace(/\{(\d+)\}/g, (token, index) => Number(index) < args.length ? String(args[index]) : token)
  }
}
