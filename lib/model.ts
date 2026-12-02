// Token Radar 的估值模型：Comps-Calibrated（可比倍数校准），radar-2-comps。
//
// 板子只排未发币协议（watchlist 全覆盖，再加 early 行），已发币协议不进板子，
// 只用来校准倍数：对每个 category，取已发币协议的 mcap / tvl，去尾后取中位数，
// 就是这个 category 的可比倍数。没有哪个协议会被特殊对待：同一个公式算所有行。
//
//   multiple(category) = 去尾中位数（样本 < 3 用全局中位数），钳制到 [0.10, 3.00]
//   growthMult         = 1 + clamp(change_7d, -60, 120) / 100 x 0.5
//   maturityMult       = 0.6 + min(age_days, 1095) / 1095 x 0.4（age 未知按 365 天）
//   implied            = max(1, round(tvl_usd x multiple x growthMult x maturityMult))
//
// 去尾：按倍数从小到大排，去掉最高与最低各 10%（向下取整），剩下取中位数。
// 排序并列一律按 slug 字母序断，同一快照、同一模型下结果完全确定。

/** 快照里一个协议的记录：密封输入带有的十个字段。 */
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

/** 整份快照文档。 */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** 一个 category 的可比倍数校准结果。n 是原始样本数；median / p25 / p75 取自去尾后的样本。 */
export interface CompsEntry {
  category: string;
  n: number;
  median: number;
  p25: number;
  p75: number;
  multiple: number;
}

/** 整张可比倍数表：按 category 字母序的条目、全局兜底倍数、进池的协议数。 */
export interface CompsTable {
  entries: CompsEntry[];
  fallback_multiple: number;
  pool_size: number;
}

/** 模型版本：仪表盘与规则引用它。 */
export const MODEL_VERSION = 'radar-2-comps';

/** 板子上限：watchlist 40 行 + early 行；early 不再凑满，板子实际行数由严格口径决定（本快照约 178 行），≥ 100 行即合规。 */
export const BOARD_ROWS = 300;

/** early 行原目标数：三档补满逻辑已删，此常量不再是目标，仅作历史口径留存。 */
export const EARLY_ROWS = 260;

/** Live 视图带的已发币协议数，按市值降序。 */
export const LIVE_ROWS = 24;

/** 可比倍数的钳制区间。 */
export const MULTIPLE_FLOOR = 0.1;
export const MULTIPLE_CAP = 3.0;

/** 增长与成熟度的常量：与 data.js 里 model 字段的口径一致。 */
export const MODEL = {
  version: MODEL_VERSION,
  multiple_mode: 'comps-calibrated',
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
} as const;

/** 一个农场步骤：动作、成本、耗时。 */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** board.json 里的一行。 */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token' | 'versioned-pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** data.js 里 board 的精简行：农场计划在页面里另行生成。 */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  base_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  watchlist: boolean;
}

/** 一个已发币协议：板子只报市场的市值，不给模型估值。 */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** 一个对数分档：标签与行数。 */
export interface Bucket {
  label: string;
  count: number;
}

/** data.js 里 window.RADAR 的完整结构：仪表盘按这个约定渲染，字段名不许单方面改。 */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: {
    version: string;
    multiple_mode: string;
    growth_weight: number;
    growth_floor: number;
    growth_cap: number;
    maturity_floor: number;
    maturity_range: number;
    maturity_days: number;
    unknown_age_days: number;
    fallback_multiple: number;
  };
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  comps: CompsEntry[];
  comps_pool_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  dist: { implied_buckets: Bucket[]; tvl_buckets: Bucket[] };
  stats: {
    total_implied_usd: number;
    median_implied_usd: number;
    top10_share_pct: number;
    watchlist_median_tvl_usd: number;
  };
}

