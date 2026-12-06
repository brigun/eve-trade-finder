import { useEffect, useState } from 'react';
import {
  Copy,
  ExternalLink,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  characterPortraitUrl,
  formatIskCompact,
  formatIskExact,
  formatIskInput,
  formatLiveNumericInput,
  formatPct,
  formatRelativeTime,
  parseIskShorthand,
} from '../lib/format.ts';
import { getHubMeta } from '../lib/hubs.ts';
import type { CharacterOrderItem, HubId, SsoStatusResponse } from '../types/api.ts';
import { ItemIcon } from './ItemIcon.tsx';

interface MyOrdersViewProps {
  activeHub: HubId;
  ssoStatus: SsoStatusResponse | null;
  onRefreshAuth: () => Promise<void>;
  onSelectTypeId: (typeId: number, hubId?: HubId) => void;
  onNotify: (msg: string) => void;
}

const WALLET_SCOPE = 'esi-wallet.read_character_wallet.v1';

const SOURCE_TAGS: Record<string, { label: string; cls: string; title: string }> = {
  wallet: {
    label: 'WALLET',
    cls: 'bg-[#46E595]/15 text-[#46E595] border-[#46E595]/35',
    title: 'Auto-detected from wallet buy transactions',
  },
  order_history: {
    label: 'HIST',
    cls: 'bg-[#F5B94A]/15 text-[#F5B94A] border-[#F5B94A]/35',
    title: 'Auto-detected from filled buy order history',
  },
  manual: {
    label: 'MANUAL',
    cls: 'bg-[#9B7BFF]/15 text-[#B298FF] border-[#9B7BFF]/35',
    title: 'Manually entered purchase price',
  },
};

