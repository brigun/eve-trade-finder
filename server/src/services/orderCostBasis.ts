export type PurchasePriceSource = 'wallet' | 'order_history' | 'manual' | 'none';

export interface WalletBuyTxLike {
  transaction_id?: number;
  unit_price: number;
  quantity: number;
  date: string;
  location_id?: number;
}

export interface OrderHistoryBuyLike {
  order_id?: number;
  price: number;
  volume_total: number;
  volume_remain: number;
  issued: string;
  location_id?: number;
}

export interface OrderCostBasisInput {
  sellPrice: number;
  volumeTotal: number;
  volumeRemain: number;
  issued: string;
  suggestedRelistPrice: number | null;
  manualPurchasePrice: number | null;
  walletBuys: WalletBuyTxLike[];
  orderHistoryBuys: OrderHistoryBuyLike[];
  fees: { brokerFeePct: number; salesTaxPct: number };
}

export interface OrderCostBasisResult {
  purchasePrice: number | null;
  purchasePriceSource: PurchasePriceSource;
  autoDetectedPurchasePrice: number | null;
  autoDetectedSource: 'wallet' | 'order_history' | 'none';
  purchaseDate: string | null;
  netProfitPerUnit: number | null;
  totalNetProfit: number | null;
  roiPct: number | null;
  breakEvenPrice: number | null;
  relistRoiPct: number | null;
}

const SKEW_MS = 5 * 60_000;

interface Lot {
  price: number;
  qty: number;
  when: string;
}

function weightedAverage(lots: Lot[], targetQty: number): { price: number; when: string } | null {
  let remaining = targetQty;
  let cost = 0;
  let taken = 0;
  for (const lot of lots) {
    if (remaining <= 0) break;
    const take = Math.min(lot.qty, remaining);
    cost += take * lot.price;
    taken += take;
    remaining -= take;
  }
  if (taken <= 0) return null;
  return { price: Number((cost / taken).toFixed(2)), when: lots[0].when };
}

function preferBefore(lots: Lot[], issued: string): Lot[] {
  const issuedMs = Date.parse(issued);
  if (!Number.isFinite(issuedMs)) return lots;
  const before = lots.filter((l) => {
    const ms = Date.parse(l.when);
    return Number.isFinite(ms) && ms <= issuedMs + SKEW_MS;
  });
  return before.length > 0 ? before : lots;
}

export function resolveAutoDetectedPurchasePrice(
  input: Pick<
    OrderCostBasisInput,
    'volumeTotal' | 'issued' | 'walletBuys' | 'orderHistoryBuys'
  >,
): { price: number | null; source: 'wallet' | 'order_history' | 'none'; purchaseDate: string | null } {
  const targetQty = Math.max(1, input.volumeTotal);

  const walletLots = input.walletBuys
    .filter((tx) => tx.quantity > 0 && tx.unit_price > 0)
    .sort(
      (a, b) =>
        Date.parse(b.date) - Date.parse(a.date) ||
        (b.transaction_id ?? 0) - (a.transaction_id ?? 0),
    )
    .map((tx) => ({ price: tx.unit_price, qty: tx.quantity, when: tx.date }));

  if (walletLots.length > 0) {
    const res = weightedAverage(preferBefore(walletLots, input.issued), targetQty);
    if (res) return { price: res.price, source: 'wallet', purchaseDate: res.when };
  }

  const histLots = input.orderHistoryBuys
    .filter((o) => o.volume_total - o.volume_remain > 0 && o.price > 0)
    .sort(
      (a, b) =>
        Date.parse(b.issued) - Date.parse(a.issued) || (b.order_id ?? 0) - (a.order_id ?? 0),
    )
    .map((o) => ({ price: o.price, qty: o.volume_total - o.volume_remain, when: o.issued }));

  if (histLots.length > 0) {
    const res = weightedAverage(preferBefore(histLots, input.issued), targetQty);
    if (res) return { price: res.price, source: 'order_history', purchaseDate: res.when };
  }

  return { price: null, source: 'none', purchaseDate: null };
}

export function computeSellOrderCostBasis(input: OrderCostBasisInput): OrderCostBasisResult {
  const auto = resolveAutoDetectedPurchasePrice(input);

  let purchasePrice: number | null;
  let purchasePriceSource: PurchasePriceSource;
  if (
    input.manualPurchasePrice !== null &&
    Number.isFinite(input.manualPurchasePrice) &&
    input.manualPurchasePrice > 0
  ) {
    purchasePrice = input.manualPurchasePrice;
    purchasePriceSource = 'manual';
  } else {
    purchasePrice = auto.price;
    purchasePriceSource = auto.source;
  }

  const base = {
    purchasePrice,
    purchasePriceSource,
    autoDetectedPurchasePrice: auto.price,
    autoDetectedSource: auto.source,
    purchaseDate: auto.purchaseDate,
  };

  if (purchasePrice === null || purchasePrice <= 0) {
    return {
      ...base,
      netProfitPerUnit: null,
      totalNetProfit: null,
      roiPct: null,
      breakEvenPrice: null,
      relistRoiPct: null,
    };
  }

  const feeFactor = 1 - input.fees.brokerFeePct / 100 - input.fees.salesTaxPct / 100;
  const netProfitPerUnit = input.sellPrice * feeFactor - purchasePrice;
  return {
    ...base,
    netProfitPerUnit,
    totalNetProfit: netProfitPerUnit * input.volumeRemain,
    roiPct: (netProfitPerUnit / purchasePrice) * 100,
    breakEvenPrice: feeFactor > 0 ? purchasePrice / feeFactor : null,
    relistRoiPct:
      input.suggestedRelistPrice !== null && input.suggestedRelistPrice > 0
        ? ((input.suggestedRelistPrice * feeFactor - purchasePrice) / purchasePrice) * 100
        : null,
  };
}