/** 快照不是这个模型能算的形状。 */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** 有限数，否则取 fallback。 */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 保留 4 位小数。 */
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** clamp 到 [lo, hi]。 */
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** 从 `from` 到 `to` 的整天数，不小于 0；任一日期缺失或非法返回 null。 */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** 已排好序的样本的中位数；空样本返回 null。 */
function medianOf(sorted: number[]): number | null {
  const n = sorted.length;
  if (n === 0) return null;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** 已排好序的样本的 q 分位数（线性插值）；空样本返回 null。 */
function quantileOf(sorted: number[], q: number): number | null {
  const n = sorted.length;
  if (n === 0) return null;
  if (n === 1) return sorted[0]!;
  const pos = q * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** 去尾：去掉最高与最低各 10%（向下取整），返回剩下的已排序样本。 */
function trimmed(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const k = Math.floor(sorted.length * 0.1);
  return sorted.slice(k, sorted.length - k);
}

/** slug 字母序：所有排序的并列断法。 */
const bySlug = (a: { slug: string }, b: { slug: string }): number => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

/**
 * 可比倍数表：已发币协议（mcap_usd 与 tvl_usd 都大于 0）按 category 分组算 mcap / tvl。
 * 每组去尾后取中位数作倍数，样本 < 3 的组用全局中位数兜底；倍数一律钳制到 [0.10, 3.00]。
 * 全局中位数是全部比率合池去尾后的中位数，同样钳制。
 */
export function buildComps(snapshot: Snapshot): CompsTable {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0 || p.mcap_usd <= 0) continue;
    if (p.category === null) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    all.push(ratio);
    const list = byCategory.get(p.category);
    if (list === undefined) byCategory.set(p.category, [ratio]);
    else list.push(ratio);
  }
  const globalMedian = medianOf(trimmed(all)) ?? 1;
  const fallback = clamp(round4(globalMedian), MULTIPLE_FLOOR, MULTIPLE_CAP);
  const entries: CompsEntry[] = [...byCategory.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([category, ratios]) => {
      const sample = trimmed(ratios);
      const median = medianOf(sample) ?? fallback;
      const p25 = quantileOf(sample, 0.25) ?? median;
      const p75 = quantileOf(sample, 0.75) ?? median;
      const multiple = ratios.length < 3 ? fallback : clamp(round4(median), MULTIPLE_FLOOR, MULTIPLE_CAP);
      return { category, n: ratios.length, median: round4(median), p25: round4(p25), p75: round4(p75), multiple };
    });
  return { entries, fallback_multiple: fallback, pool_size: all.length };
}

/** 一个 category 的倍数：表里没有（或 category 为空）就用全局兜底倍数。 */
export function multipleFor(category: string | null, comps: CompsTable): number {
  if (category === null) return comps.fallback_multiple;
  const entry = comps.entries.find((e) => e.category === category);
  return entry === undefined ? comps.fallback_multiple : entry.multiple;
}

/** 一个协议在可比倍数模型下的三个乘数与隐含估值。 */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  comps: CompsTable,
): { implied: number; baseMultiple: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const baseMultiple = multipleFor(protocol.category, comps);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = clamp(rawGrowth, MODEL.growth_floor, MODEL.growth_cap);
  const growthMult = 1 + (growthPct / 100) * MODEL.growth_weight;
  const ageForModel = age ?? MODEL.unknown_age_days;
  const maturityMult =
    MODEL.maturity_floor + (Math.min(Math.max(ageForModel, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * baseMultiple * growthMult * maturityMult));
  return { implied, baseMultiple, growthPct, growthMult, maturityMult, age };
}

/** 名字末尾带版本号（如 V2、V3、2.0）：是另一协议的版本池，不是独立协议。 */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** 协议是否完全没有发币记录。 */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** 板子可排的协议：未发币（pre-token），且与 watchlist 同款排除口径——
 * category 不在桥/包装/质押类与 CEX 之列；名字不含 whole word wrapped / staked /
 * staking（不分大小写）；名字不以交易所名开头；名字不带版本后缀。
 * 已发币代币的包装/桥接产品（如 WBTC 类）由此挡在板子之外。 */
const EXCLUDED_CATEGORIES = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);
const WRAPPED_OR_STAKED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !EXCLUDED_CATEGORIES.has(p.category ?? '') &&
    !WRAPPED_OR_STAKED.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name) &&
    !VERSIONED.test(p.name)
  );
}

