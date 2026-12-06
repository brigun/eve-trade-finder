import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '../..');

function readPackageVersion(filePath: string): string | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.trim()
      ? parsed.version.trim()
      : null;
  } catch {
    return null;
  }
}

function resolveAppVersion(): string {
  const fromEnv = process.env.JITA_APP_VERSION?.trim();
  if (fromEnv) return fromEnv;
  return (
    readPackageVersion(path.join(ROOT_DIR, 'package.json')) ??
    readPackageVersion(path.join(ROOT_DIR, 'server', 'package.json')) ??
    '0.0.0'
  );
}

export const APP_VERSION = resolveAppVersion();
export const GITHUB_REPO = process.env.JITA_GITHUB_REPO?.trim() || 'brigun/eve-trade-finder';
export const UPDATE_USER_AGENT = `JitaMonolithTradeTerminal/${APP_VERSION} (https://github.com/${GITHUB_REPO})`;
export const DATA_DIR = process.env.JITA_DATA_DIR
  ? path.resolve(process.env.JITA_DATA_DIR)
  : path.join(ROOT_DIR, 'data');
export const DB_PATH = path.join(DATA_DIR, 'jita-terminal.db');
export const CLIENT_DIST_DIR = process.env.JITA_CLIENT_DIST_DIR
  ? path.resolve(process.env.JITA_CLIENT_DIST_DIR)
  : path.join(ROOT_DIR, 'client', 'dist');

export const PORT = Number(process.env.PORT ?? 3001);
export const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN ?? 'http://localhost:5173';

export const JITA_STATION_ID = 60003760;
export const THE_FORGE_REGION_ID = 10000002;
export * from './config/hubs.js';

export const ESI_BASE_URL = 'https://esi.evetech.net/latest';
export const ESI_DATASOURCE = 'tranquility';
export const USER_AGENT =
  process.env.ESI_USER_AGENT ?? 'JitaMonolithTradeTerminal/1.0 (local-eve-trade-finder)';

export const CCP_SDE_BASE = 'https://sde.evetech.net/tranquility/latest';

export const EVE_SSO_AUTH_URL = 'https://login.eveonline.com/v2/oauth/authorize';
export const EVE_SSO_TOKEN_URL = 'https://login.eveonline.com/v2/oauth/token';
export const EVE_SSO_JWKS_URL = 'https://login.eveonline.com/oauth/jwks';
export const DEFAULT_EVE_SSO_CLIENT_ID =
  process.env.EVE_SSO_CLIENT_ID?.trim() || '0b1029fe56a541b9afca04a071fbff95';
export const DEFAULT_EVE_SSO_REDIRECT_URI =
  process.env.EVE_SSO_REDIRECT_URI?.trim() || 'http://localhost:3001/api/auth/callback';

export const EVE_WALLET_SCOPE = 'esi-wallet.read_character_wallet.v1';

export const EVE_SSO_SCOPES = [
  'esi-skills.read_skills.v1',
  'esi-characters.read_standings.v1',
  'esi-markets.read_character_orders.v1',
  EVE_WALLET_SCOPE,
];

export const EXCLUDED_DEFAULT_GROUPS = ['Ship SKINs', 'Apparel', 'Blueprints & Reactions'];
