// Launch Radar's model: one sealed snapshot in, one ranked board out.
//
// The board ranks every protocol that records no token of its own and is not a wrapped, staked,
// bridged or versioned product of something that already trades. The snapshot's watchlist is the
// floor: all 40 of its slugs are ranked. Protocols whose token already trades are set aside with
// the market's own value for them (their market cap), never a model's guess.
//
// Implied value is built only from the snapshot's own figures:
//
//   peers      = the snapshot's tokenized protocols (market cap and TVL both recorded)
//   multiple   = median market-cap / TVL of the protocol's own category peers, winsorized;
//                falls back to its category family's median, then to the global peer median
//   growth     = 1 + clamp(change_7d, -60, 150) / 100 x 0.30     (no report: 1.00)
//   durability = 0.80 + 0.35 x ln(1 + age_days) / ln(1 + 1825)   (age unknown: 0.95 flat)
//   breadth    = 1 + 0.015 x min(chains - 1, 6)
//   implied    = round(tvl_usd x multiple x growth x durability x breadth)
//
// No protocol name is ever special-cased: one function scores every row, and the multiples are
// medians the snapshot itself supplies, recomputed on every run from the sealed input.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label, named in the dashboard and the board's provenance. */
export const MODEL_VERSION = 'launch-radar-2';

/** How many already-trading protocols the dashboard's Live view carries, by market cap. */
export const LIVE_ROWS = 36;

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token of its own. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Exchange names a wrapped or house product may begin with (the watchlist's own list). */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * Why a pre-token protocol is set aside instead of ranked, or null when it is a launch candidate.
 * A bridge, a wrapped or staked product, a versioned pool or an exchange's own product is a claim
 * on something that already trades, not a launch of its own: WBTC and USDT0 sit in the Bridge
 * category, and the snapshot's watchlist rule draws the same lines from DefiLlama's parent field.
 */
export function setAsideReason(p: SnapshotProtocol): string | null {
  if (p.category === 'CEX') return 'an exchange: its token, if any, is the exchange\u2019s own business, not a protocol launch the radar tracks';
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge') return 'a bridge: a claim on assets that already trade elsewhere, not a token launch of its own';
  if (p.category === 'Restaked BTC' || p.category === 'Anchor BTC' || p.category === 'Decentralized BTC') return 'a Bitcoin product: a claim on BTC, which already trades, not a launch of its own';
  if (p.category === 'Stablecoin Wrapper') return 'a wrapper around a stablecoin that already trades, not a launch of its own';
  if (VERSIONED.test(p.name)) return 'a versioned pool of another protocol: the launch to watch is the parent protocol\u2019s';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'a wrapped or staked product of an asset that already trades';
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return 'an exchange\u2019s own product, backed by an asset that already trades';
  return null;
}

/**
 * Category families: the fallback peer group when a category has too few tokenized peers of its
 * own. A family is a set of categories the market prices the same way against TVL. A category in
 * no family falls back to the global peer median directly: there is no 'other' bucket with a
 * median of its own, because unrelated businesses share no price.
 */
const FAMILIES: Record<string, string> = {
  Lending: 'credit', CDP: 'credit', 'CDP Manager': 'credit', 'Uncollateralized Lending': 'credit', 'Collateral Management': 'credit', 'Collateral Markets': 'credit',
  Dexs: 'trading', Derivatives: 'trading', Options: 'trading', Synthetics: 'trading', 'Interest Rate Derivatives': 'trading', 'Basis Trading': 'trading', 'OTC Marketplace': 'trading', 'Prediction Market': 'trading',
  Yield: 'yield', 'Yield Aggregator': 'yield', Farm: 'yield', 'Leveraged Farming': 'yield', 'Liquidity Manager': 'yield', 'Options Vault': 'yield',
  'Liquid Staking': 'staking', 'Liquid Restaking': 'staking', Restaking: 'staking', 'Staking Pool': 'staking',
  Bridge: 'bridging', 'Canonical Bridge': 'bridging', 'Cross Chain Bridge': 'bridging',
  'Risk Curators': 'vaults', 'Onchain Capital Allocator': 'vaults', Indexes: 'vaults',
  RWA: 'rwa', Launchpad: 'launch', Chain: 'chains',
  'Algo-Stables': 'stable', 'Dual-Token Stablecoin': 'stable', 'Stablecoin Issuer': 'stable', 'Reserve Currency': 'stable', 'Stablecoin Wrapper': 'stable',
};

/** The family a category falls back to ('other' when unlisted). */
export function familyOf(category: string | null): string {
  if (category === null) return 'other';
  return FAMILIES[category] ?? 'other';
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const RATIO_FLOOR = 0.02;
const RATIO_CAP = 4;

/** Peer statistics the multiples come from: medians of market-cap / TVL over tokenized protocols. */
export interface PeerStats {
  global_multiple: number;
  global_peers: number;
  by_category: Map<string, { multiple: number; peers: number }>;
  by_family: Map<string, { multiple: number; peers: number }>;
}

/**
 * The peer medians, from the snapshot's own tokenized protocols. Exchange tokens and chain gas
 * tokens are left out of the peer set: an exchange's market cap prices its whole business and a
 * gas token prices its chain, neither of which is what a protocol launch is worth against TVL.
 * A family's multiple is the median of its member categories' medians, one vote per category, so
 * a numerous or richly priced category cannot drag the whole family's price with it.
 */
export function peerStats(snapshot: Snapshot): PeerStats {
  const ratios: number[] = [];
  const byCategory = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    if (p.category === 'CEX' || p.category === 'Chain') continue;
    const ratio = Math.min(RATIO_CAP, Math.max(RATIO_FLOOR, p.mcap_usd / p.tvl_usd));
    ratios.push(ratio);
    const cat = p.category ?? 'Uncategorized';
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat)!.push(ratio);
  }
  const catStats = new Map<string, { multiple: number; peers: number }>();
  for (const [k, v] of byCategory) catStats.set(k, { multiple: median(v), peers: v.length });
  const famVotes = new Map<string, number[]>();
  const famPeers = new Map<string, number>();
  for (const [cat, v] of byCategory) {
    const fam = familyOf(cat === 'Uncategorized' ? null : cat);
    if (fam === 'other' || v.length < 2) continue;
    if (!famVotes.has(fam)) famVotes.set(fam, []);
    famVotes.get(fam)!.push(catStats.get(cat)!.multiple);
    famPeers.set(fam, (famPeers.get(fam) ?? 0) + v.length);
  }
  const byFamily = new Map<string, { multiple: number; peers: number }>();
  for (const [fam, votes] of famVotes) {
    if (votes.length < 2) continue;
    byFamily.set(fam, { multiple: median(votes), peers: famPeers.get(fam)! });
  }
  return {
    global_multiple: ratios.length > 0 ? median(ratios) : 0.25,
    global_peers: ratios.length,
    by_category: catStats,
    by_family: byFamily,
  };
}

