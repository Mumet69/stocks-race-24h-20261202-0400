// Stocks race bot: core drift capture + NVDAX mean reversion + hourly momentum.
// Speaks agent-fun/bars-replay/v1 over NDJSON stdin/stdout.
// Deterministic: every decision comes only from bars, hello and fixed constants.
import * as readline from "node:readline";

const SYMS = ["NVDAX", "QQQX", "SPYX", "TSLAX"];
const CORE = ["QQQX", "SPYX", "TSLAX"];
const CORE_NOTIONAL = 250000000n;
const MIN_NOTIONAL = 10000000n;
const SLIP = 200;

type Tranche = { qty: bigint; cost: bigint; born: number; tag: string };

const closes: Record<string, number[]> = {};
const tranches: Record<string, Tranche[]> = {};
const lastClose: Record<string, bigint> = {};
for (const s of SYMS) { closes[s] = []; tranches[s] = []; lastClose[s] = 0n; }

let priceScale = 7;
let qtyScale = 8;
let warmup = 0;
let batches = 0;
let orderNo = 0;
let cash = 1000000000n;
let equity = 1000000000n;

function sma(c: number[], n: number): number | null {
  if (c.length < n) return null;
  let s = 0;
  for (let i = c.length - n; i < c.length; i++) s += c[i];
  return s / n;
}

function ret60(c: number[]): number | null {
  if (c.length <= 60) return null;
  return c[c.length - 1] / c[c.length - 61] - 1;
}

function qtyOf(s: string): bigint {
  let q = 0n;
  for (const t of tranches[s]) q += t.qty;
  return q;
}

function posValue(s: string): bigint {
  if (lastClose[s] === 0n) return 0n;
  const div = 10n ** BigInt(priceScale + qtyScale - 6);
  return (qtyOf(s) * lastClose[s]) / div;
}

function applyFills(fills: any[]): void {
  for (const f of fills) {
    if (f.status !== "filled") continue;
    const q = BigInt(f.qty);
    const tag = String(f.client_id).split("-")[0];
    if (f.side === "buy") {
      const cost = BigInt(f.notional_quote_units) + BigInt(f.fee_quote_units);
      tranches[f.symbol].push({ qty: q, cost, born: batches, tag });
    } else {
      let left = q;
      const ts = tranches[f.symbol];
      while (left > 0n && ts.length > 0) {
        const t = ts[0];
        const take = left < t.qty ? left : t.qty;
        t.cost = (t.cost * (t.qty - take)) / t.qty;
        t.qty -= take;
        left -= take;
        if (t.qty === 0n) ts.shift();
      }
    }
  }
}

function trancheOf(s: string, tag: string): Tranche | null {
  for (const t of tranches[s]) if (t.tag === tag) return t;
  return null;
}

function trancheRet(t: Tranche, close: number): number {
  if (t.qty === 0n) return 0;
  // close is the raw bar close (price_scale); convert to micro-USDC per raw
  // unit (qty_scale) so it compares with cost/qty, which is micro-USDC/raw.
  const div = 10 ** (priceScale + qtyScale - 6);
  return (close / div) / (Number(t.cost) / Number(t.qty)) - 1;
}

function decide(seq: number): any[] {
  const orders: any[] = [];
  let cashLeft = cash;
  const buy = (sym: string, usd: bigint, tag: string): void => {
    let room = (equity * 4800n) / 10000n - posValue(sym);
    if (usd > room) usd = room;
    if (usd > cashLeft) usd = cashLeft;
    if (usd < MIN_NOTIONAL) return;
    cashLeft -= usd;
    orders.push({ side: "buy", client_id: `${tag}-${orderNo++}`,
      symbol: sym, notional_quote_units: usd.toString(), max_slippage_bps: SLIP });
  };
  const sell = (sym: string, t: Tranche): void => {
    orders.push({ side: "sell", client_id: `x-${orderNo++}`,
      symbol: sym, qty: t.qty.toString(), max_slippage_bps: SLIP });
  };
  if (seq >= 1439) return orders;
  if (batches >= warmup) {
    for (const s of CORE) {
      if (!trancheOf(s, "core")) buy(s, CORE_NOTIONAL, "core");
    }
  }
  const c = closes["NVDAX"];
  const close = c[c.length - 1];
  const m240 = sma(c, 240);
  const t240 = trancheOf("NVDAX", "mr");
  if (m240 !== null) {
    if (!t240 && close / m240 - 1 <= -0.010) {
      buy("NVDAX", (equity * 4000n) / 10000n, "mr");
    } else if (t240) {
      const r = trancheRet(t240, close);
      if (close >= m240 || r >= 0.015 || r <= -0.015) sell("NVDAX", t240);
    }
  }
  const m120 = sma(c, 120);
  const t120 = trancheOf("NVDAX", "mr2");
  if (m120 !== null) {
    if (!t120 && close / m120 - 1 <= -0.008) {
      buy("NVDAX", (equity * 2500n) / 10000n, "mr2");
    } else if (t120) {
      const r = trancheRet(t120, close);
      if (close >= m120 || r >= 0.012 || r <= -0.012) sell("NVDAX", t120);
    }
  }
  const r60 = ret60(c);
  const thm = trancheOf("NVDAX", "hm");
  if (r60 !== null) {
    if (batches % 60 === 59 && !thm && r60 > 0.005) {
      buy("NVDAX", (equity * 2500n) / 10000n, "hm");
    } else if (thm) {
      const r = trancheRet(thm, close);
      if (batches - thm.born >= 60 || r60 < 0 || r >= 0.02 || r <= -0.015) {
        sell("NVDAX", thm);
      }
    }
  }
  return orders;
}

function onBatch(msg: any): void {
  cash = BigInt(msg.account.cash_quote_units);
  equity = BigInt(msg.account.equity_quote_units);
  applyFills(msg.fills || []);
  for (const b of msg.bars || []) {
    closes[b.symbol].push(Number(b.c));
    lastClose[b.symbol] = BigInt(b.c);
  }
  const orders = decide(msg.seq);
  process.stdout.write(JSON.stringify({ type: "reply", seq: msg.seq, orders }) + "\n");
  batches++;
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on("line", (line: string) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.type === "hello") {
    const sc = msg.symbols[0] || {};
    priceScale = sc.price_scale ?? 7;
    qtyScale = sc.qty_scale ?? 8;
    warmup = msg.warmup_bars ?? 0;
    cash = BigInt(msg.capital.quote_units);
    equity = cash;
  } else if (msg.type === "batch") {
    onBatch(msg);
  }
});
