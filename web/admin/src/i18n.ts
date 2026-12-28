import { useSyncExternalStore } from "react"
import { createTranslator, getLanguage, subscribeLanguage } from "../../shared/locale.ts"
import { hubErrorFor } from "../../shared/errors.ts"
import { messages } from "./messages.ts"

export const useLanguage = () => useSyncExternalStore(subscribeLanguage, getLanguage)
export const locale = () => getLanguage().locale
export const tr = createTranslator(messages, locale)
export const hubError = hubErrorFor(locale)
