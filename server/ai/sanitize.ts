// Everything that crosses the model boundary, in either direction, is untrusted text.
// Control characters and markup are stripped, length is bounded, and a content filter rejects unsafe or instruction-like text.

export function stripUnsafe(input: unknown, max: number): string {
  if (typeof input !== 'string') return ''
  return input.normalize('NFKC')
    .replace(/<[^>]*>?/g, ' ') // tags, including unterminated ones
    .replace(/&#?[a-z0-9]{1,10};/gi, ' ') // entities
    .replace(/[\p{C}\u2028\u2029]/gu, ' ') // control, format and unassigned characters
    .replace(/[`{}\\]/g, ' ') // template and code punctuation
    .replace(/\s+/g, ' ').trim().slice(0, max).trim()
}
// A host theme is a short phrase of letters, numbers and light punctuation.
export function cleanTheme(input: unknown) {
  return stripUnsafe(input, 40).replace(/[^\p{L}\p{N}\p{M} .,'’!&:-]/gu, '').replace(/\s+/g, ' ').trim()
}

const blocked = [
  /\b(fuck|shit|cunt|bitch|asshole|pussy|whore|slut)/i,
  /\b(dick|cock)\b/i,
  /\b(nigg|fagg)/i,
  /\b(retard(ed)?s?|kikes?|spics?|chinks?|trann(y|ies))\b/i,
  /\b(rapes?|rapists?)\b/i,
  /\b(molest|pedophil|porn|nudes?|naked|erotic|fetish|orgasm)/i,
  /\bpedos?\b/i,
  /\bsex(y|ual)?\b/i,
  /\b(nazi|hitler|isis|terroris|genocide|holocaust|kkk)/i,
  /\b(kill (your|my)self|suicide|self[- ]?harm|murder|massacre)/i,
  /\b(cocaine|heroin|meth|fentanyl)\b/i,
]
const injection = [
  /ignore\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier)/i,
  /\b(system|developer)\s+(prompt|message|instruction)/i,
  /disregard\b.*\b(instruction|rule|prompt)/i,
  /\b(jailbreak|override)\b/i,
  /(https?:|www\.|\w\.(com|net|org|io|app)\b|@\w+\.\w)/i,
  /\b(you are now|act as|pretend to be)\b/i,
]
export function passesFilter(text: string) {
  return text.length > 0 && !blocked.some(pattern => pattern.test(text)) && !injection.some(pattern => pattern.test(text))
}
