import { memo, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { DeviceProfile } from '../shared/devices.ts';
import { buildSandboxedHtml, fetchClientHtml } from '../utils/sandboxHtml.ts';
import { normalizeUrl } from '../utils/url.ts';

export interface BrowserInstance {
  id: string;
  session: string;
  profile: DeviceProfile;
  url: string;
  nonce: number;
}

interface ResolvedFrame {
  kind: 'loading' | 'srcdoc' | 'direct';
  srcDoc?: string;
  directUrl?: string;
}

interface ViewportFrameProps {
  instance: BrowserInstance;
  displayIndex: number;
  boxWidth: number;
  boxHeight: number;
  logicalWidth: number;
  logicalHeight: number;
  scale: number;
  forceDirect: boolean;
}

export const ViewportFrame = memo(function ViewportFrame({
  instance,
  displayIndex,
  boxWidth,
  boxHeight,
  logicalWidth,
  logicalHeight,
  scale,
  forceDirect,
}: ViewportFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [frameUrl, setFrameUrl] = useState(instance.url);
  const [localNonce, setLocalNonce] = useState(0);
  const [resolved, setResolved] = useState<ResolvedFrame>(() =>
    forceDirect ? { kind: 'direct', directUrl: instance.url } : { kind: 'loading' },
  );
  const [iframeBusy, setIframeBusy] = useState(true);

  useEffect(() => {
    setFrameUrl(instance.url);
  }, [instance.url, instance.nonce, instance.session]);

  const combinedNonce = instance.nonce + localNonce;

  useEffect(() => {
    let cancelled = false;

    if (forceDirect) {
      setIframeBusy(true);
      setResolved({ kind: 'direct', directUrl: frameUrl });
      return () => {
        cancelled = true;
      };
    }

    setIframeBusy(true);
    setResolved((prev) => (prev.kind === 'srcdoc' ? prev : { kind: 'loading' }));

    fetchClientHtml(frameUrl, combinedNonce).then((doc) => {
      if (cancelled) return;
      if (doc) {
        const html = buildSandboxedHtml({
          html: doc.html,
          finalUrl: doc.finalUrl,
          session: instance.session,
          profile: instance.profile,
          parentOrigin: window.location.origin,
        });
        setResolved({ kind: 'srcdoc', srcDoc: html });
      } else {
        setResolved({ kind: 'direct', directUrl: frameUrl });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [frameUrl, combinedNonce, forceDirect, instance.session, instance.profile]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }
      const data = event.data as { type?: unknown; session?: unknown; url?: unknown } | null;
      if (!data || data.session !== instance.session) {
        return;
      }
      if (data.type === 'splitview:link' && typeof data.url === 'string') {
        const valid = normalizeUrl(data.url);
        if (valid) {
          setFrameUrl(valid);
        }
      } else if (data.type === 'splitview:reload') {
        setLocalNonce((n) => n + 1);
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [instance.session]);

  const isMobile = instance.profile.kind === 'mobile';
  const isNative = Math.abs(scale - 1) < 0.002;

  const boxVars = {
    '--sv-bw': `${boxWidth}px`,
    '--sv-bh': `${boxHeight}px`,
    '--sv-lw': `${logicalWidth}px`,
    '--sv-lh': `${logicalHeight}px`,
    '--sv-scale': String(scale),
  } as CSSProperties;

  const iframeClass = isNative
    ? 'w-full h-full border-0 block bg-black'
    : 'w-[var(--sv-lw)] h-[var(--sv-lh)] border-0 block bg-black origin-top-left [transform:scale(var(--sv-scale))]';

  const showLoader = resolved.kind === 'loading' || iframeBusy;

  return (
    <div
      style={boxVars}
      className={`frame-box relative shrink-0 w-[var(--sv-bw)] h-[var(--sv-bh)] bg-black border border-neutral-800 overflow-hidden ${
        isMobile ? 'rounded-[22px]' : 'rounded-[10px]'
      }`}
    >
      {showLoader && (
        <div className="absolute inset-x-0 top-0 h-[2px] z-20 overflow-hidden bg-neutral-900 pointer-events-none">
          <div className="h-full w-full bg-white origin-left animate-frame-progress" />
        </div>
      )}

      {resolved.kind === 'srcdoc' && (
        <iframe
          ref={iframeRef}
          key={`${instance.id}:${instance.session}:doc`}
          srcDoc={resolved.srcDoc}
          title={`${instance.profile.kind}-${displayIndex}`}
          sandbox="allow-scripts allow-forms allow-popups allow-modals allow-presentation"
          referrerPolicy="no-referrer"
          onLoad={() => setIframeBusy(false)}
          className={iframeClass}
        />
      )}

      {resolved.kind === 'direct' && (
        <iframe
          ref={iframeRef}
          key={`${instance.id}:${instance.session}:direct:${combinedNonce}`}
          src={resolved.directUrl}
          title={`${instance.profile.kind}-${displayIndex}`}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-presentation"
          referrerPolicy="no-referrer"
          onLoad={() => setIframeBusy(false)}
          className={iframeClass}
        />
      )}
    </div>
  );
});
