# Bot film

A short vertical film (1080×1920 MP4, made for a phone) of what the bots
really did: **pump.fun and Bybit in one picture**, replayed from the first
trade to today. Results are shown **in percent only**, never in dollars or SOL.

```bash
node video/make.cjs              # the whole history, 30 seconds
node video/make.cjs --seconds 45 # a longer cut (more highlights fit)
node video/make.cjs --days 1     # just the last day
node video/make.cjs --demo       # look only: SAMPLE numbers (says so in the corner)
```

It opens a tab in your browser, draws the film there and saves it to
`video/out/` (Finder opens on it when done). Keep the tab open until it says
done. Use `--chrome` if your default browser can't make it (it needs WebGL2
and a video encoder; Chrome has both).

## The idea: the chain

Every chapter of the story (a stretch of trading with no pause longer than 10
days) forges **one link of a chain**. A link is a ring woven from that
chapter's real records, placed around the ring by time: the forge point
travels once around while the chapter plays, and a tick marks every day.

- **A faint thread** = one thing the bot looked at and passed: a coin the
  pump.fun bot watched, a market check where the Bybit bot found no entry.
- **A strand** = one trade: a bundle of hair-thin fibres, more of them the
  bigger the trade. Gold while the position is open, a flash when it closes,
  then its result colour.
- How far a trade sits from the ring's core is its result in percent:
  **winners flare outward, losers sink inward**.
- **A needle** on the rim = an order that was refused (a failed buy, an entry
  the fee gate turned down).
- The next chapter's link is forged through the last one. Every new run of a
  bot adds a link, so the chain grows with the history.

## How it plays

1. **Cold open** (3 seconds, full frame, no words): the film starts close on
   the finished chain, the weave filling the frame. Then time runs back: the
   date spins to the first day while the links unweave, and the forge that
   ran backwards flares and turns around.
2. **The replay**: the forge weaves the links while the panels float over the
   picture. **The best and the worst trade of each bot get the whole frame**:
   the panels leave, the camera goes close on that strand, and its result
   counts up in large figures. Other highlights (a bot going live, win
   streaks, milestones) slow the replay down and get a small card. A long
   pause becomes a card while the camera moves to the next link.
3. **Final shot**: the camera steps back until the whole chain stands over the
   final result. Then the result makes room for **the closing card: the name,
   large, and where to find it**.

**The name** (BUBAVERSEX, the X in gold) is on screen from the first frame to
the last, top left, so whoever sees the film anywhere can find who made it.
Change it with `--brand NAME` and `--handle @name`.

Important text is kept clear of the bottom of the frame, where video apps put
their own captions and buttons.

## The instrument around it

One typeface (Inter): large figures in a light weight, small spaced capitals
for labels, and numerals of equal width so changing numbers do not jitter.
The panels are frosted glass floating over the picture: the chain runs on
behind them as soft light.

- **Header**: the replay date and time, the day count, the bots' working parts
  (a mark lights up when that part acts) and a calendar line of when each bot
  was busy.
- **Main window**: a small map of the links, a scale for how far the current
  link is, a plate of live readouts (strands, threads, needles; the forge's
  angle θ; mean μ, spread σ, skew γ, tails κ and Sharpe S of the trades so
  far), dates written inside the ring's own opening (they turn with the
  camera), the forge's angle travelling round, and a tag on the trade that
  just closed.
- **Side: the analysis.**
  1. Performance: win rate with its 95% margin, return per trade, profit
     factor, payoff, longest winning and losing streak.
  2. Equity with a **Monte Carlo** fan: 48 simulated futures, each made by
     drawing the trades so far again at random, with their middle 80% and
     median; the drawdown under it. Shape only.
  3. Distribution of trade results with the average win and loss, and the
     bell curve of the same mean and spread laid over it.
  4. **The math**: three formulas with the trades' own numbers put in
     (see below).
  5. Win rate of the last 30 trades, trade by trade.
  6. Hour × weekday: a cell for every hour of every weekday, green or red by
     what those trades made.
  7. Every day of the story as a cell.
