import { useCallback, useEffect, useRef, useState } from "react";
import { Market, YOU } from "./market";
import type { Label, Scene, ViewName } from "./scene";
import { ThemeToggle } from "./ThemeToggle";
import type { Side } from "./book";

/** One tick is five paise. */
const TICK = 0.05;
const rupees = (ticks: number, d = 2) => `${ticks < 0 ? "−" : ""}₹${Math.abs(ticks * TICK).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const STEPS_PER_SECOND = 12;
const LEVELS = 6;

interface Snapshot { mid: number; spread: number | null; bids: { price: number; qty: number }[]; asks: { price: number; qty: number }[]; qty: number; pnl: number; open: number; makers: boolean; whale: number; tape: { id: number; price: number; qty: number; buy: boolean; you: boolean }[] }

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const market = useRef<Market>(null as unknown as Market);
  if (!market.current) market.current = new Market(Math.floor(Math.random() * 1e9));
  const scene = useRef<Scene | null>(null);
  const tape = useRef<Snapshot["tape"]>([]);
  const calm = useRef(matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [running, setRunning] = useState(!calm.current);
  const [view, setView] = useState<ViewName>("fly");
  const [flat, setFlat] = useState(false);
  const [labels, setLabels] = useState<Label[]>([]);
  const [say, setSay] = useState("");
  const [qty, setQty] = useState(100);
  const [limit, setLimit] = useState("");

  const read = useCallback((): Snapshot => {
    const m = market.current;
    return { mid: m.mid, spread: m.spread, bids: m.book.top("buy", LEVELS), asks: m.book.top("sell", LEVELS), qty: m.you.qty, pnl: m.pnl, open: m.yourOrders.size, makers: m.makersOn, whale: m.whaleLeft, tape: tape.current };
  }, []);
  const [s, setS] = useState<Snapshot>(read);

  const advance = useCallback(() => {
    const m = market.current;
    const { fills } = m.step();
    if (fills.length) tape.current = [...fills.map((f, i) => ({ id: m.time * 100 + i, price: f.price, qty: f.qty, buy: f.takerSide === "buy", you: f.maker === YOU || f.taker === YOU })).reverse(), ...tape.current].slice(0, 9);
    scene.current?.push(m, fills);
  }, []);

  useEffect(() => {
    let stop = () => {};
    let gone = false;
    // The 3D code is most of the download, so the market and the ladder start without waiting for it.
    void import("./scene").then(({ Scene: Landscape }) => {
      if (gone) return;
      const live = new Landscape(canvas.current!, market.current, calm.current);
      scene.current = live;
      const paint = () => { live.theme(getComputedStyle(document.documentElement)); live.draw(0); };
      paint();
      // Fill the landscape with history so it never opens on an empty plain.
      for (let i = 0; i < 150; i++) { const { fills } = market.current.step(); live.push(market.current, fills); }
      const size = () => { const r = box.current!.getBoundingClientRect(); live.resize(r.width, r.height); live.draw(0); setLabels(live.labels(r.width, r.height, (p) => rupees(p, 0))); };
      size();
      live.view("fly", true);
      size();
      const ro = new ResizeObserver(size);
      ro.observe(box.current!);
      const mo = new MutationObserver(paint);
      mo.observe(document.documentElement, { attributeFilter: ["data-theme"] });
      setS(read());
      stop = () => { ro.disconnect(); mo.disconnect(); live.dispose(); scene.current = null; };
    }).catch(() => { if (!gone) setFlat(true); });
    return () => { gone = true; stop(); };
  }, [read]);

  useEffect(() => {
    let frame = 0;
    let before = performance.now();
    let owed = 0;
    let shown = 0;
    let visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(box.current!);
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      const dt = Math.min(200, now - before);
      before = now;
      if (running) {
        owed += (dt / 1000) * STEPS_PER_SECOND;
        while (owed >= 1) { advance(); owed--; }
      }
      if (visible) scene.current?.draw(owed);
      if (now - shown > 110) {
        shown = now;
        if (running) setS(read());
        const r = box.current!.getBoundingClientRect();
        if (scene.current && visible) setLabels(scene.current.labels(r.width, r.height, (p) => rupees(p, 0)));
      }
    };
    frame = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(frame); io.disconnect(); };
  }, [running, advance, read]);

  const trade = (side: Side) => {
    if (!Number.isInteger(qty) || qty < 1 || qty > 5000) { setSay("Enter a quantity from 1 to 5,000."); return; }
    const price = limit.trim() ? Math.round(Number(limit) / TICK) : null;
    if (price !== null && (!Number.isFinite(price) || price <= 0)) { setSay("Enter a price in rupees, or leave it empty to trade at once."); return; }
    const best = side === "buy" ? market.current.book.bestAsk : market.current.book.bestBid;
    const { fills, left, id } = market.current.trade(side, qty, price);
    const done = fills.reduce((n, f) => n + f.qty, 0);
    const word = side === "buy" ? "Bought" : "Sold";
    if (!done) setSay(id !== null ? `Your order for ${qty} is waiting at ${rupees(price!)}.` : "Nobody was there to trade with.");
    else {
      const avg = fills.reduce((n, f) => n + f.qty * f.price, 0) / done;
      const slip = best === null ? 0 : Math.abs(avg - best);
      setSay(`${word} ${done} at ${rupees(avg)} on average.${slip >= 0.5 ? ` That is ${rupees(slip)} worse than the first price, because the order used up more than one level.` : ""}${left && id !== null ? ` ${left} more are waiting.` : ""}`);
    }
    setS(read());
  };

  const most = Math.max(...s.bids.map((l) => l.qty), ...s.asks.map((l) => l.qty), 1);
  const ladder = (rows: Snapshot["bids"], side: Side) => rows.map((l) => <tr key={l.price} className={side}><td>{rupees(l.price)}</td><td><i style={{ width: `${(l.qty / most) * 100}%` }} /><b>{l.qty}</b></td></tr>);

  return (
    <>
      <main>
        <div className="stage">
          <header>
            <div><h1>Depthfield</h1><p>Every ridge is a queue of orders waiting to trade. <span className="buy">Buyers</span> stand on the left, <span className="sell">sellers</span> on the right, and trades happen in the valley between them.</p></div>
            <ThemeToggle />
          </header>
        <div className="land" ref={box}>
          {flat ? <p className="flat">This browser can’t draw in 3D, so the landscape is off. The market and the price ladder still work.</p> : <canvas ref={canvas} aria-label="Order book landscape. Price runs left to right, time runs away from you and height is the quantity waiting at each price." role="img" />}
          {!flat && labels.map((l, i) => l.show && <span key={i} className="tick" style={{ left: l.x, top: l.y }}>{l.text}</span>)}
          <div className="controls">
            <button type="button" className="play" onClick={() => setRunning(!running)}>{running ? "Pause market" : "Run market"}</button>
            {!running && <button type="button" onClick={() => { advance(); scene.current?.draw(0); setS(read()); }}>One step</button>}
            {!flat && <div role="group" aria-label="Camera">{([["fly", "Fly over"], ["above", "From above"], ["front", "Face on"]] as const).map(([v, label]) => <button type="button" key={v} aria-pressed={view === v} onClick={() => { setView(v); scene.current?.view(v); }}>{label}</button>)}</div>}
          </div>
        </div>
        </div>

        <div className="deck">
          <section aria-label="Order book">
            <p className="price"><strong>{rupees(s.mid)}</strong><span>{s.spread === null ? "One side of the book is empty" : `Gap of ${rupees(s.spread)} between best buyer and seller`}</span></p>
            <table className="ladder"><thead><tr><th scope="col">Price</th><th scope="col">Waiting</th></tr></thead><tbody>{ladder([...s.asks].reverse(), "sell")}</tbody><tbody>{ladder(s.bids, "buy")}</tbody></table>
          </section>

          <section>
            <h2>Trade against them</h2>
            <form onSubmit={(e) => e.preventDefault()}>
              <label>Quantity<input type="number" min={1} max={5000} step={10} value={Number.isNaN(qty) ? "" : qty} onChange={(e) => setQty(e.target.valueAsNumber)} /></label>
              <label>Limit price in ₹<input inputMode="decimal" placeholder="Any price" value={limit} onChange={(e) => setLimit(e.target.value)} /></label>
              <button type="button" className="buy-b" onClick={() => trade("buy")}>Buy</button><button type="button" className="sell-b" onClick={() => trade("sell")}>Sell</button>
            </form>
            <p className="say" role="status">{say || "Try 100, then 3,000. A big order eats through several prices and costs you more."}</p>
            <dl><div><dt>You hold</dt><dd>{s.qty.toLocaleString("en-IN").replace("-", "−")}</dd></div><div><dt>Profit or loss</dt><dd>{rupees(s.pnl)}</dd></div><div><dt>Orders waiting</dt><dd>{s.open}{s.open > 0 && <button type="button" onClick={() => { market.current.cancelYours(); setS(read()); setSay("Your waiting orders are cancelled."); }}>Cancel</button>}</dd></div></dl>
          </section>

          <section>
            <h2>Break something</h2>
            <ul className="events">
              <li><button type="button" disabled={s.whale > 0} onClick={() => { market.current.startWhale("sell", 6000); setS(read()); setRunning(true); }}>{s.whale > 0 ? `${s.whale.toLocaleString("en-IN")} left to sell` : "Send in a large seller"}</button><p>Someone has 6,000 to sell and can’t wait. Watch the buyers’ ridges get worn down.</p></li>
              <li><button type="button" aria-pressed={!s.makers} onClick={() => { market.current.setMakers(!s.makers); setS(read()); setRunning(true); }}>{s.makers ? "Send market makers home" : "Bring market makers back"}</button><p>Four dealers keep prices close together. Without them the valley widens and small orders move the price.</p></li>
            </ul>
          </section>

          <section>
            <h2>Latest trades</h2>
            <ul className="tape">{s.tape.map((t) => <li key={t.id} className={t.buy ? "buy" : "sell"}><span>{t.buy ? "Buyer" : "Seller"} took</span><b>{t.qty}</b><span>at {rupees(t.price)}</span>{t.you && <em>you</em>}</li>)}</ul>
          </section>
        </div>
      </main>
      <footer>Built by <a href="https://github.com/abhigyanchaturvedi02">Abhigyan Chaturvedi</a>. A simulation with made-up traders and prices. <a href="https://github.com/abhigyanchaturvedi02/depthfield">Source</a> · <a href="privacy/">Privacy</a></footer>
    </>
  );
}
