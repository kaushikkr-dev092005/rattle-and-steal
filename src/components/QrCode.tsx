import { useMemo } from 'react'
import qrcode from 'qrcode-generator'

// Encodes the invitation locally as an inline SVG. No image service is involved, so the link never leaves the browser.
export default function QrCode({ value, label }: { value: string; label: string }) {
  const { size, path } = useMemo(() => {
    const code = qrcode(0, 'M')
    code.addData(value)
    code.make()
    const count = code.getModuleCount()
    let d = ''
    for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) if (code.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`
    return { size: count, path: d }
  }, [value])
  return <svg className="qr-code" role="img" aria-label={label} viewBox={`-3 -3 ${size + 6} ${size + 6}`} shapeRendering="crispEdges">
    <rect x="-3" y="-3" width={size + 6} height={size + 6} fill="#fff"/><path d={path} fill="#1b130d"/>
  </svg>
}
