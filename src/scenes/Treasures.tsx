import type { Model } from '../../shared/protocol.ts'
import { RoundedBox } from '@react-three/drei'

const gold = '#dfa84d'
const red = '#a43743'
function Orb({ at, scale, color, metal = 0 }: { at: [number, number, number]; scale: [number, number, number]; color: string; metal?: number }) {
  return <mesh position={at} scale={scale}><sphereGeometry args={[1, 16, 10]}/><meshStandardMaterial color={color} metalness={metal} roughness={.37}/></mesh>
}
function Ring({ at, r, tube, color }: { at: [number, number, number]; r: number; tube: number; color: string }) {
  return <mesh position={at}><torusGeometry args={[r, tube, 8, 30]}/><meshStandardMaterial color={color} metalness={.6} roughness={.27}/></mesh>
}
function Box({ at, dims, color, metal = 0 }: { at: [number, number, number]; dims: [number, number, number]; color: string; metal?: number }) {
  return <RoundedBox position={at} args={dims} radius={.04} smoothness={2}><meshStandardMaterial color={color} metalness={metal} roughness={.33}/></RoundedBox>
}
function Cylinder({ at, args, color, metal = 0 }: { at: [number, number, number]; args: [number, number, number, number]; color: string; metal?: number }) {
  return <mesh position={at}><cylinderGeometry args={args}/><meshStandardMaterial color={color} metalness={metal} roughness={.34}/></mesh>
}
export function TreasureModel({ model }: { model: Model }) {
  switch (model) {
    case 'watch': return <group rotation={[-.12, -.18, -.13]}>
      <Orb at={[0, .32, 0]} scale={[.33, .33, .105]} color={gold} metal={.67}/>
      <Orb at={[0, .32, .083]} scale={[.268, .268, .027]} color="#f0db9f"/>
      <Ring at={[0, .32, .091]} r={.28} tube={.023} color={gold}/><Ring at={[0, .71, 0]} r={.075} tube={.021} color={gold}/>
      {Array.from({ length: 12 }, (_, i) => <group key={i} position={[0, .32, .114]} rotation={[0, 0, i * Math.PI / 6]}><Box at={[0, .215, 0]} dims={[.014, .036, .01]} color="#392721"/></group>)}
      <Box at={[0, .40, .124]} dims={[.018, .18, .014]} color="#3f271c"/><Box at={[.071, .32, .126]} dims={[.142, .018, .014]} color="#3f271c"/>
    </group>
    case 'crystal': return <group rotation={[.09, 0, .26]} position={[0, .40, 0]}>
      {Array.from({ length: 6 }, (_, i) => <group key={i} rotation={[0, 0, i * Math.PI / 3]}>
        <Box at={[0, .20, 0]} dims={[.055, .42, .085]} color="#a3d8e4" metal={.28}/>
        {[-1, 1].map(side => <group key={side} position={[side * .065, .265, 0]} rotation={[0, 0, -side * .8]}><Box at={[0, 0, 0]} dims={[.045, .16, .066]} color="#d3f0ed" metal={.32}/></group>)}
      </group>)}
      <mesh><octahedronGeometry args={[.13]}/><meshStandardMaterial color="#ccf7fa" emissive="#21585e" emissiveIntensity={.33} metalness={.45} roughness={.16}/></mesh>
    </group>
    case 'music': return <group rotation={[0, -.28, 0]}><Box at={[0,.155,0]} dims={[.74,.30,.53]} color="#743c25"/><Box at={[0,.32,0]} dims={[.78,.07,.57]} color={gold} metal={.45}/>
      <group position={[0,.33,-.24]} rotation={[-.82,0,0]}><Box at={[0,.23,0]} dims={[.74,.46,.065]} color="#8b492e"/></group>
      <Cylinder at={[0,.375,0]} args={[.16,.16,.04,24]} color={gold} metal={.64}/><Ring at={[.03,.17,.28]} r={.061} tube={.014} color={gold}/></group>
    case 'bell': return <group rotation={[0, 0, -.12]}><Cylinder at={[0,.23,0]} args={[.15,.32,.39,32]} color={gold} metal={.61}/>
      <Cylinder at={[0,.055,0]} args={[.36,.36,.075,32]} color="#bb7e34" metal={.72}/>
      <Orb at={[0,.40,0]} scale={[.17,.105,.17]} color={gold} metal={.6}/><Ring at={[0,.53,0]} r={.072} tube={.025} color={gold}/></group>
    case 'coins': return <group>{[[-.17,0,.08,4],[.11,0,-.085,7],[.19,0,.15,3]].map(([x,_,z,count], index) => <group position={[x,0,z]} key={index}>{Array.from({ length: count }, (_, i) => <Cylinder key={i} at={[Math.sin(i * 9) * .035,.02 + i * .031,Math.cos(i * 8) * .026]} args={[.155,.155,.027,24]} color={i % 2 ? '#ccd1cb' : '#889493'} metal={.72}/>)}</group>)}</group>
    case 'perfume': return <group rotation={[0,-.25,0]}><Box at={[0,.23,0]} dims={[.40,.46,.25]} color="#b6678a" metal={.24}/><Box at={[0,.22,.126]} dims={[.25,.16,.012]} color="#dfc697"/><Cylinder at={[0,.5,0]} args={[.105,.105,.11,24]} color={gold} metal={.65}/><Box at={[0,.59,0]} dims={[.29,.15,.24]} color="#ddb7ca" metal={.27}/></group>
    case 'candy': return <group><Cylinder at={[0,.24,0]} args={[.265,.24,.43,32]} color="#c68b89" metal={.13}/><Cylinder at={[0,.465,0]} args={[.277,.277,.10,28]} color={red} metal={.32}/><Box at={[0,.23,.255]} dims={[.30,.17,.022]} color="#edcb98"/>{[-1,0,1].map(i => <Orb key={i} at={[i * .074,.23,.275]} scale={[.027,.035,.009]} color={i === 0 ? '#305c48' : red}/>)}</group>
    case 'toy': return <group rotation={[0,-.28,0]}><Box at={[0,.20,0]} dims={[.70,.23,.37]} color="#a75d37"/><Cylinder at={[-.17,.36,0]} args={[.16,.17,.26,24]} color="#cf8a50"/><Cylinder at={[.19,.38,0]} args={[.062,.08,.3,16]} color="#593527"/>{[-1,1].map(i => <group key={i} rotation={[Math.PI / 2,0,0]}><Cylinder at={[-.22,.19 * i,-.12]} args={[.13,.13,.07,18]} color="#683920"/><Cylinder at={[.22,.19 * i,-.12]} args={[.13,.13,.07,18]} color="#683920"/></group>)}</group>
    case 'mug': return <group rotation={[0,-.31,0]}><Cylinder at={[0,.23,0]} args={[.23,.19,.42,24]} color="#83a98a"/><mesh position={[.265,.245,0]}><torusGeometry args={[.123,.043,9,20]}/><meshStandardMaterial color="#83a98a" roughness={.3}/></mesh><Cylinder at={[0,.445,0]} args={[.223,.223,.024,24]} color="#d1dfb3"/><Cylinder at={[0,.462,0]} args={[.177,.177,.012,24]} color="#2d2a21"/></group>
    case 'socks': return <group rotation={[0,-.24,0]}>{[-1,1].map(i => <group key={i} position={[i * .17,0,0]} rotation={[0,0,i * .17]}><Orb at={[0,.18,0]} scale={[.127,.225,.107]} color={i < 0 ? '#9e3047' : '#3e6650'}/><Orb at={[0,.085,.122]} scale={[.133,.095,.20]} color={i < 0 ? '#9e3047' : '#3e6650'}/><Box at={[0,.28,.075]} dims={[.20,.047,.082]} color="#e0bd8c"/></group>)}</group>
    case 'tin': return <group rotation={[.12,0,.13]}><Cylinder at={[0,.225,0]} args={[.245,.245,.43,28]} color="#818981" metal={.53}/>{[.055,.10,.33,.405].map(y => <Cylinder at={[0,y,0]} args={[.253,.253,.021,28]} color="#a5aa9c" metal={.67} key={y}/>)}</group>
    case 'coal': return <group><mesh position={[0,.24,0]} rotation={[.2,.22,.1]} scale={[.36,.27,.26]}><dodecahedronGeometry args={[1,0]}/><meshStandardMaterial color="#292729" roughness={.96} flatShading/></mesh><mesh position={[.25,.09,.09]} scale={[.11,.08,.098]}><dodecahedronGeometry/><meshStandardMaterial color="#3a3636" roughness={.99}/></mesh></group>
  }
}
