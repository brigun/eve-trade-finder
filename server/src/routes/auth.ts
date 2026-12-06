import { Router } from 'express';
import { CLIENT_ORIGIN, EVE_WALLET_SCOPE, getHubById, isHubId, resolveHubId } from '../config.js';
import { getDb } from '../db/database.js';
import { computeSellOrderCostBasis } from '../services/orderCostBasis.js';
import { getAllSettings, getFeeConfig } from '../services/settingsService.js';
import {
  buildSsoAuthorizeUrl,
  disconnectSso,
  getActiveSession,
  handleSsoCallback,
  syncCharacterData,
} from '../services/ssoService.js';
import { nextEveTick } from '../services/tradeAnalytics.js';

export const authRouter = Router();

interface WalletTxRow {
  transaction_id: number;
  type_id: number;
  location_id: number;
  quantity: number;
  unit_price: number;
  date: string;
}

interface HistoryRow {
  order_id: number;
  type_id: number;
  location_id: number;
  price: number;
  volume_total: number;
  volume_remain: number;
  issued: string;
}

authRouter.get('/status', (_req, res) => {
  const session = getActiveSession();
  const settings = getAllSettings();
  const db = getDb();
  const ordersRow = db.prepare('SELECT COUNT(*) AS cnt FROM character_orders').get() as {
    cnt: number;
  };

  if (!session) {
    res.json({
      connected: false,
      clientIdConfigured: Boolean(settings.esiClientId.trim()),
      redirectUri: settings.ssoRedirectUri,
      jitaOrdersCount: 0,
    });
    return;
  }

  res.json({
    connected: true,
    characterId: session.character_id,
    characterName: session.character_name,
    scopes: session.scopes.split(' ').filter(Boolean),
    hasWalletScope: session.scopes.split(' ').includes(EVE_WALLET_SCOPE),
    expiresAt: session.expires_at,
    updatedAt: session.updated_at,
    clientIdConfigured: Boolean(settings.esiClientId.trim()),
    redirectUri: settings.ssoRedirectUri,
    jitaOrdersCount: ordersRow.cnt,
  });
});

authRouter.get('/login', (req, res) => {
  try {
    const { url } = buildSsoAuthorizeUrl();
    if (req.query.redirect === '1') {
      res.redirect(url);
      return;
    }
    res.json({ url });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message });
  }
});

authRouter.get('/callback', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';

  if (!code || !state) {
    res.status(400).send('Missing OAuth code or state parameter.');
    return;
  }

  try {
    await handleSsoCallback(code, state);
    const target =
      process.env.NODE_ENV === 'production'
        ? '/?tab=orders&sso=connected'
        : `${CLIENT_ORIGIN}/?tab=orders&sso=connected`;
    res.redirect(target);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).send(`EVE SSO authentication failed: ${message}`);
  }
});

