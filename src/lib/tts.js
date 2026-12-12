// Browser text-to-speech (free, built in). Everything fails quietly when unsupported.
export const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'

let cached = []
export function voices() {
  if (!ttsSupported) return []
  try {
    const v = window.speechSynthesis.getVoices().filter((x) => /^en[-_]/i.test(x.lang) || x.lang === 'en')
    if (v.length) cached = v
  } catch (e) { /* ignore */ }
  return cached
}
if (ttsSupported) {
  try {
    voices()
    window.speechSynthesis.addEventListener('voiceschanged', voices)
  } catch (e) { /* ignore */ }
}

export function speak(text, { rate = 0.9, voiceURI = '' } = {}) {
  if (!ttsSupported || !text) return false
  try {
    const synth = window.speechSynthesis
    synth.cancel()
    const u = new SpeechSynthesisUtterance(String(text))
    const list = voices()
    const v = list.find((x) => x.voiceURI === voiceURI) || list.find((x) => /en[-_]US/i.test(x.lang)) || list[0]
    if (v) { u.voice = v; u.lang = v.lang } else u.lang = 'en-US'
    u.rate = rate
    synth.speak(u)
    return true
  } catch (e) {
    return false
  }
}

// Speech recognition is optional and only exists in some browsers (Chrome, Edge).
export const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition || null : null

export function listenOnce({ onResult, onError, onEnd }) {
  if (!Recognition) { onError && onError('unsupported'); return null }
  try {
    const r = new Recognition()
    r.lang = 'en-US'
    r.interimResults = false
    r.maxAlternatives = 3
    r.onresult = (e) => onResult && onResult(Array.from(e.results[0]).map((a) => a.transcript))
    r.onerror = (e) => onError && onError(e.error || 'error')
    r.onend = () => onEnd && onEnd()
    r.start()
    return r
  } catch (e) {
    onError && onError('error')
    return null
  }
}
