import { describe, expect, it } from "vitest";
import { Book, type Fill, type Order, type Side } from "./book";
import { Market } from "./market";

describe("matching", () => {
  it("gives the best price first, then whoever came first", () => {
    const b = new Book();
    b.submit("sell", 5, 101, 1); b.submit("sell", 5, 100, 2); b.submit("sell", 5, 100, 3);
    const { fills, left } = b.submit("buy", 12, 101, 9);
    expect(fills.map((f) => [f.maker, f.price, f.qty])).toEqual([[2, 100, 5], [3, 100, 5], [1, 101, 2]]);
    expect(left).toBe(0);
    expect(b.depthAt("sell", 101)).toBe(3);
  });
  it("trades at the resting price and leaves the rest in the book", () => {
    const b = new Book();
    b.submit("buy", 4, 99, 1);
    const r = b.submit("sell", 10, 95, 2);
    expect(r.fills[0].price).toBe(99);
    expect([b.bestBid, b.bestAsk, b.depthAt("sell", 95)]).toEqual([null, 95, 6]);
  });
  it("never leaves a market order in the book", () => {
    const b = new Book();
    b.submit("sell", 3, 100, 1);
    expect(b.submit("buy", 10, null, 2)).toMatchObject({ id: null, left: 7 });
    expect(b.size).toBe(0);
  });
  it("loses time priority on cancel and re-entry", () => {
    const b = new Book();
    const first = b.submit("buy", 5, 100, 1).id!;
    b.submit("buy", 5, 100, 2);
    expect(b.cancel(first)).toBe(true);
    expect(b.cancel(first)).toBe(false);
    b.submit("buy", 5, 100, 1);
    expect(b.submit("sell", 5, 100, 3).fills[0].maker).toBe(2);
  });
  it("rejects sizes and prices that make no sense", () => {
    const b = new Book();
    expect(() => b.submit("buy", 0, 100, 1)).toThrow(RangeError);
    expect(() => b.submit("buy", 1, 10.5, 1)).toThrow(RangeError);
  });
});

/** Slow, obviously correct version: one list, sorted from scratch every time. */
class Naive {
  orders: Order[] = [];
  id = 1;
  submit(side: Side, qty: number, price: number | null, owner: number) {
    const fills: Fill[] = [];
    let left = qty;
    const against = this.orders.filter((o) => o.side !== side && (price === null || (side === "buy" ? o.price <= price : o.price >= price))).sort((a, b) => (side === "buy" ? a.price - b.price : b.price - a.price) || a.id - b.id);
    for (const o of against) {
      if (!left) break;
      const t = Math.min(left, o.qty);
      o.qty -= t; left -= t;
      fills.push({ price: o.price, qty: t, maker: o.owner, taker: owner, makerOrder: o.id, takerSide: side });
    }
    this.orders = this.orders.filter((o) => o.qty > 0);
    if (left && price !== null) this.orders.push({ id: this.id++, side, price, qty: left, owner });
    return fills;
  }
  cancel(id: number) { this.orders = this.orders.filter((o) => o.id !== id); }
}

describe("against a brute-force book", () => {
  it("agrees on 20,000 random orders and cancels, and is never crossed", () => {
    let s = 7;
    const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
    const fast = new Book();
    const slow = new Naive();
    for (let i = 0; i < 20000; i++) {
      if (r() < 0.25) { const id = Math.ceil(r() * slow.id); fast.cancel(id); slow.cancel(id); }
      else {
        const side: Side = r() < 0.5 ? "buy" : "sell";
        const price = r() < 0.15 ? null : 100 + Math.round((r() - 0.5) * 30) + (side === "buy" ? -3 : 3);
        const qty = Math.ceil(r() * 20);
        expect(fast.submit(side, qty, price, i).fills).toEqual(slow.submit(side, qty, price, i));
      }
      if (fast.bestBid !== null && fast.bestAsk !== null) expect(fast.bestBid).toBeLessThan(fast.bestAsk);
    }
    expect(fast.size).toBe(slow.orders.length);
  });
});

describe("market", () => {
  it("repeats exactly for the same seed", () => {
    const run = () => { const m = new Market(5); for (let i = 0; i < 300; i++) m.step(); return [m.last, m.book.size]; };
    expect(run()).toEqual(run());
  });
  it("keeps your cash and holding in step with your trades", () => {
    const m = new Market(1);
    const { fills } = m.trade("buy", 40, null);
    expect(m.you.qty).toBe(40);
    expect(m.you.cash).toBe(-fills.reduce((x, f) => x + f.qty * f.price, 0));
  });
  it("widens the spread when market makers leave", () => {
    const average = (on: boolean) => { const m = new Market(3); m.setMakers(on); let t = 0; for (let i = 0; i < 400; i++) { m.step(); t += m.spread ?? 40; } return t / 400; };
    expect(average(false)).toBeGreaterThan(average(true) * 1.5);
  });
  it("pushes the price down when a large seller works through the book", () => {
    const calm = new Market(9);
    const hit = new Market(9);
    hit.startWhale("sell", 4000);
    for (let i = 0; i < 120; i++) { calm.step(); hit.step(); }
    expect(hit.mid).toBeLessThan(calm.mid - 5);
  });
});
