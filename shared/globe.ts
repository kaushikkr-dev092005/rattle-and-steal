// The public Heist Globe. Events carry coarse places only: no player ids, no nicknames, no IP addresses, no exact coordinates.
export const GLOBE_PATH = '/api/globe'
export const GLOBE_RING = 200
export const GLOBE_MAX_VIEWERS = 200
export type Place = { label: string; lat: number; lon: number; real: boolean }
export type GlobeEvent = { id: number; ts: number; from: Place; to: Place }
export type GlobeMessage = { type: 'GLOBE_SNAPSHOT'; events: GlobeEvent[]; v: 1 } | { type: 'GLOBE_EVENT'; event: GlobeEvent; v: 1 }

// Every table seat that has not opted in gets one of these. They are invented names, scattered around the world.
export const FICTIONAL_CITIES: Place[] = ([
  ['Frostpine', 64, -22], ['Candlewick', 48, 2], ['Mistletoe Hollow', 40, -74], ['Snowberry Lane', 61, 10], ['North Star Post', 78, 15],
  ['Gingerbread Cove', -34, 18], ['Tinsel Ridge', -33, 151], ['Sleighbell Falls', 35, 139], ['Holly Junction', 19, 73], ['Nutmeg Harbor', 1, 103],
  ['Evergreen Reach', -23, -46], ['Cocoa Springs', 19, -99], ['Sugarplum Bay', 37, -122], ['Wreath Hollow', 55, 37], ['Icicle Crossing', 69, 33],
  ['Lantern Vale', 28, 77], ['Pinecone Landing', -1, 36], ['Marzipan Mills', 30, 31], ['Yule Point', 59, 18], ['Carol Creek', 45, -75],
] as const).map(([label, lat, lon]) => ({ label, lat, lon, real: false }))

const finite = (value: unknown, low: number, high: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high
export const isPlace = (value: unknown): value is Place => {
  const place = value as Place
  return !!place && typeof place.label === 'string' && place.label.length > 0 && place.label.length <= 40 && finite(place.lat, -90, 90) && finite(place.lon, -180, 180) && typeof place.real === 'boolean'
}
export const isGlobeEvent = (value: unknown): value is GlobeEvent => {
  const event = value as GlobeEvent
  return !!event && Number.isInteger(event.id) && finite(event.ts, 0, 1e15) && isPlace(event.from) && isPlace(event.to)
}
