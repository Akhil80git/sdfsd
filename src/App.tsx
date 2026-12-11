import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowRight,
  Columns3,
  Eraser,
  Globe,
  LayoutGrid,
  Monitor,
  RotateCw,
  ShieldCheck,
  Smartphone,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { DESKTOP_PROFILES, MOBILE_PROFILES } from './shared/devices.ts';
import type { DeviceKind } from './shared/devices.ts';
import { CountStepper } from './components/CountStepper.tsx';
import { ViewportFrame } from './components/ViewportFrame.tsx';
import type { BrowserInstance } from './components/ViewportFrame.tsx';
import { clearHtmlCache } from './utils/sandboxHtml.ts';
import { createSessionId, normalizeUrl } from './utils/url.ts';

type LayoutMode = 'row' | 'grid';

const MAX_DESKTOPS = 6;
const MAX_MOBILES = 12;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 1.4;
const ZOOM_STEP = 0.1;
const STAGE_PAD = 12;
const STORAGE_KEY = 'splitview:prefs:v1';

interface SavedPrefs {
  desktopCount: number;
  mobileCount: number;
  layout: LayoutMode;
  zoom: number;
  forceDirect: boolean;
}

function loadPrefs(): SavedPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { desktopCount: 0, mobileCount: 3, layout: 'row', zoom: 1, forceDirect: false };
    }
    const parsed = JSON.parse(raw) as Partial<SavedPrefs>;
    const desktopCount =
      typeof parsed.desktopCount === 'number' && Number.isFinite(parsed.desktopCount)
        ? Math.min(MAX_DESKTOPS, Math.max(0, Math.round(parsed.desktopCount)))
        : 0;
    const mobileCount =
      typeof parsed.mobileCount === 'number' && Number.isFinite(parsed.mobileCount)
        ? Math.min(MAX_MOBILES, Math.max(0, Math.round(parsed.mobileCount)))
        : 3;
    const layout: LayoutMode = parsed.layout === 'grid' ? 'grid' : 'row';
    const zoom =
      typeof parsed.zoom === 'number' && Number.isFinite(parsed.zoom)
        ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, parsed.zoom))
        : 1;
    const forceDirect = parsed.forceDirect === true;
    return { desktopCount, mobileCount, layout, zoom, forceDirect };
  } catch {
    return { desktopCount: 0, mobileCount: 3, layout: 'row', zoom: 1, forceDirect: false };
  }
}

function makeInstance(kind: DeviceKind, index: number, url: string): BrowserInstance {
  const pool = kind === 'desktop' ? DESKTOP_PROFILES : MOBILE_PROFILES;
  const profile = pool[index % pool.length];
  const session = createSessionId(kind);
  return {
    id: session,
    session,
    profile,
    url,
    nonce: 1,
  };
}

