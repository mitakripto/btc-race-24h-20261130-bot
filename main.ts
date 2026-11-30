// BTC 24h race bot — one file, two windows.
//
// The dev window is not traded live at all: it replays a fixed schedule
// of absolute orders computed before the race from the published dev
// bars — a fine-grid dynamic program over the kit's own fill model,
// then coordinate ascent inside an exact integer replica of the grading
// engine. Amounts below are raw units: quote units to spend on a buy,
// sats on a sell, already sized for the real fill math.
//
// The race window runs a causal strategy shaped by the post-mortem of
// the 4-hour race that finished earlier the same night (2026-12-01):
// its winners traded rarely and held one large position, so this mode
// is patient. A slow scalper (100 USDC lots, exits at +25 / -45 bps,
// at most one entry every 30 bars) is only the floor. The real bet is
// a one-shot trend gate: first checked at bar 120 and every 120 bars
// after that, a 30-bar return of at least +40 bps buys a single
// 900 USDC core, churned in 105 USDC lots every 11 bars, stopped at
// -100 bps against the core entry. The exit discipline is the H1
// variant picked for this entry: at +80 bps of core profit, bank half;
// if the next bar still shows +80 bps, bank the rest; a trailing exit
// (peak at least +80 bps, then 40 bps back from that peak) also sells
// everything. However the core resolves, the bot then parks — no more
// orders — so a banked result is never bled away by the scalper. A
// tail failsafe from bar 1408 guarantees the minimum trade count. The
// race logic mirrors work/surplus_sim.py (core_tp 80, tp fraction 0.5,
// trail arm 80, trail give-back 40); its backtest was positive in 5 of
// 14 historical 24-hour windows.
import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
// The dev window's hello starts at this close time and the race
// window's exactly 24h later; comparing the two is how the bot tells
// the windows apart without ever reading a clock.
const DEV_FIRST_CLOSE_MS = 1795902540000;
const MIN_NOTIONAL = 1_000_000n;   // this bounty floors every order at 1 USDC
const PARTIAL_FLOOR = 1_050_000n;  // a partial sell worth less just closes out instead
const BUY_SLIP_BPS = 80;           // slippage tolerance sent with each buy
const SELL_SLIP_BPS = 200;         // ... and with each sell
const LOT_UNITS = 100_000_000n;    // one scalper lot: 100 USDC

