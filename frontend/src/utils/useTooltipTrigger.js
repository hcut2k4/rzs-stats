import { useEffect, useState } from 'react'

export default function useTooltipTrigger() {
  const [coarse, setCoarse] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches)
  useEffect(() => {
    const media = window.matchMedia?.('(pointer: coarse)')
    if (!media) return
    const update = () => setCoarse(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return coarse ? 'click' : 'hover'
}