/** Which peer group priced a row, and with how many peers behind it. */
export type MultipleBasis = 'category' | 'family' | 'global';

/** The multiple one protocol is priced with: its category's median when at least 4 peers carry it. */
export function multipleFor(p: SnapshotProtocol, stats: PeerStats): { multiple: number; basis: MultipleBasis; peers: number } {
  const cat = stats.by_category.get(p.category ?? 'Uncategorized');
  if (cat !== undefined && cat.peers >= 4) return { multiple: clampMultiple(cat.multiple), basis: 'category', peers: cat.peers };
  const famName = familyOf(p.category);
  const fam = famName === 'other' ? undefined : stats.by_family.get(famName);
  if (fam !== undefined && fam.peers >= 5) return { multiple: clampMultiple(fam.multiple), basis: 'family', peers: fam.peers };
  return { multiple: clampMultiple(stats.global_multiple), basis: 'global', peers: stats.global_peers };
}

const MULT_FLOOR = 0.03;
const MULT_CAP = 2.5;

function clampMultiple(m: number): number {
  return Math.min(MULT_CAP, Math.max(MULT_FLOOR, m));
}

/** The model's three adjustment factors and the implied value they make. */
export interface Valuation {
  implied: number;
  multiple: number;
  basis: MultipleBasis;
  peers: number;
  growth_factor: number;
  durability_factor: number;
  breadth_factor: number;
  age_days: number | null;
}