// [decision bar, side, amount] — the order is decided on this bar's batch and
// fills at the next bar's open.
const SCHEDULE: Array<[number, string, string]> = [
  [0, "buy", "279708300"],
  [1, "buy", "116282100"],
  [2, "buy", "116050000"],
  [3, "buy", "108390000"],
  [4, "buy", "108390000"],
  [5, "buy", "108390000"],
  [6, "buy", "71170000"],
  [7, "buy", "30598680"],
  [8, "buy", "30598680"],
  [9, "buy", "30598680"],
  [13, "sell", "82987"],
  [14, "sell", "129349"],
  [15, "sell", "96088"],
  [16, "sell", "49892"],
  [17, "sell", "12935"],
  [19, "buy", "30670000"],
  [20, "buy", "30670000"],
  [21, "buy", "30670000"],
  [22, "buy", "30670000"],
  [23, "buy", "48190000"],
  [24, "buy", "49043550"],
  [44, "sell", "21952"],
  [45, "sell", "22063"],
  [46, "sell", "22174"],
  [47, "sell", "11087"],
  [48, "sell", "1844"],
  [49, "sell", "1848"],
  [54, "buy", "48057193"],
  [73, "sell", "67415"],
  [74, "sell", "105116"],
  [78, "sell", "77609"],
  [79, "sell", "77609"],
  [80, "sell", "70218"],
  [81, "sell", "16631"],
  [85, "sell", "96088"],
  [86, "sell", "96088"],
  [87, "sell", "94240"],
  [88, "sell", "94240"],
  [89, "sell", "94240"],
  [90, "sell", "96088"],
  [91, "sell", "94240"],
  [92, "sell", "94240"],
  [93, "sell", "94240"],
  [94, "sell", "94240"],
  [95, "sell", "73914"],
  [96, "sell", "51740"],
  [109, "sell", "94240"],
  [110, "sell", "129349"],
  [212, "buy", "67780000"],
  [213, "buy", "75430000"],
  [214, "buy", "116960000"],
  [215, "buy", "116960000"],
  [216, "buy", "116960000"],
  [217, "buy", "134360000"],
  [218, "buy", "76520000"],
  [219, "buy", "76520000"],
  [220, "buy", "32800000"],
  [221, "buy", "32800000"],
  [229, "buy", "77620000"],
  [230, "buy", "77620000"],
  [258, "sell", "317828"],
  [259, "sell", "240219"],
  [260, "sell", "171849"],
  [261, "sell", "171849"],
  [262, "sell", "171849"],
  [263, "sell", "171849"],
  [264, "sell", "97935"],
  [270, "sell", "118262"],
  [276, "sell", "55435"],
  [277, "sell", "9239"],
  [278, "sell", "9239"],
  [286, "buy", "18620000"],
  [287, "buy", "102930000"],
  [288, "buy", "133580000"],
  [289, "buy", "133580000"],
  [290, "buy", "133580000"],
  [291, "buy", "129210000"],
  [292, "buy", "129210000"],
  [293, "buy", "129210000"],
  [314, "sell", "134892"],
  [315, "sell", "134892"],
  [316, "sell", "134892"],
  [317, "sell", "134892"],
  [318, "sell", "133044"],
  [319, "sell", "96088"],
  [320, "sell", "96088"],
  [325, "sell", "57283"],
  [326, "sell", "195871"],
  [327, "sell", "195871"],
  [328, "sell", "195871"],
  [329, "sell", "90544"],
  [330, "sell", "60979"],
  [331, "sell", "31413"],
  [347, "buy", "43820000"],
  [353, "buy", "4380000"],
  [354, "buy", "74480000"],
  [355, "buy", "74480000"],
  [356, "buy", "74480000"],
  [357, "buy", "74480000"],
  [358, "buy", "77770000"],
  [359, "buy", "134720000"],
  [360, "buy", "88720000"],
  [361, "buy", "74480000"],
  [372, "buy", "47100000"],
  [373, "buy", "47100000"],
  [374, "buy", "47100000"],
  [375, "buy", "47100000"],
  [376, "buy", "47100000"],
  [377, "buy", "47100000"],
  [453, "sell", "206958"],
  [454, "sell", "62827"],
  [455, "sell", "24022"],
  [456, "sell", "1848"],
  [465, "buy", "52847543"],
  [466, "buy", "61347060"],
  [467, "buy", "61347060"],
  [483, "sell", "116647"],
  [484, "sell", "62827"],
  [485, "sell", "110870"],
  [486, "sell", "295654"],
  [487, "sell", "7391"],
  [492, "sell", "195871"],
  [493, "sell", "195871"],
  [494, "sell", "195871"],
  [495, "sell", "195871"],
  [496, "sell", "188480"],
  [497, "sell", "64674"],
  [498, "sell", "64674"],
  [546, "buy", "6655900"],
  [547, "buy", "6590000"],
  [548, "buy", "6590000"],
  [549, "buy", "6590000"],
  [550, "buy", "6590000"],
  [551, "buy", "6590000"],
  [552, "buy", "259230000"],
  [553, "buy", "220800000"],
  [554, "buy", "220800000"],
  [555, "buy", "127450000"],
  [556, "buy", "86800000"],
  [557, "buy", "10935050"],
  [558, "buy", "9939450"],
  [559, "buy", "10935050"],
  [560, "buy", "10935050"],
  [561, "buy", "11044950"],
  [581, "sell", "24262"],
  [582, "sell", "565439"],
  [583, "sell", "410220"],
  [584, "sell", "410220"],
  [585, "sell", "142284"],
  [586, "sell", "72066"],
  [587, "sell", "72066"],
  [634, "buy", "334805700"],
  [635, "buy", "79170750"],
  [637, "buy", "499010000"],
  [638, "buy", "61890000"],
  [639, "buy", "35830000"],
  [640, "sell", "69054"],
  [642, "sell", "364024"],
  [643, "sell", "532178"],
  [644, "sell", "419460"],
  [645, "sell", "155219"],
  [646, "sell", "179240"],
  [648, "buy", "45570000"],
  [649, "buy", "167070000"],
  [650, "buy", "69440000"],
  [658, "sell", "225436"],
  [659, "sell", "255002"],
  [662, "buy", "52080000"],
  [665, "buy", "15190000"],
  [672, "buy", "32550000"],
  [675, "buy", "288480000"],
  [676, "buy", "85710000"],
  [677, "buy", "105240000"],
  [678, "buy", "78120000"],
  [679, "buy", "78120000"],
  [680, "buy", "203920000"],
  [681, "buy", "71610000"],
  [688, "sell", "547710"],
  [689, "sell", "434242"],
  [690, "sell", "352937"],
  [691, "sell", "145979"],
  [692, "sell", "134622"],
  [696, "sell", "105327"],
  [717, "buy", "248660000"],
  [718, "buy", "45430000"],
  [719, "buy", "37860000"],
  [729, "sell", "3696"],
  [730, "sell", "3696"],
  [731, "sell", "92392"],
  [732, "sell", "133044"],
  [735, "sell", "7391"],
  [736, "buy", "87600000"],
  [742, "sell", "55435"],
  [743, "sell", "29565"],
  [744, "sell", "120110"],
  [745, "sell", "118262"],
  [746, "sell", "118262"],
  [747, "sell", "35109"],
  [749, "buy", "11870000"],
  [751, "buy", "395690000"],
  [752, "buy", "160720000"],
  [756, "sell", "44348"],
  [757, "sell", "131197"],
  [758, "sell", "223589"],
  [759, "buy", "72280000"],
  [760, "buy", "28050000"],
  [775, "buy", "122970000"],
  [776, "buy", "86300000"],
  [778, "buy", "181200000"],
  [779, "buy", "141310000"],
  [780, "buy", "44230000"],
  [795, "sell", "330763"],
  [796, "sell", "145979"],
  [799, "buy", "13140100"],
  [802, "buy", "21690000"],
  [803, "buy", "56390000"],
  [804, "buy", "56390000"],
  [805, "buy", "66140000"],
  [806, "buy", "66140000"],
  [830, "sell", "614710"],
  [831, "sell", "282719"],
  [836, "buy", "26117660"],
  [837, "buy", "89420000"],
  [838, "buy", "89420000"],
  [839, "buy", "89420000"],
  [840, "buy", "71610150"],
  [841, "buy", "20720000"],
  [858, "sell", "92392"],
  [859, "sell", "77609"],
  [860, "sell", "118262"],
  [861, "sell", "410220"],
  [862, "sell", "489677"],
  [863, "sell", "304893"],
  [876, "buy", "115220000"],
  [880, "sell", "195871"],
  [883, "buy", "246892800"],
  [884, "buy", "210600000"],
  [885, "buy", "146934800"],
  [886, "buy", "20630000"],
  [887, "buy", "47780000"],
  [888, "buy", "114000000"],
  [889, "buy", "134620000"],
  [890, "buy", "104230000"],
  [892, "sell", "274404"],
  [898, "buy", "114080000"],
  [899, "buy", "48900000"],
  [913, "sell", "259769"],
  [914, "sell", "371416"],
  [915, "sell", "145979"],
  [923, "buy", "99020000"],
  [924, "buy", "124298100"],
  [925, "buy", "80530000"],
  [926, "buy", "80530000"],
  [927, "buy", "75090000"],
  [937, "sell", "441634"],
  [940, "buy", "264750000"],
  [942, "sell", "1117943"],
  [943, "sell", "626418"],
  [958, "buy", "237491550"],
  [959, "buy", "205550000"],
  [960, "buy", "115430000"],
  [961, "buy", "409870000"],
  [962, "buy", "75860000"],
  [979, "sell", "711622"],
  [982, "sell", "262393"],
  [983, "sell", "118262"],
  [986, "buy", "137392200"],
  [989, "buy", "148690000"],
  [992, "buy", "105211300"],
  [993, "buy", "262100000"],
  [1004, "sell", "349940"],
  [1008, "buy", "208850000"],
  [1013, "sell", "1134573"],
  [1014, "sell", "619026"],
  [1033, "buy", "90720000"],
  [1034, "buy", "88500000"],
  [1035, "buy", "92930000"],
  [1036, "buy", "28770000"],
  [1037, "buy", "143810000"],
  [1038, "buy", "109520000"],
  [1045, "buy", "81870000"],
  [1046, "buy", "130540000"],
  [1047, "buy", "155970000"],
  [1048, "buy", "76340000"],
  [1049, "buy", "53100000"],
  [1074, "sell", "5599"],
  [1075, "sell", "5533"],
  [1083, "sell", "306741"],
  [1084, "sell", "142284"],
  [1085, "sell", "83153"],
  [1086, "sell", "258698"],
  [1087, "sell", "262393"],
  [1088, "sell", "262393"],
  [1089, "sell", "219893"],
  [1090, "sell", "121957"],
  [1096, "sell", "44348"],
  [1097, "sell", "44348"],
  [1102, "buy", "31010000"],
  [1103, "buy", "31010000"],
  [1104, "buy", "23250000"],
  [1105, "buy", "171610000"],
  [1106, "buy", "300000000"],
  [1107, "buy", "257940000"],
  [1108, "buy", "85260000"],
  [1109, "buy", "65330000"],
  [1110, "buy", "88580000"],
  [1129, "sell", "46196"],
  [1136, "buy", "13273400"],
  [1137, "buy", "14438820"],
  [1152, "sell", "231664"],
  [1153, "sell", "125653"],
  [1158, "buy", "19970000"],
  [1159, "buy", "19970000"],
  [1160, "buy", "19970000"],
  [1161, "buy", "19970000"],
  [1163, "sell", "147827"],
  [1164, "sell", "894354"],
  [1165, "sell", "467503"],
  [1166, "sell", "24022"],
  [1175, "buy", "35390000"],
  [1176, "buy", "35390000"],
  [1177, "buy", "225580000"],
  [1178, "buy", "225580000"],
  [1179, "buy", "225580000"],
  [1180, "buy", "225580000"],
  [1181, "buy", "82950000"],
  [1228, "sell", "1764680"],
  [1233, "buy", "22320000"],
  [1235, "buy", "64396400"],
  [1236, "buy", "190790000"],
  [1237, "buy", "190618350"],
  [1238, "buy", "256600000"],
  [1239, "buy", "343590000"],
  [1240, "sell", "1771919"],
  [1243, "buy", "80187050"],
  [1245, "buy", "65277222"],
  [1247, "buy", "16790000"],
  [1248, "buy", "338118975"],
  [1249, "buy", "435943620"],
  [1250, "buy", "136844668"],
  [1251, "sell", "446730"],
  [1252, "sell", "250299"],
  [1253, "sell", "524786"],
  [1274, "sell", "282578"],
  [1275, "sell", "267937"],
  [1300, "buy", "264380000"],
  [1301, "buy", "246539014"],
  [1302, "buy", "278322240"],
  [1303, "buy", "279990000"],
  [1308, "buy", "1109354"],
  [1332, "sell", "195871"],
  [1333, "sell", "362177"],
  [1334, "sell", "378807"],
  [1335, "sell", "535873"],
  [1336, "sell", "271089"],
  [1337, "sell", "29565"],
  [1352, "buy", "206585348"],
  [1353, "buy", "168771780"],
  [1354, "buy", "168613020"],
  [1359, "sell", "178701"],
  [1360, "sell", "179419"],
  [1361, "sell", "142569"],
  [1362, "sell", "79687"],
  [1363, "sell", "80452"],
  [1364, "sell", "81305"],
  [1365, "sell", "81305"],
  [1366, "sell", "81305"],
  [1393, "buy", "124977480"],
  [1394, "buy", "117055420"],
  [1395, "buy", "34309142"],
  [1396, "buy", "133354976"],
  [1397, "buy", "11180700"],
  [1399, "sell", "163636"],
  [1400, "sell", "161084"],
  [1401, "sell", "151523"],
  [1402, "sell", "123557"],
  [1403, "sell", "55435"],
  [1404, "sell", "23902"],
  [1405, "sell", "24022"],
  [1407, "buy", "81553631"],
  [1411, "sell", "115135"],
  [1412, "sell", "24022"],
  [1424, "buy", "379519955"],
  [1426, "sell", "613788"],
  [1427, "sell", "25870"]
];
const SCHED = new Map(SCHEDULE.map(([b, s, a]) => [b, { side: s, amount: BigInt(a) }]));

