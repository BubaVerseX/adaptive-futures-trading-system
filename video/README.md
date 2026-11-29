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
   final result.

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
  link is, how many strands, threads and needles there are so far, and a tag
  on the trade that just closed.
- **Side**: win rate, return per trade (size-weighted), the spread of trade
  results, how trades ended (pump.fun exits) or which strategy opened them
  (Bybit, from its logs), a live feed, and every day of the story as a cell
  (green or red by that day's result).
- **Bottom**: the P&L line (shape only), results by bot, the range per trade
  (worst · average · best, and pump.fun's average peak vs exit), and the most
  traded markets.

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
`--no-pump`, `--chrome`, `--no-open`, `--paper`.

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

Font: Inter (SIL Open Font License, in `vendor/fonts/`). MP4 packing:
mp4-muxer (MIT, `vendor/`).
