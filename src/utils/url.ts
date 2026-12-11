import type { DeviceKind } from '../shared/devices.ts';

export type FrameMode = 'proxy' | 'direct';

export function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return null;
  }

  const withScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    return null;
  }

  return parsed.href;
}

export function buildFrameSrc(params: {
  url: string;
  session: string;
  profileId: string;
  width: number;
  height: number;
  mode: FrameMode;
  nonce: number;
}): string {
  const { url, session, profileId, width, height, mode, nonce } = params;
  if (mode === 'direct') {
    return url;
  }
  const query = new URLSearchParams({
    url,
    session,
    profile: profileId,
    w: String(width),
    h: String(height),
    r: String(nonce),
  });
  return `/api/proxy?${query.toString()}`;
}

export function formatCompactUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.host.replace(/^www\./, '');
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${host}${path}${parsed.search}${parsed.hash}`;
  } catch {
    return rawUrl;
  }
}

export function createSessionId(kind: DeviceKind): string {
  const prefix = kind === 'mobile' ? 'm' : 'd';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