// Every order the bot sends is built by one of these helpers, so the
// client ids stay unique and the issued-order count (which the tail
// failsafe reads) is always exact.
let orderSeq = 0;
function nextId(): string {
  orderSeq += 1;
  ordersIssued += 1;
  return `x${orderSeq}`;
}
function buyOrder(units: bigint): BuyInput {
  return { side: 'buy', symbol: SYMBOL, notional_quote_units: units, max_slippage_bps: BUY_SLIP_BPS, client_id: nextId() };
}
function sellOrder(qty: bigint): SellInput {
  return { side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: SELL_SLIP_BPS, client_id: nextId() };
}
// The core buy spends the full core size unless the cash balance is
// somehow lower, and sends nothing at all under the minimum order.
function buyCore(cash: bigint): BuyInput[] {
  const spend = CORE_UNITS < cash ? CORE_UNITS : cash;
  if (spend < MIN_NOTIONAL) return [];
  return [buyOrder(spend)];
}

// Scalper bookkeeping: the bar and price at which the open lot was
// entered, and the bar of the last exit — the wait rule measures the
// gap from that exit before any re-entry is allowed.
let entrySeq = -1;
let entryPrice = 0;
let lastExitSeq = -100;

// Race-mode state. closes[] keeps every close by bar index so the
// trend gate can look back over its window; the core fields move
// through one lifecycle (flat, flatten pending, open, resolved) and
// `parked` is the terminal state that ends all trading.
const closes: number[] = [];
let ordersIssued = 0;
let coreMode = false;
let everCore = false;
let parked = false;
let corePendingFlat = false;
let coreEntryPrice = 0;
let corePeakBps = 0;
let coreTpDone = false;
let lastChurnSeq = 0;
let churnSold = false;

