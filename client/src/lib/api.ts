import type {
  AppSettings,
  ArbitrageFilterState,
  ArbitrageResponse,
  CharacterOrderItem,
  FilterPreset,
  FilterState,
  HistoryPoint,
  HubId,
  ItemDetailResponse,
  ItemGameInfo,
  LlmModelsResponse,
  LlmThinkingLevel,
  MarketGroupCount,
  MarketGroupTreeNode,
  MarketItemsResponse,
  MarketStats,
  NeonAdvisorStatus,
  NeonBriefingResponse,
  NeonSessionStyle,
  RecommendedTradesResponse,
  SsoStatusResponse,
  SyncStatusResponse,
  TradeHubFreshness,
  UpdateCheckResponse,
  WatchlistItem,
} from '../types/api.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    let errMessage = `HTTP ${res.status}`;
    try {
      const payload = (await res.json()) as { error?: string };
      if (payload?.error) errMessage = payload.error;
    } catch {
      // ignore json parse failure
    }
    throw new Error(errMessage);
  }
  return (await res.json()) as T;
}

export function buildMarketQueryParams(
  filters: FilterState,
  page: number,
  pageSize: number,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.minRoiPct !== null) params.set('minRoiPct', String(filters.minRoiPct));
  if (filters.maxRoiPct !== null) params.set('maxRoiPct', String(filters.maxRoiPct));
  if (filters.minPrice !== null) params.set('minPrice', String(filters.minPrice));
  if (filters.maxPrice !== null) params.set('maxPrice', String(filters.maxPrice));
  params.set('priceField', filters.priceField);
  if (filters.minNetProfit !== null) params.set('minNetProfit', String(filters.minNetProfit));
  if (filters.minDailyIskVolume !== null) {
    params.set('minDailyIskVolume', String(filters.minDailyIskVolume));
  }
  if (filters.minDailyUnits !== null) params.set('minDailyUnits', String(filters.minDailyUnits));
  if (filters.maxCompetition !== null) params.set('maxCompetition', String(filters.maxCompetition));
  if (filters.maxRecentUpdates1h !== null) {
    params.set('maxRecentUpdates1h', String(filters.maxRecentUpdates1h));
  }
  if (filters.includeRootGroups.length > 0) {
    params.set('includeRootGroups', filters.includeRootGroups.join(','));
  }
  if (filters.excludeRootGroups.length > 0) {
    params.set('excludeRootGroups', filters.excludeRootGroups.join(','));
  }
  if (filters.marketGroupId !== null) {
    params.set('marketGroupId', String(filters.marketGroupId));
  }
  if (filters.marketGroupIds.length > 0) {
    params.set('marketGroupIds', filters.marketGroupIds.join(','));
  }
  if (filters.trendingOnly) params.set('trendingOnly', 'true');
  if (filters.hideAnomalies) params.set('hideAnomalies', 'true');
  if (filters.watchlistOnly) params.set('watchlistOnly', 'true');
  if (filters.requireHistory) params.set('requireHistory', 'true');
  params.set('sortBy', filters.sortBy);
  params.set('sortDir', filters.sortDir);
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  return params;
}

export function buildArbitrageQueryParams(
  filters: ArbitrageFilterState,
  page: number,
  pageSize: number,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  params.set('mode', filters.mode);
  params.set('sourceHub', filters.sourceHub);
  params.set('destHub', filters.destHub);
  if (filters.minRoiPct !== null) params.set('minRoiPct', String(filters.minRoiPct));
  if (filters.maxRoiPct !== null) params.set('maxRoiPct', String(filters.maxRoiPct));
  if (filters.minUnitProfit !== null) params.set('minUnitProfit', String(filters.minUnitProfit));
  if (filters.minTotalProfit !== null) params.set('minTotalProfit', String(filters.minTotalProfit));
  if (filters.minBuyPrice !== null) params.set('minBuyPrice', String(filters.minBuyPrice));
  if (filters.maxBuyPrice !== null) params.set('maxBuyPrice', String(filters.maxBuyPrice));
  if (filters.maxCargoM3 !== null) params.set('maxCargoM3', String(filters.maxCargoM3));
  if (filters.minIskPerM3 !== null) params.set('minIskPerM3', String(filters.minIskPerM3));
  if (filters.maxJumps !== null) params.set('maxJumps', String(filters.maxJumps));
  if (filters.hideLowSecRoutes) params.set('hideLowSecRoutes', 'true');
  if (filters.minAvailableUnits !== null) {
    params.set('minAvailableUnits', String(filters.minAvailableUnits));
  }
  if (filters.hideAnomalies) params.set('hideAnomalies', 'true');
  if (filters.excludeRootGroups.length > 0) {
    params.set('excludeRootGroups', filters.excludeRootGroups.join(','));
  }
  if (filters.marketGroupId !== null) {
    params.set('marketGroupId', String(filters.marketGroupId));
  }
  if (filters.marketGroupIds.length > 0) {
    params.set('marketGroupIds', filters.marketGroupIds.join(','));
  }
  params.set('sortBy', filters.sortBy);
  params.set('sortDir', filters.sortDir);
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  return params;
}

