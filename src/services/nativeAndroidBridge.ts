/**
 * Bridge interface between the Brain Castle 3D Web UI and the native Android
 * Launcher shell (MainCastleActivity + CastleRecordingService).
 *
 * When running inside the Android Launcher WebView, Android injects
 * `window.BrainCastleNative` via `@JavascriptInterface`.
 * When running in a standard desktop or mobile web browser, `isNativeLauncherHost()`
 * returns false and the app uses IndexedDB + browser Web Audio transparently.
 */

export interface NativeRecordingServiceStatus {
  isRunning: boolean;
  isPaused: boolean;
  sessionId: string | null;
  elapsedMs: number;
  chunkCount: number;
  queuedJobs: number;
  isDefaultLauncher: boolean;
  batteryOptimizationExempt: boolean;
  micPermissionGranted: boolean;
  notificationPermissionGranted: boolean;
  whisperBoostEnabled: boolean;
}

interface AndroidNativeJavascriptInterface {
  getHostInfo?: () => string;
  getRecordingStatus?: () => string;
  startForegroundRecording?: (
    title: string,
    consentContext: string,
    whisperBoost: boolean
  ) => string;
  pauseForegroundRecording?: () => boolean;
  resumeForegroundRecording?: () => boolean;
  stopForegroundRecording?: () => string;
  triggerPendingQueueProcessing?: () => boolean;
  openAndroidDefaultLauncherSettings?: () => void;
  openAndroidBatterySettings?: () => void;
  openAndroidAppPermissions?: () => void;
  requestMicAndNotificationPermissions?: () => string;
  openExternalUrl?: (url: string) => boolean;
  notifyWebBootReady?: () => void;
  authorizeTranscriptArchiveFolder?: () => string;
  hasTranscriptArchiveFolderPermission?: () => string;
  writeAndVerifyHourlyTranscriptTxt?: (
    ownerId: string,
    dateFolderName: string,
    hourFolderName: string,
    content: string
  ) => string;
  getNativeTranscriptArchiveStatus?: () => string;
  setAllowRetroactiveTranscriptRename?: (allowed: boolean) => boolean;
  getAllowRetroactiveTranscriptRename?: () => boolean;
  syncSpeakerNameInNativeTranscripts?: (
    oldLabel: string,
    newName: string
  ) => string;
}

declare global {
  interface Window {
    BrainCastleNative?: AndroidNativeJavascriptInterface;
    onBrainCastleNativeStateChanged?: (statusJson: string) => void;
    onBrainCastleNativeArchiveAuthorized?: (payloadJson: string) => void;
  }
}

export interface NativeHostEnvironment {
  isNativeAndroidLauncher: boolean;
  platformVersion?: string;
  deviceModel?: string;
  packageName?: string;
}

export function getNativeHostEnvironment(): NativeHostEnvironment {
  if (typeof window === "undefined" || !window.BrainCastleNative) {
    return { isNativeAndroidLauncher: false };
  }
  try {
    const raw = window.BrainCastleNative.getHostInfo?.();
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NativeHostEnvironment>;
      return {
        isNativeAndroidLauncher: true,
        platformVersion: parsed.platformVersion,
        deviceModel: parsed.deviceModel,
        packageName: parsed.packageName,
      };
    }
  } catch {
    // Ignore parse error and still mark bridge present
  }
  return { isNativeAndroidLauncher: true };
}

export function readNativeRecordingStatus(): NativeRecordingServiceStatus | null {
  if (typeof window === "undefined" || !window.BrainCastleNative?.getRecordingStatus) {
    return null;
  }
  try {
    const raw = window.BrainCastleNative.getRecordingStatus();
    return JSON.parse(raw) as NativeRecordingServiceStatus;
  } catch {
    return null;
  }
}

export function startNativeForegroundRecording(
  title: string,
  consentContext: string,
  whisperBoost: boolean
): { ok: boolean; permissionRequested?: boolean; message?: string } {
  const bridge = typeof window !== "undefined" ? window.BrainCastleNative : undefined;
  if (!bridge?.startForegroundRecording) {
    return {
      ok: false,
      message: "Native Android Foreground Recording Service is not attached.",
    };
  }
  try {
    const raw = bridge.startForegroundRecording(title, consentContext, whisperBoost);
    return JSON.parse(raw) as {
      ok: boolean;
      permissionRequested?: boolean;
      message?: string;
    };
  } catch (err: unknown) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Native recording failed to start.",
    };
  }
}

export function pauseNativeRecording(): boolean {
  return Boolean(window.BrainCastleNative?.pauseForegroundRecording?.());
}

export function resumeNativeRecording(): boolean {
  return Boolean(window.BrainCastleNative?.resumeForegroundRecording?.());
}

export function stopNativeRecording(): { ok: boolean; sessionId?: string } {
  if (!window.BrainCastleNative?.stopForegroundRecording) {
    return { ok: false };
  }
  try {
    const raw = window.BrainCastleNative.stopForegroundRecording();
    return JSON.parse(raw) as { ok: boolean; sessionId?: string };
  } catch {
    return { ok: false };
  }
}

export function openAndroidDefaultLauncherSettings(): boolean {
  if (!window.BrainCastleNative?.openAndroidDefaultLauncherSettings) {
    return false;
  }
  window.BrainCastleNative.openAndroidDefaultLauncherSettings();
  return true;
}

export function openAndroidBatterySettings(): boolean {
  if (!window.BrainCastleNative?.openAndroidBatterySettings) {
    return false;
  }
  window.BrainCastleNative.openAndroidBatterySettings();
  return true;
}

export function openAndroidAppPermissions(): boolean {
  if (!window.BrainCastleNative?.openAndroidAppPermissions) {
    return false;
  }
  window.BrainCastleNative.openAndroidAppPermissions();
  return true;
}

