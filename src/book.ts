/**
 * A limit order book with price-time priority, the rule most stock exchanges use.
 * The best price trades first, and at the same price whoever arrived first trades first. Prices are whole ticks.
 */

export type Side = "buy" | "sell";
export interface Order { id: number; side: Side; price: number; qty: number; owner: number }
export interface Fill { price: number; qty: number; maker: number; taker: number; makerOrder: number; takerSide: Side }

/** One side of the book. Prices are kept sorted best-first so matching only ever looks at the front. */
class Half {
  readonly levels = new Map<number, Order[]>();
  readonly depth = new Map<number, number>();
  private prices: number[] = [];
  private better: (a: number, b: number) => boolean;
  constructor(side: Side) { this.better = side === "buy" ? (a, b) => a > b : (a, b) => a < b; }

  get best(): number | null { return this.prices[0] ?? null; }

  add(o: Order) {
    const q = this.levels.get(o.price);
    if (q) q.push(o);
    else {
      this.levels.set(o.price, [o]);
      let lo = 0;
      let hi = this.prices.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (this.better(this.prices[mid], o.price)) lo = mid + 1; else hi = mid; }
      this.prices.splice(lo, 0, o.price);
    }
    this.depth.set(o.price, (this.depth.get(o.price) ?? 0) + o.qty);
  }

  /** Takes quantity out of a level and tidies up when an order or the whole level is used up. */
  reduce(o: Order, qty: number) {
    o.qty -= qty;
    const left = this.depth.get(o.price)! - qty;
    if (o.qty === 0) { const q = this.levels.get(o.price)!; q.splice(q.indexOf(o), 1); }
    if (left > 0) this.depth.set(o.price, left);
    else { this.depth.delete(o.price); this.levels.delete(o.price); this.prices.splice(this.prices.indexOf(o.price), 1); }
  }

  top(n: number): { price: number; qty: number }[] { return this.prices.slice(0, n).map((price) => ({ price, qty: this.depth.get(price)! })); }
}

export class Book {
  private bids = new Half("buy");
  private asks = new Half("sell");
  private orders = new Map<number, Order>();
  private next = 1;

  get bestBid() { return this.bids.best; }
  get bestAsk() { return this.asks.best; }
  get size() { return this.orders.size; }
  depthAt(side: Side, price: number) { return (side === "buy" ? this.bids : this.asks).depth.get(price) ?? 0; }
  top(side: Side, n: number) { return (side === "buy" ? this.bids : this.asks).top(n); }
  order(id: number): Readonly<Order> | undefined { return this.orders.get(id); }

  /** Sends an order. A null price is a market order: it takes what it can and never rests in the book. */
  submit(side: Side, qty: number, price: number | null, owner: number): { id: number | null; fills: Fill[]; left: number } {
    if (!Number.isInteger(qty) || qty <= 0) throw new RangeError("Quantity must be a whole number above zero.");
    if (price !== null && (!Number.isInteger(price) || price <= 0)) throw new RangeError("Price must be a whole number of ticks above zero.");
    const other = side === "buy" ? this.asks : this.bids;
    const fills: Fill[] = [];
    let left = qty;
    while (left > 0) {
      const best = other.best;
      if (best === null || (price !== null && (side === "buy" ? best > price : best < price))) break;
      const maker = other.levels.get(best)![0];
      const traded = Math.min(left, maker.qty);
      left -= traded;
      other.reduce(maker, traded);
      if (maker.qty === 0) this.orders.delete(maker.id);
      fills.push({ price: best, qty: traded, maker: maker.owner, taker: owner, makerOrder: maker.id, takerSide: side });
    }
    if (left === 0 || price === null) return { id: null, fills, left };
    const o: Order = { id: this.next++, side, price, qty: left, owner };
    (side === "buy" ? this.bids : this.asks).add(o);
    this.orders.set(o.id, o);
    return { id: o.id, fills, left };
  }

  cancel(id: number): boolean {
    const o = this.orders.get(id);
    if (!o) return false;
    (o.side === "buy" ? this.bids : this.asks).reduce(o, o.qty);
    this.orders.delete(id);
    return true;
  }
}