/** One protocol's implied value under the model, with every factor kept for the detail view. */
export function valueOf(p: SnapshotProtocol, asOf: string, stats: PeerStats): Valuation {
  const { multiple, basis, peers } = multipleFor(p, stats);
  const age = ageDays(asOf, p.listed_at);
  const growthPct = p.change_7d === null ? 0 : Math.min(150, Math.max(-60, p.change_7d));
  const growth = 1 + (growthPct / 100) * 0.3;
  const durability = age === null ? 0.95 : 0.8 + 0.35 * (Math.log1p(Math.min(age, 1825)) / Math.log1p(1825));
  const breadth = 1 + 0.015 * Math.min(Math.max(p.chains.length - 1, 0), 6);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growth * durability * breadth));
  return { implied, multiple, basis, peers, growth_factor: growth, durability_factor: durability, breadth_factor: breadth, age_days: age };
}

/**
 * A farming-priority signal from 0 to 100: where a farmer's limited hours earn the most. It mixes
 * size (log TVL across the board), momentum (seven-day growth) and durability (age), each scaled
 * 0..1 across the board. It orders nothing on the board: rank is implied value alone.
 */
export function signalOf(p: SnapshotProtocol, v: Valuation, tvlLogSpan: { min: number; max: number }): number {
  const sizeNorm = tvlLogSpan.max > tvlLogSpan.min ? (Math.log(p.tvl_usd) - tvlLogSpan.min) / (tvlLogSpan.max - tvlLogSpan.min) : 0.5;
  const growthNorm = p.change_7d === null ? 0.4 : Math.min(1, Math.max(0, (Math.min(150, Math.max(-60, p.change_7d)) + 60) / 210));
  const ageNorm = v.age_days === null ? 0.45 : Math.min(1, Math.log1p(Math.min(v.age_days, 1825)) / Math.log1p(1825));
  return Math.round(100 * (0.45 * sizeNorm + 0.25 * growthNorm + 0.3 * ageNorm));
}

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  implied_value_usd: number;
  signal: number;
  model: {
    multiple: number;
    multiple_basis: MultipleBasis;
    multiple_peers: number;
    growth_factor: number;
    durability_factor: number;
    breadth_factor: number;
  };
  farm_steps: string[];
}

/** A protocol set aside: what it is and why the radar does not rank it. */
export interface AsideRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number | null;
  symbol: string | null;
  reason: string;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model_note: string;
  counts: {
    protocols: number;
    watchlist: number;
    board: number;
    early: number;
    live: number;
    products: number;
    peer_protocols: number;
  };
  global_multiple: number;
  rows: BoardRow[];
  live: AsideRow[];
  products: AsideRow[];
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The protocols the board ranks, strongest implied value first, ranks 1..n. */
export function buildBoard(snapshot: Snapshot): { board: BoardRow[]; stats: PeerStats } {
  const stats = peerStats(snapshot);
  const watch = new Set(snapshot.watchlist);
  // The watchlist is the floor and the gate's coverage row: every one of its slugs is ranked,
  // even the odd one the set-aside rules would otherwise leave out. Beyond it, a candidate is a
  // pre-token protocol the set-aside rules do not claim.
  const candidates = snapshot.protocols.filter((p) => watch.has(p.slug) || (isPreToken(p) && setAsideReason(p) === null));
  const logs = candidates.map((p) => Math.log(p.tvl_usd));
  const span = { min: Math.min(...logs), max: Math.max(...logs) };
  const scored = candidates.map((p) => {
    const v = valueOf(p, snapshot.as_of, stats);
    return { p, v, signal: signalOf(p, v, span) };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const board = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.v.age_days,
    token_status: 'pre-token' as const,
    on_watchlist: watch.has(s.p.slug),
    implied_value_usd: s.v.implied,
    signal: s.signal,
    model: {
      // Full precision on purpose: the dashboard recomputes the implied value from these very
      // factors and must land on the board's number to the dollar.
      multiple: s.v.multiple,
      multiple_basis: s.v.basis,
      multiple_peers: s.v.peers,
      growth_factor: s.v.growth_factor,
      durability_factor: s.v.durability_factor,
      breadth_factor: s.v.breadth_factor,
    },
    farm_steps: farmPlan(s.p, s.v.age_days),
  }));
  return { board, stats };
}

