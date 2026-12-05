import { describe, expect, it } from 'vitest'
import { isLand, LAND_STEP } from '../src/scenes/landMask.ts'
import { landDots, qualityFor, toVector } from '../src/scenes/globeScene.ts'

describe('land mask', () => {
  it('knows where the continents and oceans are', () => {
    const land: Array<[string, number, number]> = [['Paris', 48.9, 2.4], ['Sahara', 23, 12], ['Sydney', -33.9, 151.2], ['Tokyo', 35.7, 139.7], ['Delhi', 28.6, 77.2], ['Chicago', 41.9, -87.6], ['Sao Paulo', -23.5, -46.6], ['South Africa interior', -30, 25], ['Greenland', 72, -40]]
    const water: Array<[string, number, number]> = [['mid Pacific', 0, -150], ['mid Atlantic', 30, -40], ['Indian Ocean', -20, 80], ['Bay of Bengal', 14, 88], ['Mediterranean', 34, 18]]
    for (const [name, lat, lon] of land) expect(isLand(lat, lon), name).toBe(true)
    for (const [name, lat, lon] of water) expect(isLand(lat, lon), name).toBe(false)
  })
  it('covers about a quarter of the map, leaves Antarctica out and treats out-of-range points as water', () => {
    let land = 0, total = 0
    for (let lat = -89.75; lat < 90; lat += 2) for (let lon = -179.75; lon < 180; lon += 2) { total++; if (isLand(lat, lon)) land++ }
    expect(land / total).toBeGreaterThan(.17)
    expect(land / total).toBeLessThan(.3)
    expect(isLand(-80, 0)).toBe(false)
    expect(isLand(95, 0)).toBe(false)
    expect(isLand(-95, 0)).toBe(false)
    expect(isLand(48.9, 2.4 + 360)).toBe(true) // longitudes wrap
    expect(LAND_STEP).toBe(.5)
  })
})
describe('halftone dot grid', () => {
  it('puts dots only on land, keeps neighbours about one spacing apart and thins the columns towards the poles', () => {
    const spacing = 2.6
    const dots = landDots(spacing)
    expect(dots.length).toBeGreaterThan(1000)
    expect(dots.length).toBeLessThan(6000)
    expect(dots.every(dot => isLand(dot.lat, dot.lon))).toBe(true)
    expect(Math.min(...dots.map(dot => dot.lat))).toBeGreaterThan(-60)
    const near = dots.filter(dot => Math.abs(dot.lat - 0) < spacing)
    const high = dots.filter(dot => Math.abs(dot.lat - 60) < spacing)
    expect(near.length).toBeGreaterThan(0)
    expect(high.length).toBeGreaterThan(0)
    // Spacing on the sphere stays similar: sample distances to the nearest neighbour at the equator and at 60 degrees north.
    const nearest = (dot: { lat: number; lon: number }) => {
      const a = toVector(dot.lat, dot.lon)
      return Math.min(...dots.filter(other => other !== dot && Math.abs(other.lat - dot.lat) < spacing * 1.6 && Math.abs(other.lon - dot.lon) < 12).map(other => a.distanceTo(toVector(other.lat, other.lon))))
    }
    const mean = (list: typeof dots) => list.slice(0, 30).map(nearest).reduce((a, b) => a + b, 0) / Math.min(30, list.length)
    const equator = mean(near), north = mean(high)
    expect(equator).toBeGreaterThan(spacing * Math.PI / 180 * .7)
    expect(north / equator).toBeGreaterThan(.7)
    expect(north / equator).toBeLessThan(1.4)
  })
  it('uses coarser grids on low graphics settings, and finer ones on high', () => {
    const count = (setting: string) => landDots(qualityFor(setting).spacing).length
    expect(count('Low')).toBeLessThan(count('Medium'))
    expect(count('Medium')).toBeLessThan(count('High'))
    expect(qualityFor('Low').maxArcs).toBeLessThan(qualityFor('High').maxArcs)
  })
})
