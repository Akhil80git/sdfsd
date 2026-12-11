export type DeviceKind = 'desktop' | 'mobile';

export interface DeviceProfile {
  id: string;
  kind: DeviceKind;
  width: number;
  height: number;
  dpr: number;
  maxTouchPoints: number;
  platform: string;
  secChUaPlatform: string;
  userAgent: string;
}

export const DESKTOP_PROFILES: DeviceProfile[] = [
  {
    id: 'desktop-mac-chrome',
    kind: 'desktop',
    width: 1280,
    height: 800,
    dpr: 2,
    maxTouchPoints: 0,
    platform: 'MacIntel',
    secChUaPlatform: '"macOS"',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  {
    id: 'desktop-win-chrome',
    kind: 'desktop',
    width: 1440,
    height: 900,
    dpr: 1,
    maxTouchPoints: 0,
    platform: 'Win32',
    secChUaPlatform: '"Windows"',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  },
  {
    id: 'desktop-win-edge',
    kind: 'desktop',
    width: 1366,
    height: 768,
    dpr: 1,
    maxTouchPoints: 0,
    platform: 'Win32',
    secChUaPlatform: '"Windows"',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  },
  {
    id: 'desktop-linux-firefox',
    kind: 'desktop',
    width: 1280,
    height: 720,
    dpr: 1,
    maxTouchPoints: 0,
    platform: 'Linux x86_64',
    secChUaPlatform: '"Linux"',
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0',
  },
  {
    id: 'desktop-mac-safari',
    kind: 'desktop',
    width: 1440,
    height: 900,
    dpr: 2,
    maxTouchPoints: 0,
    platform: 'MacIntel',
    secChUaPlatform: '"macOS"',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  },
  {
    id: 'desktop-win-firefox',
    kind: 'desktop',
    width: 1536,
    height: 864,
    dpr: 1.25,
    maxTouchPoints: 0,
    platform: 'Win32',
    secChUaPlatform: '"Windows"',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0',
  },
];

export const MOBILE_PROFILES: DeviceProfile[] = [
  {
    id: 'mobile-iphone-15-pro',
    kind: 'mobile',
    width: 393,
    height: 852,
    dpr: 3,
    maxTouchPoints: 5,
    platform: 'iPhone',
    secChUaPlatform: '"iOS"',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'mobile-pixel-8',
    kind: 'mobile',
    width: 412,
    height: 915,
    dpr: 2.625,
    maxTouchPoints: 5,
    platform: 'Linux armv8l',
    secChUaPlatform: '"Android"',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Mobile Safari/537.36',
  },
  {
    id: 'mobile-galaxy-s24',
    kind: 'mobile',
    width: 360,
    height: 780,
    dpr: 3,
    maxTouchPoints: 5,
    platform: 'Linux armv8l',
    secChUaPlatform: '"Android"',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.102 Mobile Safari/537.36',
  },
  {
    id: 'mobile-iphone-se',
    kind: 'mobile',
    width: 375,
    height: 667,
    dpr: 2,
    maxTouchPoints: 5,
    platform: 'iPhone',
    secChUaPlatform: '"iOS"',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'mobile-iphone-15-max',
    kind: 'mobile',
    width: 430,
    height: 932,
    dpr: 3,
    maxTouchPoints: 5,
    platform: 'iPhone',
    secChUaPlatform: '"iOS"',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.31 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'mobile-oneplus-12',
    kind: 'mobile',
    width: 412,
    height: 919,
    dpr: 3,
    maxTouchPoints: 5,
    platform: 'Linux armv8l',
    secChUaPlatform: '"Android"',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; CPH2581) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.6668.100 Mobile Safari/537.36',
  },
  {
    id: 'mobile-xiaomi-14',
    kind: 'mobile',
    width: 393,
    height: 873,
    dpr: 3,
    maxTouchPoints: 5,
    platform: 'Linux armv8l',
    secChUaPlatform: '"Android"',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; 23127PN0CG) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Mobile Safari/537.36',
  },
  {
    id: 'mobile-galaxy-s23-ff',
    kind: 'mobile',
    width: 360,
    height: 780,
    dpr: 3,
    maxTouchPoints: 5,
    platform: 'Linux armv8l',
    secChUaPlatform: '"Android"',
    userAgent:
      'Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0',
  },
  {
    id: 'mobile-iphone-14',
    kind: 'mobile',
    width: 390,
    height: 844,
    dpr: 3,
    maxTouchPoints: 5,
    platform: 'iPhone',
    secChUaPlatform: '"iOS"',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'mobile-pixel-9',
    kind: 'mobile',
    width: 412,
    height: 924,
    dpr: 2.625,
    maxTouchPoints: 5,
    platform: 'Linux armv8l',
    secChUaPlatform: '"Android"',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Mobile Safari/537.36',
  },
  {
    id: 'mobile-galaxy-a55',
    kind: 'mobile',
    width: 384,
    height: 854,
    dpr: 2.8,
    maxTouchPoints: 5,
    platform: 'Linux armv8l',
    secChUaPlatform: '"Android"',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-A556B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  },
  {
    id: 'mobile-iphone-11',
    kind: 'mobile',
    width: 414,
    height: 896,
    dpr: 2,
    maxTouchPoints: 5,
    platform: 'iPhone',
    secChUaPlatform: '"iOS"',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  },
];

export const ALL_DEVICE_PROFILES: DeviceProfile[] = [
  ...DESKTOP_PROFILES,
  ...MOBILE_PROFILES,
];

const PROFILE_MAP = new Map<string, DeviceProfile>(
  ALL_DEVICE_PROFILES.map((profile) => [profile.id, profile]),
);

export function getDeviceProfile(id: string | undefined): DeviceProfile {
  if (id && PROFILE_MAP.has(id)) {
    return PROFILE_MAP.get(id)!;
  }
  return DESKTOP_PROFILES[0];
}
