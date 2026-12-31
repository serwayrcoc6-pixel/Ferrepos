import { useEffect, useRef } from 'react'

const MAX_GAP_MS = 45
const MIN_LENGTH = 4

export function useHidScanner(onScan: (code: string) => void, enabled = true) {
  const scanRef = useRef(onScan)

  useEffect(() => {
    scanRef.current = onScan
  }, [onScan])

  useEffect(() => {
    if (!enabled) return
    let buffer = ''
    let last = 0

    const reset = () => {
      buffer = ''
      last = 0
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return
      const now = Date.now()
      if (event.key === 'Enter') {
        const code = buffer
        const rapid = code.length >= MIN_LENGTH && now - last <= MAX_GAP_MS * 2
        reset()
        if (!rapid) return
        const target = event.target
        if (target instanceof HTMLInputElement && target.dataset.posSearch === 'true') return
        event.preventDefault()
        scanRef.current(code)
        return
      }
      if (event.key.length !== 1) {
        if (now - last > MAX_GAP_MS) reset()
        return
      }
      if (now - last > MAX_GAP_MS) buffer = ''
      buffer += event.key
      last = now
    }

    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [enabled])
}

export function isCoarsePointer(): boolean {
  return window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(max-width: 767px)').matches
}