/** 按 slug 取协议。 */
function bySlugMap(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** 按 TVL 降序、slug 升序：early 行的取法。 */
function byTvlDesc(a: SnapshotProtocol, b: SnapshotProtocol): number {
  return b.tvl_usd - a.tvl_usd || bySlug(a, b);
}

/**
 * 板子：watchlist 40 个全覆盖，再加 early 行——只取符合严格口径（isRankable）
 * 且 TVL 低于 floor 的协议，全部取完，不再补满。没有三档补齐：二档（同规则但
 * TVL 在 floor 之上）与三档（名字带版本后缀）均已删除，已发币代币的包装/桥接
 * 产品不再以任何一档混进板子。板子行数 = watchlist + early（本快照约 178 行），
 * ≥ 100 行即合规，不凑 300 行。
 */
export function buildBoard(snapshot: Snapshot, comps: CompsTable): BoardRow[] {
  const index = bySlugMap(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  const chosenWatchlist = new Set<string>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) {
      chosen.set(slug, p);
      chosenWatchlist.add(slug);
    }
  }
  const take = (pool: SnapshotProtocol[]): void => {
    for (const p of pool) {
      if (chosen.size >= BOARD_ROWS) return;
      if (!chosen.has(p.slug)) chosen.set(p.slug, p);
    }
  };
  const rest = snapshot.protocols.filter((p) => !chosen.has(p.slug));
  take(rest.filter((p) => isRankable(p) && p.tvl_usd < snapshot.floor_usd).sort(byTvlDesc));

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, comps);
    return { p, ...v, versioned: VERSIONED.test(p.name) };
  });
  scored.sort((a, b) => b.implied - a.implied || bySlug(a.p, b.p));
  // 严格递减：并列时把后一行的值调低 1 美元（仍大于 0，顺序不变），逐行走完可处理连锁并列。
  // 退化情形：前一行已是 $1 时再减会跌破下限 1，这种值不减、留给板子自检 loud fail，
  // 而不是悄悄造出一个 0 或负的估值。
  for (let i = 1; i < scored.length; i++) {
    const prev = scored[i - 1]!;
    const cur = scored[i]!;
    if (cur.implied >= prev.implied) cur.implied = Math.max(1, prev.implied - 1);
  }
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: s.versioned ? 'versioned-pre-token' : 'pre-token',
    watchlist: chosenWatchlist.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: s.baseMultiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** 一步写成一串：动作、成本、耗时，卡在 20..600 字符之间。 */
export function stepText(step: FarmStep): string {
  let s = `${step.text} 成本：${step.cost}。耗时：${step.time}。`;
  if (s.length > 600) s = `${s.slice(0, 596)}...。`;
  if (s.length < 20) s = `${s}完成后在协议官方页面核对一次仓位。`;
  return s;
}

/** 协议提到的第一条链，没有就用中性说法。 */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : '其主链';
}

/** 一笔农场仓位要多少本金，按协议自身的 TVL 分档。 */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** 持有多久，按协议年龄：越年轻，给的达标窗口越长。 */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** 按 category 分支的动作：每类只写它自己的参与方式。 */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `在 ${chain} 上向 ${name} 存入 $${capital} 的 USDC 参与借贷，并保持仓位敞开。`;
  if (c.includes('dex') || c.includes('leveraged farm') || c.includes('liquidity manager')) return `在 ${chain} 上为 ${name} 的主交易池提供 $${capital} 流动性做市，并保持仓位敞开。`;
  if (c.includes('bridge')) return `经 ${name} 把 $${capital} 的 USDC 跨链到 ${chain}，再到目标链上使用这笔资金。`;
  if (c.includes('staking') || c.includes('restak')) return `经 ${name} 质押 $${capital} 的链上质押资产，收好质押凭证。`;
  if (c.includes('perpetual') || c.includes('derivative')) return `向 ${name} 存入 $${capital} 的 USDC 作保证金，开一笔小额对冲仓位。`;
  if (c.includes('prediction')) return `向 ${name} 充值 $${capital}，参与一笔预测市场下注。`;
  if (c.includes('curator') || c.includes('allocator')) return `把 $${capital} 存入 ${name} 在 ${chain} 上的金库，持有份额凭证。`;
  if (c.includes('rwa')) return `在 ${chain} 上经 ${name} 铸造 $${capital} 的收益资产并持有。`;
  if (c.includes('stable')) return `在 ${chain} 上经 ${name} 铸造或存入 $${capital} 的稳定资产。`;
  if (c.includes('insurance')) return `在 ${chain} 上向 ${name} 购买 $${capital} 的保障，保留保单。`;
  return `在 ${chain} 上向 ${name} 存入 $${capital} 的 USDC，并保持仓位敞开。`;
}