export function requestNativeMicAndNotificationPermissions(): {
  micGranted: boolean;
  notificationGranted: boolean;
  batteryOptimizationExempt: boolean;
  isDefaultLauncher: boolean;
  requesting: boolean;
} | null {
  const fn =
    typeof window !== "undefined"
      ? window.BrainCastleNative?.requestMicAndNotificationPermissions
      : undefined;
  if (!fn) return null;
  try {
    return JSON.parse(fn()) as {
      micGranted: boolean;
      notificationGranted: boolean;
      batteryOptimizationExempt: boolean;
      isDefaultLauncher: boolean;
      requesting: boolean;
    };
  } catch {
    return null;
  }
}

export function openNativeExternalUrl(url: string): boolean {
  if (typeof window === "undefined" || !window.BrainCastleNative?.openExternalUrl) {
    return false;
  }
  return Boolean(window.BrainCastleNative.openExternalUrl(url));
}

export function requestNativeArchiveDirectoryPermission(): {
  granted: boolean;
  folderName?: string;
  error?: string;
} {
  const fn =
    typeof window !== "undefined"
      ? window.BrainCastleNative?.authorizeTranscriptArchiveFolder
      : undefined;
  if (!fn) {
    return {
      granted: false,
      error: "Native Android SAF archive bridge is unavailable.",
    };
  }
  try {
    const raw = fn();
    return JSON.parse(raw) as {
      granted: boolean;
      folderName?: string;
      error?: string;
    };
  } catch (err: unknown) {
    return {
      granted: false,
      error:
        err instanceof Error
          ? err.message
          : "Failed to request Android folder permission.",
    };
  }
}

export function hasNativeArchiveDirectoryPermission(): {
  granted: boolean;
  folderName?: string;
} {
  const fn =
    typeof window !== "undefined"
      ? window.BrainCastleNative?.hasTranscriptArchiveFolderPermission
      : undefined;
  if (!fn) return { granted: false };
  try {
    const raw = fn();
    return JSON.parse(raw) as { granted: boolean; folderName?: string };
  } catch {
    return { granted: false };
  }
}

export function writeAndVerifyNativeHourlyTranscript(options: {
  ownerId: string;
  dateFolderName: string;
  hourFolderName: string;
  content: string;
}): {
  ok: boolean;
  verifiedBytes?: number;
  filePath?: string;
  error?: string;
  permissionDenied?: boolean;
} {
  const fn =
    typeof window !== "undefined"
      ? window.BrainCastleNative?.writeAndVerifyHourlyTranscriptTxt
      : undefined;
  if (!fn) {
    return {
      ok: false,
      permissionDenied: true,
      error: "Native Android transcript archive bridge is unavailable.",
    };
  }
  try {
    const raw = fn(
      options.ownerId,
      options.dateFolderName,
      options.hourFolderName,
      options.content
    );
    return JSON.parse(raw) as {
      ok: boolean;
      verifiedBytes?: number;
      filePath?: string;
      error?: string;
      permissionDenied?: boolean;
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Native Android file write failed.",
    };
  }
}

export function setNativeAllowRetroactiveTranscriptRename(
  allowed: boolean
): boolean {
  const fn =
    typeof window !== "undefined"
      ? window.BrainCastleNative?.setAllowRetroactiveTranscriptRename
      : undefined;
  if (!fn) return false;
  try {
    return Boolean(fn(allowed));
  } catch {
    return false;
  }
}

export function getNativeAllowRetroactiveTranscriptRename(): boolean {
  const fn =
    typeof window !== "undefined"
      ? window.BrainCastleNative?.getAllowRetroactiveTranscriptRename
      : undefined;
  if (!fn) return true;
  try {
    return Boolean(fn());
  } catch {
    return true;
  }
}

export function syncSpeakerNameInNativeTranscripts(
  oldLabel: string,
  newName: string
): { ok: boolean; updatedCount: number; flushedCount: number } {
  const fn =
    typeof window !== "undefined"
      ? window.BrainCastleNative?.syncSpeakerNameInNativeTranscripts
      : undefined;
  if (!fn) return { ok: false, updatedCount: 0, flushedCount: 0 };
  try {
    const raw = fn(oldLabel, newName);
    return JSON.parse(raw) as {
      ok: boolean;
      updatedCount: number;
      flushedCount: number;
    };
  } catch {
    return { ok: false, updatedCount: 0, flushedCount: 0 };
  }
}

export function subscribeNativeRecordingUpdates(
  onUpdate: (status: NativeRecordingServiceStatus) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const previous = window.onBrainCastleNativeStateChanged;
  window.onBrainCastleNativeStateChanged = (statusJson: string) => {
    try {
      const parsed = JSON.parse(statusJson) as NativeRecordingServiceStatus;
      onUpdate(parsed);
    } catch {
      // Ignore malformed native update
    }
    previous?.(statusJson);
  };
  return () => {
    if (window.onBrainCastleNativeStateChanged !== previous) {
      window.onBrainCastleNativeStateChanged = previous;
    }
  };
}

export function subscribeNativeArchiveAuthorization(
  onResult: (result: { granted: boolean; folderName?: string }) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const previous = window.onBrainCastleNativeArchiveAuthorized;
  window.onBrainCastleNativeArchiveAuthorized = (payloadJson: string) => {
    try {
      const parsed = JSON.parse(payloadJson) as {
        granted: boolean;
        folderName?: string;
      };
      onResult(parsed);
    } catch {
      // Ignore malformed native callback
    }
    previous?.(payloadJson);
  };
  return () => {
    if (window.onBrainCastleNativeArchiveAuthorized !== previous) {
      window.onBrainCastleNativeArchiveAuthorized = previous;
    }
  };
}