authRouter.post('/sync', async (_req, res, next) => {
  try {
    const result = await syncCharacterData();
    res.json({ synced: true, ...result });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', (_req, res) => {
  disconnectSso();
  res.json({ disconnected: true });
});

authRouter.get('/orders', (req, res) => {
  const session = getActiveSession();
  if (!session) {
    res.json({ connected: false, orders: [] });
    return;
  }

  const rawHub = typeof req.query.hub === 'string' ? req.query.hub.trim().toLowerCase() : 'all';
  const filterHubId = rawHub !== 'all' && isHubId(rawHub) ? rawHub : null;

  const db = getDb();
  const rows = db
    .prepare(`
      SELECT
        co.*,
        it.name AS item_name,
        it.root_group_name,
        ms.best_bid,
        ms.best_ask
      FROM character_orders co
      LEFT JOIN item_types it ON it.type_id = co.type_id
      LEFT JOIN market_summary ms ON ms.hub_id = co.hub_id AND ms.type_id = co.type_id
      WHERE co.character_id = ?
        AND (? IS NULL OR co.hub_id = ?)
      ORDER BY co.is_buy_order ASC, co.issued DESC
    `)
    .all(session.character_id, filterHubId, filterHubId) as Array<{
    order_id: number;
    hub_id: string;
    location_id: number | null;
    type_id: number;
    is_buy_order: number;
    price: number;
    volume_remain: number;
    volume_total: number;
    issued: string;
    escrow: number;
    updated_at: string;
    item_name: string | null;
    root_group_name: string | null;
    best_bid: number | null;
    best_ask: number | null;
  }>;

  const fees = getFeeConfig();
  const hasWalletScope = session.scopes.split(' ').includes(EVE_WALLET_SCOPE);

  const manualRows = db
    .prepare('SELECT order_id, purchase_price FROM character_order_cost_basis WHERE character_id = ?')
    .all(session.character_id) as Array<{ order_id: number; purchase_price: number }>;
  const manualMap = new Map<number, number>(manualRows.map((r) => [r.order_id, r.purchase_price]));

  const sellTypeIds = [...new Set(rows.filter((r) => r.is_buy_order === 0).map((r) => r.type_id))];
  const walletByType = new Map<number, WalletTxRow[]>();
  const historyByType = new Map<number, HistoryRow[]>();
  if (sellTypeIds.length > 0) {
    const placeholders = sellTypeIds.map(() => '?').join(',');
    const txRows = db
      .prepare(
        `SELECT transaction_id, type_id, location_id, quantity, unit_price, date
         FROM character_wallet_transactions
         WHERE character_id = ? AND is_buy = 1 AND type_id IN (${placeholders})
         ORDER BY date DESC, transaction_id DESC`,
      )
      .all(session.character_id, ...sellTypeIds) as unknown as WalletTxRow[];
    for (const tx of txRows) {
      const list = walletByType.get(tx.type_id) ?? [];
      list.push(tx);
      walletByType.set(tx.type_id, list);
    }
    const histRows = db
      .prepare(
        `SELECT order_id, type_id, location_id, price, volume_total, volume_remain, issued
         FROM character_order_history
         WHERE character_id = ? AND is_buy_order = 1 AND volume_total > volume_remain
           AND type_id IN (${placeholders})
         ORDER BY issued DESC, order_id DESC`,
      )
      .all(session.character_id, ...sellTypeIds) as unknown as HistoryRow[];
    for (const h of histRows) {
      const list = historyByType.get(h.type_id) ?? [];
      list.push(h);
      historyByType.set(h.type_id, list);
    }
  }

  const orders = rows.map((row) => {
    const hubId = resolveHubId(row.hub_id);
    const hub = getHubById(hubId);
    const isBuy = row.is_buy_order === 1;
    const marketBestPrice = isBuy ? row.best_bid : row.best_ask;

    let status: 'BEST' | 'UNDERCUT' | 'OUTBID' | 'NO_MARKET' = 'NO_MARKET';
    let deltaIsk = 0;
    let suggestedRelistPrice: number | null = null;

    if (marketBestPrice !== null && marketBestPrice > 0) {
      if (isBuy) {
        if (marketBestPrice > row.price + 0.001) {
          status = 'OUTBID';
          deltaIsk = marketBestPrice - row.price;
          suggestedRelistPrice = nextEveTick(marketBestPrice, 'up');
        } else {
          status = 'BEST';
        }
      } else {
        if (marketBestPrice < row.price - 0.001) {
          status = 'UNDERCUT';
          deltaIsk = row.price - marketBestPrice;
          suggestedRelistPrice = nextEveTick(marketBestPrice, 'down');
        } else {
          status = 'BEST';
        }
      }
    }

    const costBasis = isBuy
      ? {
          purchasePrice: null,
          purchasePriceSource: 'none' as const,
          autoDetectedPurchasePrice: null,
          purchaseDate: null,
          netProfitPerUnit: null,
          totalNetProfit: null,
          roiPct: null,
          breakEvenPrice: null,
          relistRoiPct: null,
        }
      : (() => {
          const r = computeSellOrderCostBasis({
            sellPrice: row.price,
            volumeTotal: row.volume_total,
            volumeRemain: row.volume_remain,
            issued: row.issued,
            suggestedRelistPrice,
            manualPurchasePrice: manualMap.get(row.order_id) ?? null,
            walletBuys: walletByType.get(row.type_id) ?? [],
            orderHistoryBuys: historyByType.get(row.type_id) ?? [],
            fees,
          });
          return {
            purchasePrice: r.purchasePrice,
            purchasePriceSource: r.purchasePriceSource,
            autoDetectedPurchasePrice: r.autoDetectedPurchasePrice,
            purchaseDate: r.purchaseDate,
            netProfitPerUnit: r.netProfitPerUnit,
            totalNetProfit: r.totalNetProfit,
            roiPct: r.roiPct,
            breakEvenPrice: r.breakEvenPrice,
            relistRoiPct: r.relistRoiPct,
          };
        })();

    return {
      orderId: row.order_id,
      hubId,
      hubName: hub.shortName,
      locationId: row.location_id,
      typeId: row.type_id,
      itemName: row.item_name ?? `Type #${row.type_id}`,
      rootGroupName: row.root_group_name ?? 'Uncategorized',
      isBuyOrder: isBuy,
      price: row.price,
      volumeRemain: row.volume_remain,
      volumeTotal: row.volume_total,
      issued: row.issued,
      escrow: row.escrow,
      updatedAt: row.updated_at,
      marketBestPrice,
      status,
      deltaIsk,
      suggestedRelistPrice,
      ...costBasis,
    };
  });

  res.json({
    connected: true,
    characterName: session.character_name,
    hasWalletScope,
    fees,
    orders,
  });
});

authRouter.patch('/orders/:orderId/cost-basis', (req, res) => {
  const session = getActiveSession();
  if (!session) {
    res.status(401).json({ error: 'No active EVE SSO session' });
    return;
  }

  const orderId = Number(req.params.orderId);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    res.status(400).json({ error: 'Invalid orderId' });
    return;
  }

  const raw = (req.body as { purchasePrice?: unknown } | undefined)?.purchasePrice;
  if (raw !== null && (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0)) {
    res.status(400).json({ error: 'purchasePrice must be null or a number greater than 0' });
    return;
  }

  const db = getDb();
  const order = db
    .prepare('SELECT type_id FROM character_orders WHERE order_id = ? AND character_id = ?')
    .get(orderId, session.character_id) as { type_id: number } | undefined;
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  if (raw === null) {
    db.prepare('DELETE FROM character_order_cost_basis WHERE order_id = ? AND character_id = ?').run(
      orderId,
      session.character_id,
    );
  } else {
    db.prepare(
      `INSERT OR REPLACE INTO character_order_cost_basis
         (order_id, character_id, type_id, purchase_price, source, updated_at)
       VALUES (?, ?, ?, ?, 'manual', ?)`,
    ).run(orderId, session.character_id, order.type_id, raw, new Date().toISOString());
  }

  res.json({ orderId, purchasePrice: raw, source: raw === null ? 'auto' : 'manual' });
});
