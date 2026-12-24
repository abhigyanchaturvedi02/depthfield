import { Book, type Fill, type Side } from "./book";

/** A small population of traders sharing one book. Seeded, so a session can be repeated. */

export const YOU = 0;
const MAKERS = [1, 2, 3, 4];
const CROWD = 100;
const WHALE = 200;

export interface Position { qty: number; cash: number }
export interface Tick { fills: Fill[] }

export class Market {
  book = new Book();
  /** Slow-moving idea of what the asset is worth. Market makers quote around it. */
  fair = 5000;
  last = 5000;
  time = 0;
  makersOn = true;
  you: Position = { qty: 0, cash: 0 };
  yourOrders = new Set<number>();
  private quotes = new Map<number, number[]>();
  private stock = new Map<number, number>(MAKERS.map((m) => [m, 0]));
  private resting: { id: number; until: number }[] = [];
  private whale: { side: Side; left: number } | null = null;
  private a: number;

  constructor(seed = 42) {
    this.a = seed >>> 0;
    for (let i = 0; i < 60; i++) this.step();
  }

  private rand() {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.a ^ (this.a >>> 15), this.a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  private normal() { return Math.sqrt(-2 * Math.log(1 - this.rand())) * Math.cos(2 * Math.PI * this.rand()); }

  get mid() {
    const { bestBid: b, bestAsk: a } = this.book;
    return b !== null && a !== null ? (a + b) / 2 : this.last;
  }
  get spread() { const { bestBid: b, bestAsk: a } = this.book; return b !== null && a !== null ? a - b : null; }
  get whaleLeft() { return this.whale?.left ?? 0; }
  /** Your cash plus your holding at the current middle price, in ticks. */
  get pnl() { return this.you.cash + this.you.qty * this.mid; }

  private settle(fills: Fill[]) {
    for (const f of fills) {
      this.last = f.price;
      const buyer = f.takerSide === "buy" ? f.taker : f.maker;
      const seller = f.takerSide === "buy" ? f.maker : f.taker;
      for (const [who, sign] of [[buyer, 1], [seller, -1]] as const) {
        if (who === YOU) { this.you.qty += sign * f.qty; this.you.cash -= sign * f.qty * f.price; }
        if (this.stock.has(who)) this.stock.set(who, this.stock.get(who)! + sign * f.qty);
      }
      if (f.maker === YOU && !this.book.order(f.makerOrder)) this.yourOrders.delete(f.makerOrder);
    }
    return fills;
  }

  /** Your order. Returns what happened, for the message on screen. */
  trade(side: Side, qty: number, price: number | null) {
    const r = this.book.submit(side, qty, price, YOU);
    if (r.id !== null) this.yourOrders.add(r.id);
    this.pending.push(...this.settle(r.fills));
    return r;
  }
  cancelYours() { for (const id of this.yourOrders) this.book.cancel(id); this.yourOrders.clear(); }
  private pending: Fill[] = [];

  startWhale(side: Side, qty: number) { this.whale = { side, left: qty }; }

  setMakers(on: boolean) {
    this.makersOn = on;
    if (!on) for (const m of MAKERS) this.pull(m);
  }
  private pull(maker: number) { for (const id of this.quotes.get(maker) ?? []) this.book.cancel(id); this.quotes.delete(maker); }

  step(): Tick {
    this.time++;
    const fills: Fill[] = this.pending.splice(0);
    // Trading moves opinion: the fair value drifts towards where trades are happening.
    this.fair = Math.max(200, this.fair + this.normal() * 0.9 + (this.last - this.fair) * 0.03);

    if (this.makersOn) {
      // One maker requotes each step, leaning its prices to work off whatever it is holding.
      const m = MAKERS[this.time % MAKERS.length];
      this.pull(m);
      const lean = Math.max(-9, Math.min(9, this.stock.get(m)! / 260));
      const ids: number[] = [];
      for (let level = 0; level < 9; level++) {
        const gap = 1 + m * 0.6 + level * (1.5 + m * 0.35);
        const size = Math.round(18 + level * 9 + this.rand() * 26);
        for (const side of ["buy", "sell"] as const) {
          const price = Math.max(1, side === "buy" ? Math.floor(this.fair - lean - gap) : Math.ceil(this.fair - lean + gap));
          const r = this.book.submit(side, size, price, m);
          fills.push(...this.settle(r.fills));
          if (r.id !== null) ids.push(r.id);
        }
      }
      this.quotes.set(m, ids);
    }

    // The crowd leaves patient orders further out, more thickly at round prices, and now and then trades at once.
    for (let n = 0; n < 3; n++) {
      const side: Side = this.rand() < 0.5 ? "buy" : "sell";
      if (this.rand() < 0.2) { fills.push(...this.settle(this.book.submit(side, Math.ceil(this.rand() * 34), null, CROWD).fills)); continue; }
      const away = Math.ceil(-Math.log(1 - this.rand()) * 13) + 1;
      let price = Math.round(this.mid + (side === "buy" ? -away : away));
      if (this.rand() < 0.45) price = Math.round(price / 10) * 10;
      const r = this.book.submit(side, Math.ceil(10 + this.rand() * 45), Math.max(1, price), CROWD);
      fills.push(...this.settle(r.fills));
      if (r.id !== null) this.resting.push({ id: r.id, until: this.time + 40 + this.rand() * 260 });
    }
    this.resting = this.resting.filter((o) => { if (o.until > this.time) return true; this.book.cancel(o.id); return false; });

    if (this.whale) {
      const qty = Math.min(this.whale.left, 55);
      const r = this.book.submit(this.whale.side, qty, null, WHALE);
      fills.push(...this.settle(r.fills));
      this.whale.left -= qty - r.left;
      if (this.whale.left <= 0) this.whale = null;
    }
    return { fills };
  }
}