function SellOrderCostInput({
  order,
  onChanged,
  onNotify,
}: {
  order: CharacterOrderItem;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [value, setValue] = useState(formatIskInput(order.purchasePrice));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setValue(formatIskInput(order.purchasePrice));
  }, [order.purchasePrice, focused]);

  const save = async (next: number | null) => {
    try {
      await api.updateOrderCostBasis(order.orderId, next);
      await onChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save purchase price');
    }
  };

  const commit = async () => {
    setFocused(false);
    const trimmed = value.trim();
    if (!trimmed) {
      setValue(formatIskInput(order.purchasePrice));
      return;
    }
    const parsed = parseIskShorthand(trimmed);
    if (parsed === null || !Number.isFinite(parsed) || parsed <= 0) {
      onNotify('Purchase price must be a number greater than 0');
      setValue(formatIskInput(order.purchasePrice));
      return;
    }
    if (order.purchasePrice !== null && Math.abs(parsed - order.purchasePrice) < 0.005) {
      setValue(formatIskInput(order.purchasePrice));
      return;
    }
    await save(parsed);
  };

  const tag = SOURCE_TAGS[order.purchasePriceSource];

  return (
    <div className="flex flex-col items-end gap-1">
      <input
        type="text"
        inputMode="decimal"
        value={value}
        placeholder="Enter cost"
        onFocus={() => setFocused(true)}
        onChange={(e) => setValue(formatLiveNumericInput(e.target.value))}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
        className="w-28 px-2 py-1 rounded bg-[#08090D] border border-[#262938] focus:border-[#9B7BFF] focus:outline-none font-mono-num text-xs text-right text-[#EFEAE0]"
      />
      <div className="flex items-center gap-1">
        {tag && (
          <span
            title={tag.title}
            className={`px-1 rounded text-[9px] font-mono-num border ${tag.cls}`}
          >
            {tag.label}
          </span>
        )}
        {order.purchasePriceSource === 'manual' && (
          <button
            type="button"
            title={
              order.autoDetectedPurchasePrice !== null
                ? `Reset to auto-detected ${formatIskExact(order.autoDetectedPurchasePrice)}`
                : 'Clear manual price'
            }
            onClick={() => void save(null)}
            className="text-[#9CA0B0] hover:text-[#EFEAE0] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  );
}

export function MyOrdersView({
  activeHub,
  ssoStatus,
  onRefreshAuth,
  onSelectTypeId,
  onNotify,
}: MyOrdersViewProps) {
  const [orders, setOrders] = useState<CharacterOrderItem[]>([]);
  const [scope, setScope] = useState<'all' | 'active'>('all');
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [clientIdInput, setClientIdInput] = useState('');
  const hubMeta = getHubMeta(activeHub);

  const loadOrders = async (targetScope = scope, targetHub = activeHub) => {
    setLoading(true);
    try {
      const res = await api.getCharacterOrders(targetScope === 'active' ? targetHub : 'all');
      setOrders(res.orders);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (ssoStatus?.connected) {
      void loadOrders(scope, activeHub);
    } else {
      setOrders([]);
    }
  }, [ssoStatus?.connected, scope, activeHub]);

  const handleSaveClientAndConnect = async () => {
    try {
      if (clientIdInput.trim()) {
        await api.updateSettings({ esiClientId: clientIdInput.trim() });
      }
      const { url } = await api.getAuthLoginUrl();
      window.location.href = url;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to start EVE SSO login');
    }
  };

  const handleSyncChar = async () => {
    setSyncing(true);
    try {
      const res = await api.syncCharacter();
      onNotify(
        `Synced ${res.characterName}: ${res.jitaOrdersCount} active hub orders & updated fees`,
      );
      await onRefreshAuth();
      await loadOrders(scope, activeHub);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Character sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    await api.logoutAuth();
    onNotify('Disconnected EVE SSO session');
    await onRefreshAuth();
  };

  const copyRelist = async (price: number) => {
    await navigator.clipboard.writeText(String(price));
    onNotify(`Copied 4-sig-fig relist price: ${formatIskExact(price)}`);
  };

  if (!ssoStatus?.connected) {
    const showManualSetup = ssoStatus !== null && !ssoStatus.clientIdConfigured;

    return (
      <div className="corner-frame bg-[#0F1118] border border-[#262938] rounded-md p-6 sm:p-8 max-w-2xl mx-auto space-y-5">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-md bg-[#9B7BFF]/15 border border-[#9B7BFF]/40 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-[#9B7BFF]" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-[#EFEAE0]">
              Optional EVE Online SSO Integration (PKCE)
            </h2>
            <p className="mt-1 text-xs text-[#9CA0B0]">
              Connect your EVE character to automatically import your{' '}
              <span className="text-[#EFEAE0]">Accounting</span> &{' '}
              <span className="text-[#EFEAE0]">Broker Relations</span> skills, Caldari Navy / State
              standings, and track whether your active trade hub orders are{' '}
              <span className="text-[#46E595]">BEST</span> or{' '}
              <span className="text-[#FF4D6D]">UNDERCUT / OUTBID</span>.
            </p>
          </div>
        </div>

        {showManualSetup ? (
          <div className="bg-[#161923] border border-[#262938] rounded p-4 space-y-2 text-xs text-[#9CA0B0]">
            <div className="font-mono-num text-[11px] uppercase tracking-wider text-[#EFEAE0]">
              Setup Steps (No Client Secret Needed)
            </div>
            <ol className="list-decimal list-inside space-y-1">
              <li>
                Register an application at{' '}
                <a
                  href="https://developers.eveonline.com"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#B298FF] hover:underline inline-flex items-center gap-0.5"
                >
                  developers.eveonline.com <ExternalLink className="w-3 h-3" />
                </a>
              </li>
              <li>
                Set Callback URL to:{' '}
                <code className="px-1.5 py-0.5 rounded bg-[#08090D] font-mono-num text-[#EFEAE0]">
                  {ssoStatus.redirectUri ?? 'http://localhost:3001/api/auth/callback'}
                </code>
              </li>
              <li>
                Add scopes:{' '}
                <code className="font-mono-num text-[#EFEAE0]">
                  esi-skills.read_skills.v1 esi-characters.read_standings.v1
                  esi-markets.read_character_orders.v1 esi-wallet.read_character_wallet.v1
                </code>
              </li>
            </ol>
          </div>
        ) : (
          <div className="bg-[#161923] border border-[#262938] rounded p-4 space-y-2.5 text-xs text-[#9CA0B0]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono-num text-[11px] uppercase tracking-wider text-[#EFEAE0]">
                Read-Only EVE Permissions
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono-num bg-[#46E595]/15 text-[#46E595] border border-[#46E595]/35">
                SSO PRE-CONFIGURED
              </span>
            </div>
            <p>
              EVE Online SSO is pre-configured with OAuth2 + PKCE—no client secret or EVE
              Developers registration is required. Only these read-only scopes are requested:
            </p>
            <ul className="space-y-1.5">
              <li>
                <code className="px-1.5 py-0.5 rounded bg-[#08090D] font-mono-num text-[#B298FF]">
                  esi-skills.read_skills.v1
                </code>{' '}
                — Accounting & Broker Relations fee calculation
              </li>
              <li>
                <code className="px-1.5 py-0.5 rounded bg-[#08090D] font-mono-num text-[#B298FF]">
                  esi-characters.read_standings.v1
                </code>{' '}
                — Caldari Navy & State standings
              </li>
              <li>
                <code className="px-1.5 py-0.5 rounded bg-[#08090D] font-mono-num text-[#B298FF]">
                  esi-markets.read_character_orders.v1
                </code>{' '}
                — Active 6-hub buy/sell order tracking
              </li>
              <li>
                <code className="px-1.5 py-0.5 rounded bg-[#08090D] font-mono-num text-[#B298FF]">
                  esi-wallet.read_character_wallet.v1
                </code>{' '}
                — Auto-detect original purchase prices for sell-order ROI
              </li>
            </ul>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5">
          {showManualSetup && (
            <input
              type="text"
              value={clientIdInput}
              onChange={(e) => setClientIdInput(e.target.value)}
              placeholder="Paste EVE Application Client ID..."
              className="flex-1 px-3 py-2 rounded bg-[#08090D] border border-[#262938] focus:border-[#9B7BFF] focus:outline-none font-mono-num text-xs text-[#EFEAE0]"
            />
          )}
          <button
            type="button"
            onClick={() => void handleSaveClientAndConnect()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-[#9B7BFF] text-[#08090D] font-semibold text-xs hover:bg-[#B298FF] cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Connect via EVE Online SSO</span>
          </button>
        </div>

        {!showManualSetup && (
          <p className="text-[11px] text-[#9CA0B0]">
            Using built-in JITA IV // MONOLITH SSO client. Advanced users can override the Client
            ID in <span className="text-[#EFEAE0]">Settings</span> if desired.
          </p>
        )}

        <p className="text-[11px] text-[#656A7C] leading-relaxed">
          Authentication uses official EVE Online SSO (OAuth2 + PKCE) on{' '}
          <span className="font-mono-num text-[#9CA0B0]">login.eveonline.com</span>; your EVE Online
          credentials are never entered into or stored by this local tool. Read-only scopes are used
          strictly in accordance with the Fenris Creations (EVE Online) Developer License Agreement.
        </p>
      </div>
    );
  }

  const undercutCount = orders.filter((o) => o.status === 'UNDERCUT' || o.status === 'OUTBID').length;

  const hasWalletScope =
    ssoStatus.hasWalletScope ?? ssoStatus.scopes?.includes(WALLET_SCOPE) ?? false;
  const sellOrders = orders.filter((o) => !o.isBuyOrder);
  const trackedSells = sellOrders.filter((o) => o.purchasePrice !== null && o.totalNetProfit !== null);
  const totalNetProfit = trackedSells.reduce((s, o) => s + (o.totalNetProfit ?? 0), 0);
  const totalCost = trackedSells.reduce((s, o) => s + (o.purchasePrice ?? 0) * o.volumeRemain, 0);
  const weightedRoi = totalCost > 0 ? (totalNetProfit / totalCost) * 100 : null;
  const profitColor = totalNetProfit >= 0 ? 'text-[#46E595]' : 'text-[#FF4D6D]';

  return (
    <div className="space-y-4">
      <div className="bg-[#0F1118] border border-[#262938] rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {ssoStatus.characterId && (
            <img
              src={characterPortraitUrl(ssoStatus.characterId, 64)}
              alt={ssoStatus.characterName}
              className="w-11 h-11 rounded border border-[#46E595]/50 object-cover"
            />
          )}
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-semibold text-[#EFEAE0]">
                {ssoStatus.characterName}
              </h2>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono-num bg-[#46E595]/15 text-[#46E595] border border-[#46E595]/35">
                CONNECTED
              </span>
            </div>
            <p className="text-xs font-mono-num text-[#9CA0B0]">
              {orders.length} active {scope === 'active' ? hubMeta.name : '6-hub'} orders ·{' '}
              <span className={undercutCount > 0 ? 'text-[#FF4D6D]' : 'text-[#46E595]'}>
                {undercutCount} undercut/outbid
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-[#08090D] p-0.5 rounded border border-[#262938] text-[11px] font-mono-num">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-2 py-1 rounded cursor-pointer transition-colors ${
                scope === 'all'
                  ? 'bg-[#9B7BFF]/20 text-[#EFEAE0]'
                  : 'text-[#9CA0B0] hover:text-[#EFEAE0]'
              }`}
            >
              All 6 Hubs
            </button>
            <button
              type="button"
              onClick={() => setScope('active')}
              className={`px-2 py-1 rounded cursor-pointer transition-colors ${
                scope === 'active'
                  ? 'bg-[#9B7BFF]/20 text-[#EFEAE0]'
                  : 'text-[#9CA0B0] hover:text-[#EFEAE0]'
              }`}
            >
              {hubMeta.shortName} Only
            </button>
          </div>
          <button
            type="button"
            onClick={() => void handleSyncChar()}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#9B7BFF] text-[#08090D] text-xs font-semibold hover:bg-[#B298FF] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>Sync Orders & Skills</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDisconnect()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#161923] border border-[#262938] hover:border-[#FF4D6D] text-xs text-[#9CA0B0] hover:text-[#FF4D6D] cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Disconnect</span>
          </button>
        </div>
      </div>

      {!hasWalletScope && (
        <div className="bg-[#F5B94A]/10 border border-[#F5B94A]/40 rounded-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#EFEAE0]">
          <span>
            Reconnect EVE SSO to grant the wallet scope so original purchase prices can be
            auto-detected for your sell orders (falls back to filled buy-order history meanwhile).
          </span>
          <button
            type="button"
            onClick={() => void handleSaveClientAndConnect()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#9B7BFF] text-[#08090D] font-semibold hover:bg-[#B298FF] cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Reconnect SSO</span>
          </button>
        </div>
      )}

      {trackedSells.length > 0 && (
        <div className="bg-[#0F1118] border border-[#262938] rounded-md px-4 py-2.5 flex flex-wrap items-center gap-x-8 gap-y-1 text-xs font-mono-num">
          <span className="text-[#9CA0B0]">
            Cost tracked:{' '}
            <span className="text-[#EFEAE0]">
              {trackedSells.length} / {sellOrders.length} sell orders
            </span>
          </span>
          <span className="text-[#9CA0B0]">
            Est. net profit:{' '}
            <span className={profitColor}>{formatIskCompact(totalNetProfit)}</span>
          </span>
          <span className="text-[#9CA0B0]">
            Weighted ROI:{' '}
            <span className={profitColor}>{formatPct(weightedRoi, true)}</span>
          </span>
        </div>
      )}

      <div className="bg-[#0F1118] border border-[#262938] rounded-md overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs font-mono-num text-[#9CA0B0]">
            Loading character orders...
          </div>
        ) : orders.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#9CA0B0]">
            No active buy or sell orders found in{' '}
            {scope === 'active' ? hubMeta.name : 'the 6 tracked trade hubs'} for this character.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead className="bg-[#161923] border-b border-[#262938] text-[10px] font-mono-num uppercase tracking-wider text-[#9CA0B0]">
                <tr>
                  <th className="px-3 py-2.5">Hub</th>
                  <th className="px-3 py-2.5">Side</th>
                  <th className="px-3 py-2.5">Item</th>
                  <th className="px-3 py-2.5 text-right">Your Price</th>
                  <th className="px-3 py-2.5 text-right">Buy Cost</th>
                  <th className="px-3 py-2.5 text-right">Est. ROI</th>
                  <th className="px-3 py-2.5 text-right">Hub Best</th>
                  <th className="px-3 py-2.5 text-center">Status</th>
                  <th className="px-3 py-2.5 text-right">Remaining</th>
                  <th className="px-3 py-2.5 text-right">Issued</th>
                  <th className="px-3 py-2.5 text-right">Relist Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262938]/70 text-xs">
                {orders.map((order) => {
                  const isBest = order.status === 'BEST';
                  const isBeat = order.status === 'UNDERCUT' || order.status === 'OUTBID';
                  const orderHub = getHubMeta(order.hubId);
                  return (
                    <tr
                      key={order.orderId}
                      onClick={() => onSelectTypeId(order.typeId, order.hubId)}
                      className="hover:bg-[#161923]/80 cursor-pointer transition-colors"
                    >
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#161923] border border-[#262938] font-mono-num text-[10px] text-[#EFEAE0]">
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: orderHub.accentColor }}
                          />
                          <span>{order.hubName ?? orderHub.shortName}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono-num font-semibold ${
                            order.isBuyOrder
                              ? 'bg-[#46E595]/15 text-[#46E595]'
                              : 'bg-[#9B7BFF]/15 text-[#B298FF]'
                          }`}
                        >
                          {order.isBuyOrder ? 'BUY' : 'SELL'}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <ItemIcon typeId={order.typeId} name={order.itemName} size={32} className="w-7 h-7" />
                          <span className="font-medium text-[#EFEAE0]">{order.itemName}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-[#EFEAE0]">
                        {formatIskExact(order.price)}
                      </td>
                      <td
                        className="px-3 py-2 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {order.isBuyOrder ? (
                          <span className="text-[#656A7C]">—</span>
                        ) : (
                          <SellOrderCostInput
                            order={order}
                            onChanged={() => loadOrders(scope, activeHub)}
                            onNotify={onNotify}
                          />
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num">
                        {order.isBuyOrder || order.roiPct === null ? (
                          <span className="text-[#656A7C]">—</span>
                        ) : (
                          <div
                            title={`Net/unit: ${formatIskExact(order.netProfitPerUnit)} · Break-even: ${formatIskExact(order.breakEvenPrice)} ISK`}
                          >
                            <div className={order.roiPct >= 0 ? 'text-[#46E595]' : 'text-[#FF4D6D]'}>
                              {formatPct(order.roiPct, true)}
                            </div>
                            <div className="text-[10px] text-[#9CA0B0]">
                              {formatIskCompact(order.totalNetProfit)}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-[#9CA0B0]">
                        {formatIskExact(order.marketBestPrice)}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono-num border ${
                            isBest
                              ? 'bg-[#46E595]/15 text-[#46E595] border-[#46E595]/40'
                              : isBeat
                                ? 'bg-[#FF4D6D]/15 text-[#FF4D6D] border-[#FF4D6D]/45'
                                : 'bg-[#161923] text-[#656A7C] border-[#262938]'
                          }`}
                        >
                          {order.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-[#EFEAE0]">
                        {order.volumeRemain.toLocaleString()} / {order.volumeTotal.toLocaleString()}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-[11px] text-[#656A7C]">
                        {formatRelativeTime(order.issued)}
                      </td>
                      <td
                        className="px-3 py-2 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {order.suggestedRelistPrice !== null ? (
                          <button
                            type="button"
                            onClick={() => void copyRelist(order.suggestedRelistPrice!)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#161923] border border-[#9B7BFF]/45 hover:bg-[#9B7BFF]/20 text-[11px] font-mono-num text-[#EFEAE0] cursor-pointer"
                          >
                            <Copy className="w-3 h-3 text-[#9B7BFF]" />
                            <span>{formatIskExact(order.suggestedRelistPrice)}</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#656A7C]">Leading</span>
                        )}
                        {order.suggestedRelistPrice !== null && order.relistRoiPct !== null && (
                          <div
                            className={`mt-0.5 text-[10px] font-mono-num ${
                              order.relistRoiPct >= 0 ? 'text-[#46E595]' : 'text-[#FF4D6D]'
                            }`}
                          >
                            Relist ROI {formatPct(order.relistRoiPct, true)}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
