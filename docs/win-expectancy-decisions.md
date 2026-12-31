# Win expectancy: decisions made without review

Judgment calls made while building the post-game win expectancy and its two charts. Each is open to reversal.

1. **Weights refit on current data.** The planning test used 784 played games and gave 0.264 / 12.399 / -0.740. After re-downloading, 793 games give 0.270 / 12.253 / -0.745. The build uses the new fit, rounded to 0.27, 12.25 and -0.745. Held-out accuracy is unchanged (85.4%). Refit with `research/win-expectancy/fit.py` after each season.
2. **Season chart counts only games with usable box scores.** Actual wins and expected wins use the same games, so the difference is fair. Today every completed game has stats, so this changes nothing; if a game ever lacks them, the chart says how many were left out.
3. **Ties** count as half a win for actual wins and are labeled Tie on the weekly chart.
4. **Weekly chart order and layout.** Games sort from the most deserved win to the least; games won by the team that played worse sit below a dashed line in a shaded section, as in the example image.
