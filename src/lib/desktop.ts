import { useEffect, useState } from 'react';

export interface DesktopMonitorInfo {
  index: number;
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  isPrimary: boolean;
}

export interface DesktopStatusInfo {
  port: number;
  publicUrl: string | null;
  tunnelStatus: string;
  screenOpen: boolean;
  screenFullscreen: boolean;
  audioProxyReady: boolean;
  monitors: DesktopMonitorInfo[];
}

export interface ServerRuntimeConfig {
  publicUrl: string | null;
  desktopMode: boolean;
  audioProxyEnabled: boolean;
}

interface TauriGlobal {
  core?: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

function getTauriInvoke(): TauriGlobal['core'] | null {
  if (typeof window === 'undefined') return null;
  const g = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
  return g?.core && typeof g.core.invoke === 'function' ? g.core : null;
}

export function isTauriDesktop(): boolean {
  return getTauriInvoke() !== null;
}

export async function getDesktopStatus(): Promise<DesktopStatusInfo | null> {
  const core = getTauriInvoke();
  if (!core) return null;
  try {
    return await core.invoke<DesktopStatusInfo>('get_desktop_status');
  } catch {
    return null;
  }
}

export async function openNativeScreenWindow(
  url: string,
  monitorIndex?: number,
  fullscreen?: boolean
): Promise<boolean> {
  const core = getTauriInvoke();
  if (!core) return false;
  await core.invoke('open_screen_window', {
    url,
    monitorIndex: typeof monitorIndex === 'number' ? monitorIndex : null,
    fullscreen: typeof fullscreen === 'boolean' ? fullscreen : null,
  });
  return true;
}

export async function closeNativeScreenWindow(): Promise<void> {
  const core = getTauriInvoke();
  if (!core) return;
  await core.invoke('close_screen_window');
}

export async function toggleNativeScreenFullscreen(): Promise<boolean> {
  const core = getTauriInvoke();
  if (!core) return false;
  return await core.invoke<boolean>('toggle_screen_fullscreen');
}

export async function moveNativeScreenToMonitor(monitorIndex: number): Promise<void> {
  const core = getTauriInvoke();
  if (!core) return;
  await core.invoke('move_screen_to_monitor', { monitorIndex });
}

export async function restartCloudflareTunnel(): Promise<void> {
  const core = getTauriInvoke();
  if (!core) return;
  await core.invoke('restart_tunnel');
}

let cachedConfig: ServerRuntimeConfig | null = null;
let inflightConfigPromise: Promise<ServerRuntimeConfig> | null = null;

export async function fetchServerConfig(force = false): Promise<ServerRuntimeConfig> {
  if (!force && cachedConfig && (!cachedConfig.desktopMode || cachedConfig.publicUrl)) {
    return cachedConfig;
  }
  if (!force && inflightConfigPromise) return inflightConfigPromise;

  inflightConfigPromise = fetch('/api/config', { cache: 'no-store' })
    .then(async (res) => {
      if (!res.ok) {
        return { publicUrl: null, desktopMode: false, audioProxyEnabled: false };
      }
      const data = (await res.json()) as Partial<ServerRuntimeConfig>;
      const parsed: ServerRuntimeConfig = {
        publicUrl: typeof data.publicUrl === 'string' && data.publicUrl ? data.publicUrl : null,
        desktopMode: Boolean(data.desktopMode),
        audioProxyEnabled: Boolean(data.audioProxyEnabled),
      };
      cachedConfig = parsed;
      return parsed;
    })
    .catch(() => ({ publicUrl: null, desktopMode: false, audioProxyEnabled: false }))
    .finally(() => {
      inflightConfigPromise = null;
    });

  return inflightConfigPromise;
}

export function getCachedServerConfig(): ServerRuntimeConfig | null {
  return cachedConfig;
}

export function useServerRuntimeConfig(): ServerRuntimeConfig & { publicOrigin: string } {
  const [config, setConfig] = useState<ServerRuntimeConfig>(
    () =>
      cachedConfig ?? {
        publicUrl: null,
        desktopMode: isTauriDesktop(),
        audioProxyEnabled: false,
      }
  );

  useEffect(() => {
    let cancelled = false;
    let timer: number | null = null;

    const poll = async () => {
      const next = await fetchServerConfig(true);
      if (cancelled) return;
      setConfig(next);
      // Poll every 2.5s while desktop tunnel is still initializing, otherwise every 25s
      if (next.desktopMode) {
        timer = window.setTimeout(poll, next.publicUrl ? 25_000 : 2_500);
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  const publicOrigin =
    config.publicUrl || (typeof window !== 'undefined' ? window.location.origin : '');

  return {
    ...config,
    publicOrigin,
  };
}