export const api = {
  getHubs(): Promise<{ freshness: TradeHubFreshness[] }> {
    return requestJson<{ freshness: TradeHubFreshness[] }>('/api/market/hubs');
  },
  getMarketItems(
    filters: FilterState,
    page = 1,
    pageSize = 50,
    hubId: HubId = 'jita',
  ): Promise<MarketItemsResponse> {
    const params = buildMarketQueryParams(filters, page, pageSize);
    params.set('hub', hubId);
    return requestJson<MarketItemsResponse>(`/api/market/items?${params.toString()}`);
  },
  getArbitrageOpportunities(
    filters: ArbitrageFilterState,
    page = 1,
    pageSize = 50,
    signal?: AbortSignal,
  ): Promise<ArbitrageResponse> {
    const params = buildArbitrageQueryParams(filters, page, pageSize);
    return requestJson<ArbitrageResponse>(
      `/api/arbitrage/opportunities?${params.toString()}`,
      signal ? { signal } : undefined,
    );
  },
  getRecommendedTrades(opts?: {
    hubId?: HubId;
    minRoiPct?: number;
    marketGroupId?: number | null;
    marketGroupIds?: number[];
  }): Promise<RecommendedTradesResponse> {
    const params = new URLSearchParams();
    if (opts?.hubId) params.set('hub', opts.hubId);
    if (opts?.minRoiPct !== undefined) params.set('minRoiPct', String(opts.minRoiPct));
    if (opts?.marketGroupId !== undefined && opts.marketGroupId !== null) {
      params.set('marketGroupId', String(opts.marketGroupId));
    }
    if (opts?.marketGroupIds && opts.marketGroupIds.length > 0) {
      params.set('marketGroupIds', opts.marketGroupIds.join(','));
    }
    const qs = params.toString();
    return requestJson<RecommendedTradesResponse>(
      `/api/market/recommended${qs ? `?${qs}` : ''}`,
    );
  },
  getMarketStats(hubId: HubId = 'jita'): Promise<MarketStats> {
    return requestJson<MarketStats>(`/api/market/stats?hub=${encodeURIComponent(hubId)}`);
  },
  getMarketGroups(
    hubId: HubId = 'jita',
  ): Promise<{ groups: MarketGroupCount[]; tree: MarketGroupTreeNode[] }> {
    return requestJson<{ groups: MarketGroupCount[]; tree: MarketGroupTreeNode[] }>(
      `/api/market/groups?hub=${encodeURIComponent(hubId)}`,
    );
  },
  getItemDetail(typeId: number, hubId: HubId = 'jita'): Promise<ItemDetailResponse> {
    return requestJson<ItemDetailResponse>(
      `/api/market/items/${typeId}?hub=${encodeURIComponent(hubId)}`,
    );
  },
  getItemGameInfo(typeId: number, force = false): Promise<{ gameInfo: ItemGameInfo }> {
    return requestJson<{ gameInfo: ItemGameInfo }>(
      `/api/market/items/${typeId}/game-info${force ? '?force=true' : ''}`,
    );
  },
  getSyncStatus(): Promise<SyncStatusResponse> {
    return requestJson<SyncStatusResponse>('/api/sync/status');
  },
  triggerOrderSync(hubId: HubId | 'all' = 'jita'): Promise<{ started: boolean; alreadyRunning: boolean }> {
    return requestJson(`/api/sync/orders?hub=${encodeURIComponent(hubId)}`, { method: 'POST' });
  },
  triggerAllHubsSync(): Promise<{ started: boolean; alreadyRunning: boolean }> {
    return requestJson('/api/sync/orders?hub=all', { method: 'POST' });
  },
  triggerSdeSync(): Promise<{ started: boolean; alreadyRunning: boolean }> {
    return requestJson('/api/sync/sde', { method: 'POST' });
  },
  triggerHistoryBackfill(
    batchSize = 150,
    hubId: HubId = 'jita',
  ): Promise<{ started: boolean; alreadyRunning: boolean }> {
    return requestJson(
      `/api/sync/history/backfill?batchSize=${batchSize}&hub=${encodeURIComponent(hubId)}`,
      { method: 'POST' },
    );
  },
  syncItemHistory(
    typeId: number,
    force = false,
    hubId: HubId = 'jita',
  ): Promise<{ typeId: number; daysCount: number; history: HistoryPoint[] }> {
    return requestJson(
      `/api/sync/history/${typeId}?force=${force ? 'true' : 'false'}&hub=${encodeURIComponent(hubId)}`,
      { method: 'POST' },
    );
  },
  getWatchlist(hubId: HubId = 'jita'): Promise<{ items: WatchlistItem[] }> {
    return requestJson<{ items: WatchlistItem[] }>(
      `/api/watchlist?hub=${encodeURIComponent(hubId)}`,
    );
  },
  upsertWatchlist(
    payload: {
      typeId: number;
      note?: string;
      targetBuy?: number | null;
      targetSell?: number | null;
    },
    hubId: HubId = 'jita',
  ): Promise<unknown> {
    return requestJson(`/api/watchlist?hub=${encodeURIComponent(hubId)}`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, hubId }),
    });
  },
  updateWatchlist(
    typeId: number,
    payload: { note?: string; targetBuy?: number | null; targetSell?: number | null },
    hubId: HubId = 'jita',
  ): Promise<{ typeId: number; note: string; targetBuy: number | null; targetSell: number | null }> {
    return requestJson(`/api/watchlist/${typeId}?hub=${encodeURIComponent(hubId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ ...payload, hubId }),
    });
  },
  removeWatchlist(typeId: number, hubId: HubId = 'jita'): Promise<unknown> {
    return requestJson(`/api/watchlist/${typeId}?hub=${encodeURIComponent(hubId)}`, {
      method: 'DELETE',
    });
  },
  getPresets(): Promise<{ presets: FilterPreset[] }> {
    return requestJson<{ presets: FilterPreset[] }>('/api/presets');
  },
  savePreset(name: string, filters: Partial<FilterState>): Promise<{ preset: FilterPreset }> {
    return requestJson<{ preset: FilterPreset }>('/api/presets', {
      method: 'POST',
      body: JSON.stringify({ name, filters }),
    });
  },
  deletePreset(id: number): Promise<unknown> {
    return requestJson(`/api/presets/${id}`, { method: 'DELETE' });
  },
  getSettings(): Promise<{ settings: AppSettings }> {
    return requestJson<{ settings: AppSettings }>('/api/settings');
  },
  updateSettings(
    payload: Partial<AppSettings> & {
      recalculateFromSkills?: boolean;
      llmApiKey?: string;
      clearLlmApiKey?: boolean;
    },
  ): Promise<{ settings: AppSettings }> {
    return requestJson<{ settings: AppSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  getAuthStatus(): Promise<SsoStatusResponse> {
    return requestJson<SsoStatusResponse>('/api/auth/status');
  },
  getAuthLoginUrl(): Promise<{ url: string }> {
    return requestJson<{ url: string }>('/api/auth/login');
  },
  syncCharacter(): Promise<{ jitaOrdersCount: number; characterName: string }> {
    return requestJson('/api/auth/sync', { method: 'POST' });
  },
  logoutAuth(): Promise<unknown> {
    return requestJson('/api/auth/logout', { method: 'POST' });
  },
  getCharacterOrders(hubId: HubId | 'all' = 'all'): Promise<{
    connected: boolean;
    characterName?: string;
    hasWalletScope?: boolean;
    orders: CharacterOrderItem[];
  }> {
    return requestJson(`/api/auth/orders?hub=${encodeURIComponent(hubId)}`);
  },
  updateOrderCostBasis(
    orderId: number,
    purchasePrice: number | null,
  ): Promise<{ orderId: number; purchasePrice: number | null; source: string }> {
    return requestJson(`/api/auth/orders/${orderId}/cost-basis`, {
      method: 'PATCH',
      body: JSON.stringify({ purchasePrice }),
    });
  },
  getAdvisorStatus(): Promise<NeonAdvisorStatus> {
    return requestJson<NeonAdvisorStatus>('/api/advisor/status');
  },
  getAdvisorModels(): Promise<LlmModelsResponse> {
    return requestJson<LlmModelsResponse>('/api/advisor/models');
  },
  getLatestBriefing(): Promise<{ briefing: NeonBriefingResponse | null }> {
    return requestJson<{ briefing: NeonBriefingResponse | null }>('/api/advisor/latest');
  },
  askNeon(payload: {
    hubId?: HubId;
    budgetIsk?: number | null;
    sessionStyle?: NeonSessionStyle;
    userNote?: string;
    minRoiPct?: number;
    marketGroupId?: number | null;
    marketGroupIds?: number[];
    model?: string;
    thinkingLevel?: LlmThinkingLevel;
  }): Promise<{ briefing: NeonBriefingResponse }> {
    return requestJson<{ briefing: NeonBriefingResponse }>('/api/advisor/ask-neon', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  checkForUpdates(force = false): Promise<UpdateCheckResponse> {
    return requestJson<UpdateCheckResponse>(`/api/app/update${force ? '?force=true' : ''}`);
  },
};
