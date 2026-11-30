const ESPN_ABBR = { AZ: 'ari' }

export function teamLogoUrl(abbrName) {
  const abbr = ESPN_ABBR[abbrName] ?? abbrName?.toLowerCase()
  return `https://a.espncdn.com/i/teamlogos/nfl/500/${abbr}.png`
}

export function leagueLogoUrl(key) {
  return key === 'NFL' ? 'https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png' : `https://a.espncdn.com/i/teamlogos/nfl/500/${key.toLowerCase()}.png`
}

const logos = new Map()

export function loadLogo(abbr) {
  return abbr ? loadImage(teamLogoUrl(abbr)) : Promise.resolve(null)
}

export function loadImage(url) {
  if (!url) return Promise.resolve(null)
  if (logos.has(url)) return logos.get(url)
  const promise = new Promise(resolve => {
    const image = new Image()
    const finish = value => {
      clearTimeout(timer)
      image.onload = image.onerror = null
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), 3000)
    image.onload = () => finish(image)
    image.onerror = () => finish(null)
    image.crossOrigin = 'anonymous'
    image.src = url
  })
  logos.set(url, promise)
  return promise
}
