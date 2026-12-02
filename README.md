[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/yuzhou69/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/yuzhou69/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar

未发币协议的雷达：从一份 DefiLlama 快照里找出还没有发币记录的协议，按隐含估值排成板子，每行附六步农场计划；已发币协议另放在 Live 视图里，只报市场市值，不进板子排名。

## 模型：Comps-Calibrated（可比倍数校准），`radar-2-comps`

一句话：每个 category 的倍数 = 该 category 已发币协议的市值/TVL 去尾（去掉最高与最低各 10%）后的中位数，样本少于 3 个的 category 用全局中位数兜底，倍数钳制到 [0.10, 3.00]；隐含估值 = TVL × 倍数 × 增长乘数 × 成熟度乘数（7 日涨跌钳制到 [-60, 120] 再半权计入；年龄越久成熟度越高，上限 3 年，未知年龄按 365 天）。同一个公式算所有行，没有按名字的白名单。

## 板子构成：178 行

- watchlist 40 个全覆盖（快照自带清单：TVL ≥ $50M、无发币记录、非包装/质押/桥接产品）。
- early 138 行：watchlist 之外、同样符合严格口径的未发币协议——category 不在桥/包装/质押类与 CEX 之列、名字不含 wrapped/staked/staking 整词、不以交易所名开头、不带版本后缀——且 TVL 低于 $50M floor，按 TVL 降序取完为止，不凑数。
- 已发币代币的包装/桥接产品（如 WBTC 类）不进板子：它们不是「还没发币」的协议。
- 并列的隐含估值按 slug 字母序断，后一行调低 $1 保证严格递减。

## 仪表盘

静态页，离线渲染：板子可按隐含估值/TVL/7 日涨跌/年龄/倍数排序，可按 category、链、关键词筛选，可切换 Pre-token / Live token 两个视图；点任意一行打开详情，里面有该协议的模型拆解（倍数、增长乘数、成熟度乘数逐项列出，并现场重算核对板子上的数字）和六步农场计划（每步带成本与耗时）。页面底部有模型说明、可比倍数表、第一名的手算示例、分布直方图和一个可拖动的模型沙盒（只预览，不改板子数据）。

## 本地运行

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

输出写进 `out/`：`board.json`（178 行）、`data.js`（`window.RADAR`，仪表盘读它）、`dashboard/`、`screenshots/`、`dossier.json`。Node 22 标准库 only，无构建、无安装、无联网；同一快照跑两遍，输出逐字节相同。
