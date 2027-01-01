import { BrickWall, Droplets, Hammer, HardHat, KeyRound, Layers, Paintbrush, Sprout, Tag, Wrench, Zap, type LucideIcon } from 'lucide-react'
import { useObjectUrl } from '../hooks/useObjectUrl'

const ICONS: [RegExp, LucideIcon][] = [
  [/herramient/, Hammer],
  [/fijac|tornill|clavo|ferreter/, Wrench],
  [/cerraj|llave|candado/, KeyRound],
  [/pintur/, Paintbrush],
  [/electr|ilumin/, Zap],
  [/plomer|fontan|agua|tuber/, Droplets],
  [/adhes|pegament|sellad/, Layers],
  [/segur|protec/, HardHat],
  [/construc|cement|material/, BrickWall],
  [/jardin|agric/, Sprout],
]

export function CategoryIcon({ name, image, className = 'h-7 w-7' }: { name: string; image?: import('../lib/storedImage').StoredImage; className?: string }) {
  const url = useObjectUrl(image)
  if (url) return <img src={url} alt="" className={`${className} shrink-0 rounded-lg object-cover`} />
  const folded = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const Icon = ICONS.find(([pattern]) => pattern.test(folded))?.[1] ?? Tag
  return (
    <span aria-hidden className={`${className} grid shrink-0 place-items-center rounded-lg bg-cyan-400/15 text-cyan-300`}>
      <Icon className="h-[60%] w-[60%]" />
    </span>
  )
}