export default function App() {
  const initialPrefs = useMemo(() => loadPrefs(), []);
  const [desktopCount, setDesktopCount] = useState(initialPrefs.desktopCount);
  const [mobileCount, setMobileCount] = useState(initialPrefs.mobileCount);
  const [layout, setLayout] = useState<LayoutMode>(initialPrefs.layout);
  const [zoom, setZoom] = useState(initialPrefs.zoom);
  const [forceDirect, setForceDirect] = useState(initialPrefs.forceDirect);

  const [inputUrl, setInputUrl] = useState('');
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const [invalidInput, setInvalidInput] = useState(false);
  const [instances, setInstances] = useState<BrowserInstance[]>([]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const profileCursorRef = useRef({ desktop: 0, mobile: 0 });
  const [stageHeight, setStageHeight] = useState(800);

  useEffect(() => {
    try {
      const payload: SavedPrefs = { desktopCount, mobileCount, layout, zoom, forceDirect };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage unavailable.
    }
  }, [desktopCount, mobileCount, layout, zoom, forceDirect]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      setStageHeight(Math.max(360, el.clientHeight));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeUrl]);

  const syncKindCount = useCallback(
    (kind: DeviceKind, targetCount: number) => {
      if (kind === 'desktop') {
        setDesktopCount(targetCount);
      } else {
        setMobileCount(targetCount);
      }

      if (!activeUrl) return;

      setInstances((prev) => {
        const currentOfKind = prev.filter((item) => item.profile.kind === kind);
        if (currentOfKind.length === targetCount) {
          return prev;
        }
        if (currentOfKind.length < targetCount) {
          const toAdd = targetCount - currentOfKind.length;
          const added: BrowserInstance[] = [];
          for (let i = 0; i < toAdd; i += 1) {
            const idx = profileCursorRef.current[kind];
            profileCursorRef.current[kind] += 1;
            added.push(makeInstance(kind, idx, activeUrl));
          }
          if (kind === 'desktop') {
            const desktops = prev.filter((item) => item.profile.kind === 'desktop');
            const mobiles = prev.filter((item) => item.profile.kind === 'mobile');
            return [...desktops, ...added, ...mobiles];
          }
          return [...prev, ...added];
        }

        const removeCount = currentOfKind.length - targetCount;
        const removeIds = new Set(currentOfKind.slice(-removeCount).map((item) => item.id));
        return prev.filter((item) => !removeIds.has(item.id));
      });
    },
    [activeUrl],
  );

  const handleOpenUrl = (e: FormEvent) => {
    e.preventDefault();
    const normalized = normalizeUrl(inputUrl);
    if (!normalized) {
      setInvalidInput(true);
      inputRef.current?.focus();
      return;
    }

    setInvalidInput(false);
    setInputUrl(normalized);
    setActiveUrl(normalized);

    const nextDesktops = desktopCount === 0 && mobileCount === 0 ? 1 : desktopCount;
    const nextMobiles = desktopCount === 0 && mobileCount === 0 ? 2 : mobileCount;
    if (nextDesktops !== desktopCount) setDesktopCount(nextDesktops);
    if (nextMobiles !== mobileCount) setMobileCount(nextMobiles);

    setInstances((prev) => {
      if (prev.length === 0) {
        profileCursorRef.current = { desktop: nextDesktops, mobile: nextMobiles };
        const created: BrowserInstance[] = [];
        for (let i = 0; i < nextDesktops; i += 1) {
          created.push(makeInstance('desktop', i, normalized));
        }
        for (let i = 0; i < nextMobiles; i += 1) {
          created.push(makeInstance('mobile', i, normalized));
        }
        return created;
      }

      clearHtmlCache();
      return prev.map((item) => ({
        ...item,
        url: normalized,
        nonce: item.nonce + 1,
      }));
    });
  };

  const handleReloadAll = () => {
    clearHtmlCache();
    setInstances((prev) => prev.map((item) => ({ ...item, nonce: item.nonce + 1 })));
  };

  const handleFreshSessionsAll = () => {
    clearHtmlCache();
    setInstances((prev) =>
      prev.map((item) => ({
        ...item,
        session: createSessionId(item.profile.kind),
        nonce: item.nonce + 1,
      })),
    );
  };

  const handleResetAll = () => {
    clearHtmlCache();
    setInstances([]);
    setActiveUrl(null);
    setInputUrl('');
    setInvalidInput(false);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const innerStageHeight = Math.max(320, stageHeight - STAGE_PAD * 2);

  const getFrameGeometry = (instance: BrowserInstance) => {
    if (instance.profile.kind === 'mobile') {
      const boxHeight = Math.max(
        320,
        Math.round(innerStageHeight * (layout === 'grid' ? Math.min(1, zoom) : 1)),
      );
      const logicalWidth = instance.profile.width;
      const scale = zoom;
      if (Math.abs(scale - 1) < 0.002) {
        return {
          boxWidth: logicalWidth,
          boxHeight,
          logicalWidth,
          logicalHeight: boxHeight,
          scale: 1,
        };
      }
      const boxWidth = Math.max(200, Math.round(logicalWidth * scale));
      const logicalHeight = Math.max(320, Math.round(boxHeight / scale));
      return {
        boxWidth,
        boxHeight,
        logicalWidth,
        logicalHeight,
        scale,
      };
    }

    const logicalWidth = instance.profile.width;
    const baseHeight = innerStageHeight;
    const baseScale = Math.min(1, baseHeight / instance.profile.height);
    const scale = Math.min(1.2, Math.max(0.32, baseScale * zoom));
    const boxWidth = Math.max(320, Math.round(logicalWidth * scale));
    const boxHeight = Math.max(320, Math.round(baseHeight));
    const logicalHeight = Math.max(400, Math.round(boxHeight / scale));
    return {
      boxWidth,
      boxHeight,
      logicalWidth,
      logicalHeight,
      scale,
    };
  };

  let desktopCounter = 0;
  let mobileCounter = 0;

  if (!activeUrl) {
    return (
      <main className="h-full w-full bg-black flex items-center justify-center px-4">
        <form
          onSubmit={handleOpenUrl}
          className={`w-full max-w-2xl bg-[#0a0a0b] rounded-2xl border p-2 flex flex-wrap sm:flex-nowrap items-center gap-2 transition-colors duration-150 ${
            invalidInput
              ? 'border-red-500/80 ring-2 ring-red-500/25'
              : 'border-neutral-800 focus-within:border-neutral-600'
          }`}
        >
          <div className="flex items-center gap-2.5 flex-1 min-w-[200px] pl-2.5">
            <Globe className="w-4 h-4 text-neutral-500 shrink-0" strokeWidth={1.85} />
            <input
              ref={inputRef}
              type="text"
              autoFocus
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              value={inputUrl}
              onChange={(e) => {
                setInputUrl(e.target.value);
                if (invalidInput) setInvalidInput(false);
              }}
              placeholder="https://"
              aria-label="URL"
              className="w-full h-10 bg-transparent font-mono text-[14px] text-white placeholder:text-neutral-600 focus:outline-none"
            />
          </div>

          <div className="hidden sm:block h-6 w-px bg-neutral-800 shrink-0" aria-hidden="true" />

          <div className="flex items-center justify-between sm:justify-end gap-2.5 w-full sm:w-auto pl-2 sm:pl-1">
            <div className="flex items-center gap-2.5">
              <CountStepper
                icon={<Monitor className="w-4 h-4" strokeWidth={1.85} />}
                value={desktopCount}
                min={0}
                max={MAX_DESKTOPS}
                label="Desktop"
                onChange={(n) => syncKindCount('desktop', n)}
              />
              <div className="h-5 w-px bg-neutral-800 shrink-0" aria-hidden="true" />
              <CountStepper
                icon={<Smartphone className="w-4 h-4" strokeWidth={1.85} />}
                value={mobileCount}
                min={0}
                max={MAX_MOBILES}
                label="Mobile"
                onChange={(n) => syncKindCount('mobile', n)}
              />
            </div>

            <button
              type="submit"
              aria-label="Open"
              className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-xl bg-white text-black hover:bg-neutral-200 active:scale-95 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" strokeWidth={2.2} />
            </button>
          </div>
        </form>
      </main>
    );
  }

  const barBtn =
    'h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-900 active:scale-95 disabled:opacity-25 disabled:pointer-events-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 cursor-pointer';

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-black">
      <header className="h-12 shrink-0 bg-black border-b border-neutral-900 px-3 flex items-center justify-between gap-2 overflow-x-auto overflow-y-hidden">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <form
            onSubmit={handleOpenUrl}
            className={`flex-1 min-w-[140px] max-w-md h-8 rounded-lg border bg-[#0c0c0e] focus-within:bg-[#111114] pl-2.5 pr-0.5 flex items-center gap-2 transition-colors duration-150 ${
              invalidInput
                ? 'border-red-500/80'
                : 'border-neutral-800 focus-within:border-neutral-600'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-neutral-500 shrink-0" strokeWidth={1.85} />
            <input
              ref={inputRef}
              type="text"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              value={inputUrl}
              onChange={(e) => {
                setInputUrl(e.target.value);
                if (invalidInput) setInvalidInput(false);
              }}
              placeholder="https://"
              aria-label="URL"
              className="w-full bg-transparent font-mono text-[12px] text-white placeholder:text-neutral-600 focus:outline-none truncate"
            />
            <button
              type="submit"
              aria-label="Go"
              className="h-6.5 w-6.5 shrink-0 inline-flex items-center justify-center rounded-md bg-white text-black hover:bg-neutral-200 active:scale-95 transition-colors duration-150 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.2} />
            </button>
          </form>

          <div className="h-4 w-px bg-neutral-800 shrink-0" aria-hidden="true" />

          <div className="flex items-center gap-1.5 shrink-0">
            <CountStepper
              icon={<Monitor className="w-3.5 h-3.5" strokeWidth={1.85} />}
              value={desktopCount}
              min={0}
              max={MAX_DESKTOPS}
              label="Desktop"
              onChange={(n) => syncKindCount('desktop', n)}
              compact
            />
            <div className="h-4 w-px bg-neutral-800 shrink-0" aria-hidden="true" />
            <CountStepper
              icon={<Smartphone className="w-3.5 h-3.5" strokeWidth={1.85} />}
              value={mobileCount}
              min={0}
              max={MAX_MOBILES}
              label="Mobile"
              onChange={(n) => syncKindCount('mobile', n)}
              compact
            />
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setForceDirect((v) => !v)}
            aria-label={forceDirect ? 'Switch to isolated mode' : 'Switch to direct mode'}
            title={forceDirect ? 'Direct' : 'Isolated'}
            className={`${barBtn} ${forceDirect ? 'text-white bg-neutral-900' : ''}`}
          >
            {forceDirect ? (
              <Globe className="w-4 h-4" strokeWidth={1.85} />
            ) : (
              <ShieldCheck className="w-4 h-4" strokeWidth={1.85} />
            )}
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))))}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            title="Zoom out"
            className={barBtn}
          >
            <ZoomOut className="w-4 h-4" strokeWidth={1.85} />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))))}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            title="Zoom in"
            className={barBtn}
          >
            <ZoomIn className="w-4 h-4" strokeWidth={1.85} />
          </button>
          <button
            type="button"
            onClick={() => setLayout((m) => (m === 'row' ? 'grid' : 'row'))}
            aria-label="Switch layout"
            title={layout === 'row' ? 'Grid' : 'Row'}
            className={barBtn}
          >
            {layout === 'row' ? (
              <LayoutGrid className="w-4 h-4" strokeWidth={1.85} />
            ) : (
              <Columns3 className="w-4 h-4" strokeWidth={1.85} />
            )}
          </button>
          <button
            type="button"
            onClick={handleReloadAll}
            disabled={instances.length === 0}
            aria-label="Reload all"
            title="Reload all"
            className={barBtn}
          >
            <RotateCw className="w-4 h-4" strokeWidth={1.85} />
          </button>
          <button
            type="button"
            onClick={handleFreshSessionsAll}
            disabled={instances.length === 0}
            aria-label="Reset sessions"
            title="Reset sessions"
            className={barBtn}
          >
            <Eraser className="w-4 h-4" strokeWidth={1.85} />
          </button>
          <button
            type="button"
            onClick={handleResetAll}
            aria-label="Clear"
            title="Clear"
            className={`${barBtn} hover:text-red-400 hover:bg-red-950/50`}
          >
            <X className="w-4 h-4" strokeWidth={1.85} />
          </button>
        </div>
      </header>

      <main
        ref={stageRef}
        className={`flex-1 bg-black ${
          layout === 'row'
            ? 'overflow-x-auto overflow-y-hidden'
            : 'overflow-y-auto overflow-x-hidden'
        }`}
      >
        <div
          className={
            layout === 'row'
              ? 'h-full w-max min-w-full flex flex-nowrap items-stretch gap-3 p-3'
              : 'min-h-full w-full flex flex-wrap items-start justify-center gap-3 p-3'
          }
        >
          {instances.map((instance) => {
            const idx =
              instance.profile.kind === 'desktop'
                ? (desktopCounter += 1)
                : (mobileCounter += 1);
            const geo = getFrameGeometry(instance);
            return (
              <ViewportFrame
                key={instance.id}
                instance={instance}
                displayIndex={idx}
                boxWidth={geo.boxWidth}
                boxHeight={geo.boxHeight}
                logicalWidth={geo.logicalWidth}
                logicalHeight={geo.logicalHeight}
                scale={geo.scale}
                forceDirect={forceDirect}
              />
            );
          })}
        </div>
      </main>
    </div>
  );
}