/**
 * 一个协议的农场计划：六步，每步都是动作加成本与耗时，只从协议自身的记录
 * （category、链、TVL、年龄）推导，不写任何协议名的白名单。
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: '新建一个只放本次农场资金的钱包，把助记词抄在纸上离线保存，绝不截图、绝不发给任何人。',
      cost: '首笔交易 gas 不到 $3',
      time: '5 分钟',
    },
    {
      text: action,
      cost: `$${capital} 本金，gas 约 $${capital >= 150 ? 8 : 4}`,
      time: '15 分钟完成',
    },
    {
      text: '每周做一次有效操作，例如再存入、借款、兑换或投票，让钱包保持活跃。',
      cost: '每周 gas 约 $2',
      time: '每周 10 分钟',
    },
    {
      text: `仓位至少持有 ${hold} 天，让这段活跃覆盖不止一次快照。`,
      cost: `$${capital} 本金留在仓位里`,
      time: `${hold} 天`,
    },
    {
      text: '领奖励前先打开协议官方页面公布的积分或奖励入口，只从官方链接领取，绝不为领取付费。',
      cost: '查询免费，领取不付费',
      time: '10 分钟',
    },
    {
      text: '把钱包地址、日期和每笔交易记进农场日志，方便复盘或退出。',
      cost: '只花记账时间',
      time: '5 分钟',
    },
  ];
}

/** Live 视图：已发币、非 CEX 的协议按市值降序。 */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || bySlug(a, b))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** 板子一行写进 data.js 的精简形式。 */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    base_multiple: row.model.base_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    watchlist: row.watchlist,
  };
}