- **Bottom**: every trade as a mark in the order they closed; results by bot,
  with share and average result by strategy (Bybit, from its logs) or by exit
  (pump.fun); the range per trade; the most traded markets and a live feed.
- **Close-ups** also say how unusual the trade is: how many spreads (σ) from
  that bot's average trade.
- **The result card** ends with the verdict in one line: profit factor,
  expectancy, z and P.

## The mathematics

All of it is computed from the trades shown so far, in percent per trade.

| On screen | What it is |
|---|---|
| `E = p·W − (1−p)·L` | Expectancy: what one trade is worth on average. `p` is the win rate, `W` the average win, `L` the average loss. |
| `f* = p − (1−p)/b`, `b = W/L` | The Kelly fraction: how much of the account that formula would put on one trade. Zero or less reads **NO EDGE**. |
| `z = (p − 0.5)/√(0.25/n)` | Is the win rate different from a coin flip? `P(|Z| > |z|)` is the chance of a result this far from 50% by luck alone. Under 1.96 either way: not different from a coin flip. |
| `±` beside the win rate | 95% of the time the true win rate is within this. |
| `μ σ γ κ S` | Mean, spread, skew, excess kurtosis (0 for a bell curve; above it, fatter tails) and Sharpe (`μ/σ`) of the trade results. |
| Monte Carlo | A bootstrap: the remaining trades of the film are drawn at random from the trades so far, 48 times. |

**Profit factor** = everything won ÷ everything lost. **Payoff** = the average
win ÷ the average loss. Where both bots are counted together, each trade is
measured against its own bot's usual stake, so the bigger account does not
drown the smaller one.

**Return per trade** = everything won or lost ÷ everything put in (pump.fun:
the SOL each buy cost; Bybit: the margin). For both bots together it is done in
dollars at each day's SOL price; without a SOL price that line is left out.

## Where the numbers come from

| Data | Source |
|---|---|
| pump.fun trades | `data/pump/trades-live-*.jsonl` |
| pump.fun coins watched | `data/pump/research-*.jsonl` |
| pump.fun failed buys | `data/pump/buyfails-live-*.jsonl` |
| Bybit trades | your closed positions from Bybit's `/v5/position/closed-pnl`, with `BYBIT_API_KEY` / `BYBIT_API_SECRET` from `.env`. Read-only. Saved to `data/video/bybit-closed-pnl.json`, so later runs only fetch what's new. |
| Bybit strategy per trade, market checks, fee-gate refusals | the bot's own logs, `data/v<N>/*.log` |
| SOL price | Bybit's public daily SOL candles, saved to `data/video/sol-usd.json` |

A source that is missing just leaves its part out.

Options: `--seconds N`, `--days N`, `--bybit-from 2026-05-01`, `--no-bybit`,
`--no-pump`, `--chrome`, `--no-open`, `--paper`, `--brand NAME`,
`--handle @name`.

## How it is drawn

`scene.js` is the 3D scene (WebGL2), drawn the way a film camera sees it:

- every thread is a fine ribbon whose width follows perspective; a few carry
  most of the light and burn towards white, the rest are a faint haze;
- a real depth of field: what is off the focus distance spreads out and dims,
  so far threads soften and sparks and stars turn into bokeh discs;
- light adds up in a half-float buffer, so dense areas keep their colour
  instead of clipping to white;
- bloom, an anamorphic streak, light shafts from the forge, a faint drifting
  nebula, a touch of chromatic aberration, a filmic tone map and a colour grade.

`hud.js` draws the instrument: the header, the glass modules and their small
charts, the cards and the large figures. `scene.js` blurs the picture behind
each panel.

`render.js` is the rest: the replay clock, the highlight plan, the shots (cold
open, replay, close-ups, final), the camera (position, tilt, focus, aperture)
and the MP4 encoder (WebCodecs + mp4-muxer).

Fonts: Inter (SIL Open Font License) for everything, and KaTeX's math fonts
(from the KaTeX project, license in `vendor/fonts/`) for the formulas. MP4
packing: mp4-muxer (MIT, `vendor/`).
