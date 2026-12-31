export const SYNC_LINE = 'Stats sync from NeonSportz nightly at 4 AM ET.'
export const PYPAT_TIP = 'The share of games a team would be expected to win from points scored and allowed. 50% is average; higher is better.'
export const LUCK_TIP = 'Wins above or below what PyPAT expects. Big gaps tend not to last, because points scored and allowed predict future results better than record does.'
export const SOS_TIP = 'Opponent strength. Higher means a harder schedule.'
export const COLOR_LEGEND = 'Green is better and red is worse than the rest of the league; lower is better for points allowed. SoS: red is a harder schedule, green an easier one. Luck: blue won more than expected, orange fewer.'

export const eloMarginTip = config => `Scales this game's Elo change for both the winner and the loser. Close games shrink it and blowouts grow it, up to ${config?.movEnabled ? `a ${config.marginCap}-point margin` : 'the configured margin cap'}. A favorite's blowout counts for less than an underdog's. A tie is 1.00.`

export const PGWE_TIP = 'How often a team earned a first down, how far it moved the ball each time, and how many times it gave the ball away, compared with the other team.'
export const PGWE_EXPLANATION = 'PGWE estimates how often each team would win a replay with the same key stats, ignoring the score.'
export const PGWE_LIMITS = 'Without play-by-play, it misses timing, garbage time and return touchdowns.'