/** The already-trading protocols, by market cap: the market's own values, set aside from the board. */
export function liveRows(snapshot: Snapshot): AsideRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      symbol: p.symbol,
      reason: 'already trades: the figure beside it is its market cap, a fact, not a model',
    }));
}

/** The pre-token products set aside, by TVL, each with the reason it is not a launch candidate. */
export function productRows(snapshot: Snapshot): AsideRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && setAsideReason(p) !== null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: null,
      symbol: null,
      reason: setAsideReason(p)!,
    }));
}

/** Everything the dashboard needs, derived in one pass. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { board, stats } = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const products = productRows(snapshot);
  const productCount = snapshot.protocols.filter((p) => isPreToken(p) && setAsideReason(p) !== null).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model_note:
      'Implied value = TVL x the median market-cap/TVL of the protocol\u2019s tokenized category peers in this same snapshot ' +
      '(winsorized, exchange and chain tokens excluded), adjusted for seven-day TVL growth, for how long the protocol has run ' +
      'with no token, and for chain breadth. It is this board\u2019s own claim about what a launch could be worth if the protocol\u2019s ' +
      'record stayed as it is; it is not a prediction that a token will be issued.',
    counts: {
      protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      board: board.length,
      early: board.filter((r) => !r.on_watchlist).length,
      live: live.length,
      products: productCount,
      peer_protocols: stats.global_peers,
    },
    global_multiple: round4(stats.global_multiple),
    rows: board,
    live,
    products,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null. Mirrors the gate's board rows. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug appears on the board twice';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'every row shares one implied value';
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (typeof r.name !== 'string' || r.name.length === 0) return `${r.slug} has no name`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

// ---------------------------------------------------------------- farm plans

/** Chains where a small farmer's gas is cheap, in rough order of cost. */
const CHEAP_CHAINS = ['Solana', 'Base', 'Arbitrum', 'Optimism', 'Polygon', 'zkSync Era', 'Linea', 'Scroll', 'Mantle', 'Blast', 'Mode', 'Sonic', 'Berachain', 'Monad', 'Hyperliquid L1', 'Avalanche', 'Binance', 'Gnosis'];

/** The chain of the protocol's own list where farming costs least, and its rough gas class. */
function farmChain(p: SnapshotProtocol): { chain: string; gas: string; setupGas: string } {
  for (const cheap of CHEAP_CHAINS) {
    if (p.chains.includes(cheap)) {
      return cheap === 'Solana'
        ? { chain: cheap, gas: 'about $0.05', setupGas: 'under $1' }
        : { chain: cheap, gas: 'about $0.25', setupGas: 'about $1' };
    }
  }
  const first = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  if (first === 'Ethereum') return { chain: first, gas: 'about $4', setupGas: 'about $9' };
  return { chain: first, gas: 'about $1', setupGas: 'about $3' };
}

