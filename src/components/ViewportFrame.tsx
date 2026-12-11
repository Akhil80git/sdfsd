import { memo } from 'react';
import type { CSSProperties } from 'react';
import type { DeviceProfile } from '../shared/devices.ts';
import { buildFrameSrc } from '../utils/url.ts';
import type { FrameMode } from '../utils/url.ts';

export interface BrowserInstance {
  id: string;
  session: string;
  profile: DeviceProfile;
  url: string;
  mode: FrameMode;
  nonce: number;
  loading: boolean;
}

interface ViewportFrameProps {
  instance: BrowserInstance;
  displayIndex: number;
  boxWidth: number;
  boxHeight: number;
  logicalWidth: number;
  logicalHeight: number;
  scale: number;
  onLoaded: (id: string) => void;
}

export const ViewportFrame = memo(function ViewportFrame({
  instance,
  displayIndex,
  boxWidth,
  boxHeight,
  logicalWidth,
  logicalHeight,
  scale,
  onLoaded,
}: ViewportFrameProps) {
  const src = buildFrameSrc({
    url: instance.url,
    session: instance.session,
    profileId: instance.profile.id,
    width: instance.profile.width,
    height: instance.profile.height,
    mode: instance.mode,
    nonce: instance.nonce,
  });

  const isMobile = instance.profile.kind === 'mobile';
  const isNative = Math.abs(scale - 1) < 0.002;

  const boxVars = {
    '--sv-bw': `${boxWidth}px`,
    '--sv-bh': `${boxHeight}px`,
    '--sv-lw': `${logicalWidth}px`,
    '--sv-lh': `${logicalHeight}px`,
    '--sv-scale': String(scale),
  } as CSSProperties;

  const iframeSandbox =
    instance.mode === 'proxy'
      ? 'allow-scripts allow-forms allow-popups allow-modals allow-presentation'
      : 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-presentation';

  return (
    <div
      style={boxVars}
      className={`frame-box relative shrink-0 w-[var(--sv-bw)] h-[var(--sv-bh)] bg-black border border-neutral-800 overflow-hidden ${
        isMobile ? 'rounded-[22px]' : 'rounded-[10px]'
      }`}
    >
      {instance.loading && (
        <div className="absolute inset-x-0 top-0 h-[2px] z-20 overflow-hidden bg-neutral-900 pointer-events-none">
          <div className="h-full w-full bg-white origin-left animate-frame-progress" />
        </div>
      )}

      <iframe
        key={`${instance.id}:${instance.session}:${instance.mode}:${instance.mode === 'direct' ? instance.nonce : 0}`}
        src={src}
        title={`${instance.profile.kind}-${displayIndex}`}
        sandbox={iframeSandbox}
        referrerPolicy="no-referrer"
        onLoad={() => onLoaded(instance.id)}
        className={
          isNative
            ? 'w-full h-full border-0 block bg-black'
            : 'w-[var(--sv-lw)] h-[var(--sv-lh)] border-0 block bg-black origin-top-left [transform:scale(var(--sv-scale))]'
        }
      />
    </div>
  );
});