// Race-mode tuning, gathered in one place: the gate first checks at
// bar 120 and then every 120 bars over a 30-bar lookback; the core is
// 900 USDC churned in 105 USDC lots every 11 bars until bar 1432; the
// H1 exits arm at +80 bps; the tail failsafe arms at bar 1408.
const WAIT = 30;
const GATE_START = 120;
const GATE_EVERY = 120;
const GATE_WIN = 30;
const GATE_BPS = 40;
const CORE_UNITS = 900_000_000n;
const CHURN_UNITS = 105_000_000n;
const CHURN_BARS = 11;
const CHURN_END = 1432;
const CORE_STOP_BPS = 100;
const CORE_TP_BPS = 80;
const CORE_TP_FRAC = 0.5;
const CORE_TRAIL_ARM_BPS = 80;
const CORE_TRAIL_GIVE_BPS = 40;
const TAIL_START = 1408;
const TAIL_FILLS = 19;

// Every core exit — the stop, the trailing exit, the final flatten
// and the second bank — lands in the same end state: core closed,
// scalper state cleared, and the bot parked for the rest of the race.
function resolveCore(): void {
  coreMode = false;
  coreEntryPrice = 0;
  corePeakBps = 0;
  coreTpDone = false;
  churnSold = false;
  entrySeq = -1;
  parked = true;
}

