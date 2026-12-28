import { shallowRef } from 'vue'
import { createTranslator, getLanguage, subscribeLanguage } from '../../shared/locale.ts'
import { hubErrorFor } from '../../shared/errors.ts'
import { messages } from './messages.ts'

export const language = shallowRef(getLanguage())
subscribeLanguage(() => { language.value = getLanguage() })
export const locale = () => language.value.locale
export const tr = createTranslator(messages, locale)
export const hubError = hubErrorFor(locale)