/** 美元简写：$950、$12K、$1.2M、$3.4B。 */
function compactUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(n >= 10_000_000_000 ? 0 : 1).replace(/\.0$/, '')}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000)}K`;
  return `$${Math.round(n)}`;
}

/** 一组正数按对数均分 8 档：每档 {label, count}，最后一档含最大值。 */
export function logBuckets(values: number[]): Bucket[] {
  const positive = values.filter((v) => v > 0).sort((a, b) => a - b);
  const empty: Bucket[] = Array.from({ length: 8 }, (_, i) => ({ label: `档 ${i + 1}`, count: 0 }));
  if (positive.length === 0) return empty;
  const min = positive[0]!;
  const max = positive[positive.length - 1]!;
  if (max <= min) {
    empty[0]!.count = positive.length;
    empty[0]!.label = compactUsd(min);
    return empty;
  }
  const lo = Math.log10(min);
  const hi = Math.log10(max);
  const edges = Array.from({ length: 9 }, (_, i) => Math.pow(10, lo + ((hi - lo) * i) / 8));
  const buckets: Bucket[] = edges.slice(0, 8).map((edge, i) => ({ label: `${compactUsd(edge)}–${compactUsd(edges[i + 1]!)}`, count: 0 }));
  for (const v of positive) {
    const slot = Math.min(7, Math.floor(((Math.log10(v) - lo) / (hi - lo)) * 8));
    buckets[slot]!.count += 1;
  }
  return buckets;
}

/** 仪表盘要的全部数据：板子、Live 集、可比倍数表、分布与汇总。 */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData; comps: CompsTable } {
  const comps = buildComps(snapshot);
  const board = buildBoard(snapshot, comps);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.watchlist).length;
  const implied = board.map((r) => r.implied_value_usd);
  const total = implied.reduce((a, b) => a + b, 0);
  const sortedImplied = [...implied].sort((a, b) => a - b);
  const mid = Math.floor(sortedImplied.length / 2);
  const medianImplied =
    sortedImplied.length % 2 === 1 ? sortedImplied[mid]! : Math.round((sortedImplied[mid - 1]! + sortedImplied[mid]!) / 2);
  const top10 = implied.slice(0, 10).reduce((a, b) => a + b, 0);
  const watchlistTvl = board
    .filter((r) => r.watchlist)
    .map((r) => r.tvl_usd)
    .sort((a, b) => a - b);
  const wmid = Math.floor(watchlistTvl.length / 2);
  const watchlistMedianTvl =
    watchlistTvl.length % 2 === 1 ? watchlistTvl[wmid]! : Math.round((watchlistTvl[wmid - 1]! + watchlistTvl[wmid]!) / 2);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: {
      version: MODEL.version,
      multiple_mode: MODEL.multiple_mode,
      growth_weight: MODEL.growth_weight,
      growth_floor: MODEL.growth_floor,
      growth_cap: MODEL.growth_cap,
      maturity_floor: MODEL.maturity_floor,
      maturity_range: MODEL.maturity_range,
      maturity_days: MODEL.maturity_days,
      unknown_age_days: MODEL.unknown_age_days,
      fallback_multiple: comps.fallback_multiple,
    },
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    comps: comps.entries,
    comps_pool_size: comps.pool_size,
    rows: board.map(radarRow),
    live,
    dist: {
      implied_buckets: logBuckets(implied),
      tvl_buckets: logBuckets(board.map((r) => r.tvl_usd)),
    },
    stats: {
      total_implied_usd: total,
      median_implied_usd: medianImplied,
      top10_share_pct: total === 0 ? 0 : Math.round((top10 / total) * 10000) / 100,
      watchlist_median_tvl_usd: watchlistMedianTvl,
    },
  };
  return { board, radar, comps };
}

/** 快照文件文本解析成 Snapshot，形状不对就拒绝。 */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json 不是 JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json 不是一个 JSON 对象');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json 没有 as_of 日期');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json 没有 source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json 没有 floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json 没有 protocols 数组');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json 没有 watchlist（slug 列表）');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json 的第 ${i} 个协议不是对象`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json 的第 ${i} 个协议缺 slug、name 或 TVL`);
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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** 快照里出现重复 slug：同名协议会互相覆盖，排序与覆盖都不可信，直接拒绝。 */
export function assertUniqueSlugs(snapshot: Snapshot): void {
  const seen = new Set<string>();
  for (const p of snapshot.protocols) {
    if (seen.has(p.slug)) throw new SnapshotError(`snapshot.json 里 slug ${p.slug} 出现了两次`);
    seen.add(p.slug);
  }
}

/** 板子为什么过不了关：watchlist 覆盖、行数、rank 连续、隐含估值严格递减、农场步骤。 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `板子缺 ${missing.length} 个 watchlist：${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `板子只有 ${board.length} 行，不到 100 行`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} 处是 ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd >= board[i - 1]!.implied_value_usd) {
      return `第 ${i + 1} 行的隐含估值 $${board[i]!.implied_value_usd} 不低于第 ${i} 行的 $${board[i - 1]!.implied_value_usd}`;
    }
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `全部 ${board.length} 行隐含估值都是 $${board[0]!.implied_value_usd}：排不出名次`;
  }
  for (const r of board) {
    if (r.farm_steps.length !== 6) return `${r.slug} 有 ${r.farm_steps.length} 条农场步骤，不是 6 条`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} 有一条 ${s.length} 字符的农场步骤`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} 的隐含估值是 ${r.implied_value_usd}`;
  }
  return null;
}

/** data.js：一行脚本，仪表盘直接读，不走网络。 */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
