import JsBarcode from 'jsbarcode'
import { useEffect, useRef } from 'react'

interface BarcodeViewProps {
  value: string
  height?: number
  displayValue?: boolean
  className?: string
  lineColor?: string
  background?: string
}

function sanitizeBarcode(value: string): string {
  return value.replace(/[^\x20-\x7E]/g, '').trim()
}

export function BarcodeView({
  value,
  height = 42,
  displayValue = true,
  className,
  lineColor = '#111111',
  background = '#ffffff',
}: BarcodeViewProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const safe = sanitizeBarcode(value)

  useEffect(() => {
    if (!svgRef.current || !safe) return
    try {
      JsBarcode(svgRef.current, safe, {
        format: 'CODE128',
        height,
        displayValue,
        fontSize: 12,
        margin: 0,
        lineColor,
        background,
        width: 1.4,
      })
    } catch {
      svgRef.current.replaceChildren()
    }
  }, [safe, height, displayValue, lineColor, background])

  if (!safe) {
    return <p className="text-xs text-slate-400">Código no válido para barras</p>
  }

  return <svg ref={svgRef} className={className} role="img" aria-label={`Código ${safe}`} />
}
