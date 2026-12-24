# Depthfield

**A working stock exchange in a browser tab, drawn as a landscape you can fly over.**

An order book is a queue at every price. Tables of numbers hide its shape. Depthfield runs a real matching engine with simulated traders and turns the queues into ridges: buyers on one side, sellers on the other, and trades in the valley between.

[**Fly over it**](https://abhigyanchaturvedi02.github.io/depthfield/)

![The order book as a 3D landscape](docs/screenshot.png)

## Things to try

- **Trade 3,000 at once.** The order eats through several prices, and the page tells you what that cost compared with the first price.
- **Send in a large seller.** Someone with 6,000 to sell and no patience wears down the buyers' ridges.
- **Send the market makers home.** The valley widens, and small orders start to move the price.
- **Look from above.** The same landscape becomes a depth heatmap over time.

## The matching engine

[`src/book.ts`](src/book.ts) follows price-time priority: best price first, then whoever arrived first. Trades happen at the resting order's price. It supports limit orders, market orders, partial fills and cancels.

The main test runs **20,000 random orders and cancels** through the engine and through a slow brute-force version that re-sorts everything each time. Every fill has to match, and the book must never be crossed.

## The traders

- **Four market makers** quote around a slowly moving fair value and lean their prices to work off what they hold.
- **A crowd** leaves patient orders further out, more thickly at round prices, and sometimes trades at once.
- **You**, with your holding and profit marked to the middle price.

## The drawing

The book is a 132 × 150 height field in a floating-point texture, and a vertex shader raises the ground from it. Each step adds one row at the front and slides history back, and the shader moves the ground smoothly between steps. The 3D code loads separately, so the market and the price ladder are usable first. With reduced motion turned on, nothing moves until you ask it to. Without WebGL, the ladder still works.

## Architecture

```
src/
  book.ts       matching engine
  market.ts     the population of traders
  book.test.ts  10 tests
  scene.ts      Three.js landscape and camera
  App.tsx       panels, trading and the clock
```

TypeScript (strict), React, Three.js and Vite.

## Run it

```bash
npm install
npm run dev
npm run check    # lint, tests, type check and production build
```

## Limits

Traders here are simple and prices are made up. It shows how order books behave, not how to trade.

## Licence

MIT
