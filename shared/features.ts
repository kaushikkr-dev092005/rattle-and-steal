// Feature flags. The server reads FEATURE_<NAME> environment variables (for example FEATURE_PHONE_SHAKE=0)
// and advertises the result to browsers in READY, so a feature can be switched off without a code change.
// A client that connects to a server that does not advertise flags treats every feature as off.
export const FEATURE_KEYS = ['acoustics', 'phoneShake', 'aiMates', 'themePacks', 'fairTug', 'resilience', 'qr', 'globe', 'replay', 'crowd'] as const
export type FeatureKey = typeof FEATURE_KEYS[number]
export type Features = Record<FeatureKey, boolean>

export const DEFAULT_FEATURES: Features = { acoustics: true, phoneShake: true, aiMates: true, themePacks: true, fairTug: true, resilience: true, qr: true, globe: true, replay: true, crowd: true }
export const NO_FEATURES: Features = { acoustics: false, phoneShake: false, aiMates: false, themePacks: false, fairTug: false, resilience: false, qr: false, globe: false, replay: false, crowd: false }

export const featureEnvName = (key: FeatureKey) => 'FEATURE_' + key.replace(/[A-Z]/g, c => '_' + c).toUpperCase()

export function readFeatures(env: Record<string, string | undefined>, defaults: Features = DEFAULT_FEATURES): Features {
  const result = { ...defaults }
  for (const key of FEATURE_KEYS) {
    const raw = env[featureEnvName(key)]?.trim().toLowerCase()
    if (raw && ['0', 'false', 'off', 'no'].includes(raw)) result[key] = false
    else if (raw && ['1', 'true', 'on', 'yes'].includes(raw)) result[key] = true
  }
  return result
}
export function sanitizeFeatures(input: unknown): Features {
  const result = { ...NO_FEATURES }
  if (input && typeof input === 'object') for (const key of FEATURE_KEYS) result[key] = (input as Record<string, unknown>)[key] === true
  return result
}