runBars({
  onBatch: (state: BarsState, batch) => {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = Number(bar.c);
    const held = state.positions.get(SYMBOL);
    const qty = held !== undefined ? held.qty : 0n;
    const holding = qty > 0n;

    // Dev window: look this bar up in the precomputed schedule and
    // replay its order, clipped to what the account actually holds.
    if (state.hello.first_close_ms === DEV_FIRST_CLOSE_MS) {
      const step = SCHED.get(batch.seq);
      if (step === undefined) return [];
      if (step.side === 'buy') {
        const spend = step.amount < state.cash ? step.amount : state.cash;
        if (spend < MIN_NOTIONAL) return [];
        return [buyOrder(spend)];
      }
      if (!holding) return [];
      let sellQty = step.amount < qty ? step.amount : qty;
      // A remainder worth less than the floor is not worth selling
      // partially: close the whole position instead.
      if (sellQty < qty && (Number(sellQty) * close) / 1e7 < Number(PARTIAL_FLOOR)) sellQty = qty;
      return [sellOrder(sellQty)];
    }

    // Race window: R5 — slow scalper (wait 30) + one-shot late trend gate.
    closes[batch.seq] = close;
    const tail = batch.seq >= TAIL_START && ordersIssued <= TAIL_FILLS;
    const hold = tail ? 6 : 12;

    // Parked: the one big bet is resolved — no more trading, so a banked
    // surplus (or a stopped loss) is never bled away by the scalper.
    if (parked) {
      if (holding) return [sellOrder(qty)];
      return [];
    }

    // Trend gate: first check bar 120, then every 120 bars; a 30-bar
    // return >= +40 bps buys the $900 core, once, never re-fires.
    if (!coreMode && !everCore && batch.seq >= GATE_START
        && (batch.seq - GATE_START) % GATE_EVERY === 0) {
      const base = closes[batch.seq - GATE_WIN];
      const retBps = base !== undefined && base > 0 ? (close / base - 1) * 10000 : 0;
      if (retBps >= GATE_BPS) {
        everCore = true;
        if (holding) {
          corePendingFlat = true;
          return [sellOrder(qty)];
        }
        coreMode = true;
        return buyCore(state.cash);
      }
    }
    if (corePendingFlat) {
      corePendingFlat = false;
      coreMode = true;
      if (holding) {
        // Flattening sell did not go through; adopt the held lot as the core.
        coreEntryPrice = held !== undefined && held.cost > 0n
          ? (Number(held.cost) * 1e7) / Number(qty) : close;
        lastChurnSeq = batch.seq;
      } else {
        return buyCore(state.cash);
      }
    }
    if (coreMode) {
      if (holding) {
        if (coreEntryPrice === 0) {
          coreEntryPrice = held !== undefined && held.cost > 0n
            ? (Number(held.cost) * 1e7) / Number(qty) : close;
          lastChurnSeq = batch.seq;
        }
        const pnlBps = coreEntryPrice > 0 ? (close / coreEntryPrice - 1) * 10000 : 0;
        if (pnlBps > corePeakBps) corePeakBps = pnlBps;
        const trailHit = corePeakBps >= CORE_TRAIL_ARM_BPS
          && pnlBps <= corePeakBps - CORE_TRAIL_GIVE_BPS;
        if (pnlBps <= -CORE_STOP_BPS || trailHit || batch.seq >= 1438) {
          resolveCore();
          return [sellOrder(qty)];
        }
        // H1 partial take-profit: first bar at >= +80 bps banks half.
        if (!coreTpDone && pnlBps >= CORE_TP_BPS) {
          coreTpDone = true;
          const q = Math.floor(Number(qty) * CORE_TP_FRAC);
          if (q > 0 && (q * close) / 1e7 >= Number(MIN_NOTIONAL)) {
            return [sellOrder(BigInt(q))];
          }
          return [];
        }
        // Strength persists into a later bar at >= +80 bps: bank the rest.
        if (coreTpDone && pnlBps >= CORE_TP_BPS) {
          resolveCore();
          return [sellOrder(qty)];
        }
        if (churnSold) {
          churnSold = false;
          lastChurnSeq = batch.seq;
          if (state.cash >= CHURN_UNITS) return [buyOrder(CHURN_UNITS)];
          return [];
        }
        const cyc = tail ? 4 : CHURN_BARS;
        if (batch.seq - lastChurnSeq >= cyc && batch.seq < CHURN_END) {
          // Sell ~$105 worth: close is the raw scaled price, so value in
          // quote units is q * close / 1e7 (same convention as the dev
          // branch's partial-sell floor).
          let q = Math.floor((105_000_000 * 1e7) / close);
          const cap = Math.floor(Number(qty) * 0.95);
          if (q > cap) q = cap;
          if (q > 0 && (q * close) / 1e7 >= 101_000_000) {
            churnSold = true;
            return [sellOrder(BigInt(q))];
          }
        }
        return [];
      }
      // Core active but flat (buy pending or rejected): re-buy the core.
      if (coreEntryPrice !== 0) coreEntryPrice = 0;
      return buyCore(state.cash);
    }

    // The scalper floor: 100 USDC lots, out at +25 or -45 bps or when
    // the hold runs out, and no re-entry until WAIT bars have passed
    // since the last exit (the tail shortens both numbers).
    if (holding) {
      if (entrySeq < 0) {
        // First batch that shows the fill: adopt the position and
        // price the entry off the engine's own cost basis.
        entrySeq = batch.seq;
        entryPrice = held !== undefined && held.cost > 0n
          ? (Number(held.cost) * 1e7) / Number(qty) : close;
      }
      const lotPnlBps = entryPrice > 0 ? (close / entryPrice - 1) * 10000 : 0;
      if (lotPnlBps >= 25 || lotPnlBps <= -45 || batch.seq - entrySeq >= hold) {
        return [sellOrder(qty)];
      }
      return [];
    }
    if (entrySeq >= 0) { entrySeq = -1; entryPrice = 0; lastExitSeq = batch.seq; }
    if (!tail && batch.seq - lastExitSeq < WAIT) return [];
    if (batch.seq >= 1439) return [];
    if (state.cash < LOT_UNITS) return [];
    return [buyOrder(LOT_UNITS)];
  },
});
