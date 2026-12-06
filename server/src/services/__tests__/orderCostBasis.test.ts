import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jita-costbasis-test-'));
process.env.JITA_DATA_DIR = tmpDir;

const { createApp } = await import('../../index.js');
const { getDb } = await import('../../db/database.js');
const { computeSellOrderCostBasis, resolveAutoDetectedPurchasePrice } = await import(
  '../orderCostBasis.js'
);

const fees = { brokerFeePct: 3, salesTaxPct: 7 };
const ISSUED = '2026-12-01T12:00:00Z';

describe('orderCostBasis (pure)', () => {
  it('weights wallet buys newest-first up to volumeTotal, preferring buys before issue', () => {
    const res = resolveAutoDetectedPurchasePrice({
      volumeTotal: 15,
      issued: ISSUED,
      orderHistoryBuys: [],
      walletBuys: [
        { transaction_id: 1, unit_price: 100, quantity: 10, date: '2026-11-29T00:00:00Z' },
        { transaction_id: 2, unit_price: 200, quantity: 10, date: '2026-11-30T00:00:00Z' },
        { transaction_id: 3, unit_price: 999, quantity: 10, date: '2026-12-02T00:00:00Z' },
      ],
    });
    // newest valid before issue = tx2 (10 @200) then tx1 (5 @100) => 2500/15
    assert.equal(res.source, 'wallet');
    assert.equal(res.price, Number((2500 / 15).toFixed(2)));
  });

  it('falls back to all wallet buys when every buy is newer than the order', () => {
    const res = resolveAutoDetectedPurchasePrice({
      volumeTotal: 5,
      issued: ISSUED,
      orderHistoryBuys: [],
      walletBuys: [{ unit_price: 50, quantity: 5, date: '2026-12-05T00:00:00Z' }],
    });
    assert.equal(res.price, 50);
    assert.equal(res.source, 'wallet');
  });

  it('falls back to filled buy order history and ignores unfilled orders', () => {
    const res = resolveAutoDetectedPurchasePrice({
      volumeTotal: 10,
      issued: ISSUED,
      walletBuys: [],
      orderHistoryBuys: [
        { order_id: 1, price: 70, volume_total: 10, volume_remain: 10, issued: '2026-11-30T00:00:00Z' },
        { order_id: 2, price: 80, volume_total: 10, volume_remain: 0, issued: '2026-11-29T00:00:00Z' },
      ],
    });
    assert.equal(res.source, 'order_history');
    assert.equal(res.price, 80);
  });

  it('returns none without data', () => {
    const res = resolveAutoDetectedPurchasePrice({
      volumeTotal: 1,
      issued: ISSUED,
      walletBuys: [],
      orderHistoryBuys: [],
    });
    assert.deepEqual(res, { price: null, source: 'none', purchaseDate: null });
  });

  it('manual override wins but auto price is preserved; computes ROI metrics', () => {
    const r = computeSellOrderCostBasis({
      sellPrice: 1000,
      volumeTotal: 10,
      volumeRemain: 4,
      issued: ISSUED,
      suggestedRelistPrice: 990,
      manualPurchasePrice: 800,
      walletBuys: [{ unit_price: 500, quantity: 10, date: '2026-11-30T00:00:00Z' }],
      orderHistoryBuys: [],
      fees,
    });
    assert.equal(r.purchasePriceSource, 'manual');
    assert.equal(r.purchasePrice, 800);
    assert.equal(r.autoDetectedPurchasePrice, 500);
    assert.ok(Math.abs((r.netProfitPerUnit ?? 0) - 100) < 1e-9);
    assert.ok(Math.abs((r.totalNetProfit ?? 0) - 400) < 1e-9);
    assert.ok(Math.abs((r.roiPct ?? 0) - 12.5) < 1e-9);
    assert.ok(Math.abs((r.breakEvenPrice ?? 0) - 800 / 0.9) < 1e-9);
    assert.ok(Math.abs((r.relistRoiPct ?? 0) - ((990 * 0.9 - 800) / 800) * 100) < 1e-9);
  });
});

describe('cost-basis routes', () => {
  let server: http.Server;
  let baseUrl: string;

  async function req<T>(
    pathname: string,
    init?: RequestInit,
  ): Promise<{ status: number; body: T }> {
    const res = await fetch(`${baseUrl}${pathname}`, {
      headers: { 'Content-Type': 'application/json' },
      ...init,
    });
    return { status: res.status, body: (await res.json()) as T };
  }

  before(async () => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO sso_sessions (character_id, character_name, access_token, refresh_token, expires_at, scopes, updated_at)
       VALUES (1, 'Tester', 't', 'r', ?, 'esi-wallet.read_character_wallet.v1', ?)`,
    ).run(now, now);
    db.prepare(
      `INSERT INTO character_orders (order_id, character_id, hub_id, location_id, type_id, is_buy_order, price, volume_remain, volume_total, issued, escrow, updated_at)
       VALUES (500, 1, 'jita', 60003760, 34, 0, 1000, 10, 10, ?, 0, ?)`,
    ).run(ISSUED, now);
    db.prepare(
      `INSERT INTO character_wallet_transactions (transaction_id, character_id, type_id, location_id, is_buy, quantity, unit_price, date, journal_ref_id, updated_at)
       VALUES (1, 1, 34, 60003760, 1, 10, 600, '2026-11-30T00:00:00Z', 1, ?)`,
    ).run(now);

    server = http.createServer(createApp());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('no port');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      getDb().close();
    } catch {
      // ignore
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  type OrdersBody = {
    hasWalletScope: boolean;
    orders: Array<{ purchasePrice: number | null; purchasePriceSource: string; roiPct: number | null }>;
  };

  it('auto-fills from wallet, accepts manual override, and resets to auto', async () => {
    const auto = await req<OrdersBody>('/api/auth/orders');
    assert.equal(auto.body.hasWalletScope, true);
    assert.equal(auto.body.orders[0].purchasePrice, 600);
    assert.equal(auto.body.orders[0].purchasePriceSource, 'wallet');
    assert.ok((auto.body.orders[0].roiPct ?? 0) > 0);

    const patch = await req('/api/auth/orders/500/cost-basis', {
      method: 'PATCH',
      body: JSON.stringify({ purchasePrice: 750 }),
    });
    assert.equal(patch.status, 200);
    const manual = await req<OrdersBody>('/api/auth/orders');
    assert.equal(manual.body.orders[0].purchasePrice, 750);
    assert.equal(manual.body.orders[0].purchasePriceSource, 'manual');

    const reset = await req('/api/auth/orders/500/cost-basis', {
      method: 'PATCH',
      body: JSON.stringify({ purchasePrice: null }),
    });
    assert.equal(reset.status, 200);
    const back = await req<OrdersBody>('/api/auth/orders');
    assert.equal(back.body.orders[0].purchasePrice, 600);
    assert.equal(back.body.orders[0].purchasePriceSource, 'wallet');
  });

  it('rejects zero/negative prices and unknown orders', async () => {
    for (const bad of [0, -5, 'abc']) {
      const r = await req('/api/auth/orders/500/cost-basis', {
        method: 'PATCH',
        body: JSON.stringify({ purchasePrice: bad }),
      });
      assert.equal(r.status, 400);
    }
    const missing = await req('/api/auth/orders/999/cost-basis', {
      method: 'PATCH',
      body: JSON.stringify({ purchasePrice: 10 }),
    });
    assert.equal(missing.status, 404);
  });
});
