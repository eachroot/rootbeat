import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { messages as admin } from "../admin/src/messages.ts"
import { messages as dashboard } from "../default/src/messages.ts"
import { messages as emerald } from "../emerald/src/messages.ts"
import { messages as quartz } from "../quartz/src/messages.ts"
import { hubErrorFor } from "./errors.ts"

// The apps run in different documents, with a single preference per origin.
const browser = new EventTarget()
const storage = new Map<string, string>()
const languages = ["zh-HK", "en"]
const html = { lang: "" }
let blocked = false
Object.defineProperty(browser, "localStorage", {
  get() {
    if (blocked) throw new Error("Storage disabled")
    return {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    }
  },
})
Object.defineProperties(globalThis, {
  window: { value: browser },
  navigator: { value: { languages, language: "zh-CN" } },
  document: { value: { documentElement: html } },
})
const { detectLanguage, getLanguage, setLanguage, subscribeLanguage, createTranslator } = await import("./locale.ts")

test("automatic mode picks the first supported language, then English", () => {
  assert.equal(detectLanguage(["fr", "zh-TW", "en-US"]), "zh-CN")
  assert.equal(detectLanguage(["en-GB", "zh-Hans"]), "en-US")
  assert.equal(detectLanguage(["ZH_cn"]), "zh-CN")
  assert.equal(detectLanguage(["ja"]), "en-US")
  assert.equal(detectLanguage([]), "en-US")
})

test("all catalogs keep placeholders and have an English translation", () => {
  const tokens = (s: string) => s.match(/\{\d+\}/g)?.sort() ?? []
  for (const catalog of [admin, dashboard, emerald, quartz]) {
    for (const [source, translation] of Object.entries(catalog)) {
      for (const text of [translation].flat()) {
        assert.ok(text.trim() && !/\p{Script=Han}/u.test(text), source)
        assert.deepEqual(tokens(text), tokens(source), source)
      }
    }
  }
})

test("the admin panel translates built-in theme descriptions and summary controls", () => {
  for (const theme of ["default", "quartz"]) {
    const file = new URL(`../${theme}/theme.json`, import.meta.url)
    const { name, description, config } = JSON.parse(readFileSync(file, "utf8"))
    const summary = config.find((field: { key: string }) => field.key === "show_summary")
    for (const label of [name, description, summary.label, summary.help]) {
      assert.ok(Object.hasOwn(admin, label), label)
    }
  }
})

test("switching updates the page and existing errors, and preserves user values", () => {
  let count = 0
  const unsubscribe = subscribeLanguage(() => { count++ })
  const locale = () => getLanguage().locale
  const tr = createTranslator(dashboard, locale)
  const error = hubErrorFor(locale)
  assert.equal(html.lang, "zh-CN")
  assert.equal(tr("{0} 天", 1), "1 天")
  setLanguage("en")
  assert.equal(html.lang, "en-US")
  assert.equal(tr("{0} 天", 1), "1 day")
  assert.equal(tr("{0} 天", 0), "0 days")
  assert.equal(tr("探测 {0}", "节点 {0} $&"), "Probe 节点 {0} $&")
  assert.equal(tr("toString"), "toString")
  const message = error("密码错误")
  assert.equal(message, "Incorrect password")
  assert.equal(error("Unknown error"), "Unknown error")
  assert.equal(count, 1)
  unsubscribe()
  const [key] = storage.keys()
  assert.equal(storage.get(key), "en")
  browser.dispatchEvent(new Event("languagechange"))
  assert.equal(html.lang, "en-US")
  setLanguage("auto")
  assert.equal(count, 1)
  assert.equal(storage.size, 0)
  assert.equal(error(message), "密码错误")
  languages.unshift("en")
  browser.dispatchEvent(new Event("languagechange"))
  assert.equal(html.lang, "en-US")
  storage.set(key, "zh")
  browser.dispatchEvent(Object.assign(new Event("storage"), { key }))
  assert.equal(html.lang, "zh-CN")
  storage.set(key, "invalid")
  browser.dispatchEvent(Object.assign(new Event("storage"), { key }))
  assert.deepEqual(getLanguage(), { preference: "auto", locale: "en-US" })
  blocked = true
  setLanguage("zh")
  assert.equal(html.lang, "zh-CN")
  setLanguage("auto")
  assert.equal(html.lang, "en-US")
})