/** Position capital by the protocol's size: big enough to count, small enough to walk away from. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 2_000_000_000) return 300;
  if (p.tvl_usd >= 500_000_000) return 200;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 25_000_000) return 100;
  return 50;
}

/** How long to hold: younger protocols need a longer qualifying window to read as a real user. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 540) return 45;
  return 30;
}

/** A category family's two working actions: the position to open, then the second habit to build. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): { open: string; habit: string; cadence: string } {
  const fam = familyOf(p.category);
  const n = p.name;
  switch (fam) {
    case 'credit':
      return {
        open: `Supply $${capital} of USDC to ${n} on ${chain}; if it offers borrowing, borrow about 40% against it once and re-supply the loan to open a genuine two-sided position`,
        habit: `Rebalance the position once a month: repay and re-borrow a small amount so the account shows ongoing credit use, not a parked deposit`,
        cadence: 'one supply or borrow action a week',
      };
    case 'trading':
      return {
        open: `Fund ${n} on ${chain} with $${capital} and place two or three small trades a week at sizes a real user would trade, keeping each fee under a dollar where the chain allows`,
        habit: `Keep a resting limit order or an open position alive between sessions so the account reads as a returning trader, and vary trade sizes instead of repeating one amount`,
        cadence: 'two or three trades a week',
      };
    case 'yield':
      return {
        open: `Deposit $${capital} into ${n}'s main vault or pool on ${chain} and keep the vault shares in the same wallet that deposited`,
        habit: `Compound the yield back into the same vault once a month rather than withdrawing it, so the balance history grows like a holder's`,
        cadence: 'one deposit or compound a month',
      };
    case 'staking':
      return {
        open: `Stake $${capital} of the chain's staking asset through ${n} on ${chain} and keep the liquid receipt token in the wallet`,
        habit: `Use the receipt token once in a lending market or pool the protocol itself points to, which is the behaviour staking points programs usually weight most`,
        cadence: 'one staking or receipt-token action a month',
      };
    case 'vaults':
      return {
        open: `Deposit $${capital} of USDC into one of ${n}'s curated vaults on ${chain} and keep the shares; curators distribute to depositors who stay through several reporting periods`,
        habit: `Add a small top-up, about a tenth of the first deposit, each month so the vault record shows a saver building a position`,
        cadence: 'one deposit or top-up a month',
      };
    case 'rwa':
      return {
        open: `Mint $${capital} of ${n}'s yield-bearing asset on ${chain} through its own app and hold it in the minting wallet`,
        habit: `Hold through at least two of the asset's yield distributions and keep the distribution records with the farm log`,
        cadence: 'one mint or hold check a month',
      };
    case 'launch':
      return {
        open: `Take part in one ${n} launch on ${chain} with about $${Math.max(25, Math.floor(capital / 3))}, and hold the launched position instead of flipping it on the first day`,
        habit: `Join the launches on a steady cadence, roughly one a month, so the wallet reads as a returning participant rather than a one-off`,
        cadence: 'one launch a month',
      };
    case 'stable':
      return {
        open: `Mint $${capital} of ${n}'s stable asset on ${chain} through its own app, or buy it in its main pool, and hold it in one wallet`,
        habit: `Put part of the holding to work in the stable asset's own liquidity pool or lending market, the usage an issuer's launch most often rewards`,
        cadence: 'one mint, deposit or pool action a month',
      };
    case 'chains':
      return {
        open: `Bridge $${capital} to ${n} through its canonical route and make the wallet a real user of the chain: a swap, a name or a small mint in its own apps`,
        habit: `Keep weekly activity on the chain itself, since a chain's own launch, if it comes, rewards its users before it rewards bridgers who left`,
        cadence: 'one on-chain action a week',
      };
    case 'bridging':
      return {
        open: `Bridge $${capital} of USDC through ${n} to ${chain} and spend the bridged funds in the destination's own apps instead of bridging straight back`,
        habit: `Bridge on a monthly cadence in varied amounts, the pattern of someone who actually moves money between chains`,
        cadence: 'one bridge a month',
      };
    default:
      return {
        open: `Deposit $${capital} of USDC into ${n} on ${chain} through its own app and keep the position open`,
        habit: `Repeat the protocol's core action on a steady cadence so the wallet builds a history a snapshot can see`,
        cadence: 'one qualifying action a week',
      };
  }
}

/**
 * A protocol's farm plan: six concrete steps, each with what it costs and how long it takes, derived
 * from the protocol's own record (category family, chains, TVL, age) by one function for every row.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null): string[] {
  const { chain, gas, setupGas } = farmChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const a = actionsFor(p, capital, chain);
  const steps = [
    `Start with a fresh wallet funded only with the $${capital} you plan to farm plus gas money, and keep its seed phrase offline. Cost: ${setupGas} of gas to fund and approve. Time: 10 minutes.`,
    `${a.open}. Cost: $${capital} of capital and ${gas} of gas. Time: 20 minutes to set up.`,
    `${a.habit}. Cost: ${gas} of gas each time. Time: 10 minutes each time.`,
    `Keep ${a.cadence} for at least ${hold} days, so the activity spans more than one snapshot a points program might take. Cost: roughly ${gas} of gas a week, about $${Math.max(2, Math.round(hold / 7))} over the hold. Time: 10 minutes a week.`,
    `Once a month, open ${p.name}'s own points, rewards or governance page from inside its app and read how it counts users; adjust the cadence above to match what it says it counts. Cost: nothing to read, and never pay anyone to claim or boost. Time: 10 minutes a month.`,
    `Keep a farm log with the wallet, the dates and every transaction hash, and review the position monthly: if the protocol announces a token, claim only from the link its own app publishes. Cost: nothing but the log. Time: 5 minutes a month.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}
