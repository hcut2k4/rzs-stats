import { getPlayoffPicture } from '../api/client'
import { usePlayoffLoad } from './usePlayoffLoad'

export const isPlayoffView = picture => picture?.gamesRemaining === 0 && picture?.gamesPlayed > 0

export function usePlayoffView(season) {
  const picture = usePlayoffLoad(season == null ? null : `playoffs-picture-${season}-madden`, () => getPlayoffPicture(season, 'madden'))
  return { picture: picture.data, playoffView: isPlayoffView(picture.data), ready: season != null && !picture.loading }
}
