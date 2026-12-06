import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FolderCheck,
  FolderOpen,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import { hourlyTranscriptArchiver } from "../services/hourlyTranscriptArchiver";
import { renderDailyTranscriptTxt } from "../services/transcriptArchive";
import {
  DailyTranscriptEntry,
  OwnerProfile,
  TranscriptArchiveRuntimeStatus,
} from "../types/brainCastle";

interface DailyTranscriptArchiveModalProps {
  dailyTranscripts: DailyTranscriptEntry[];
  ownerProfile: OwnerProfile | null;
  archiveStatus: TranscriptArchiveRuntimeStatus | null;
  onAuthorizeFolder: () => Promise<{
    granted: boolean;
    folderName?: string;
    error?: string;
  }>;
  onRetryPendingWrites: () => Promise<{
    flushedHours: number;
    failedHours: number;
    errors: string[];
  }>;
  onRevokeFolder: () => Promise<void>;
  allowRetroactiveArchiveUpdate?: boolean;
  onToggleRetroactiveArchiveUpdate?: (allowed: boolean) => Promise<void>;
  onClose: () => void;
}

function downloadTxtFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const DailyTranscriptArchiveModal: React.FC<
  DailyTranscriptArchiveModalProps
> = ({
  dailyTranscripts,
  ownerProfile,
  archiveStatus,
  onAuthorizeFolder,
  onRetryPendingWrites,
  onRevokeFolder,
  allowRetroactiveArchiveUpdate = true,
  onToggleRetroactiveArchiveUpdate,
  onClose,
}) => {
  const fsaSupported = hourlyTranscriptArchiver.isFilesystemApiSupported();
  const [busy, setBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const dateBuckets = useMemo(() => {
    const byDate = new Map<
      string,
      {
        localDate: string;
        dateFolderName: string;
        hours: Map<string, DailyTranscriptEntry[]>;
      }
    >();

    for (const entry of dailyTranscripts) {
      let dBucket = byDate.get(entry.localDate);
      if (!dBucket) {
        dBucket = {
          localDate: entry.localDate,
          dateFolderName: entry.dateFolderName,
          hours: new Map(),
        };
        byDate.set(entry.localDate, dBucket);
      }
      const list = dBucket.hours.get(entry.hourFolderName) ?? [];
      list.push(entry);
      dBucket.hours.set(entry.hourFolderName, list);
    }

    return Array.from(byDate.values())
      .sort((a, b) => b.localDate.localeCompare(a.localDate))
      .map((d) => ({
        localDate: d.localDate,
        dateFolderName: d.dateFolderName,
        hourFolders: Array.from(d.hours.entries())
          .map(([hourFolderName, entries]) => ({
            hourFolderName,
            entries: [...entries].sort((a, b) =>
              a.startedAtIso.localeCompare(b.startedAtIso)
            ),
          }))
          .sort((a, b) =>
            (a.entries[0]?.startedAtIso || a.hourFolderName).localeCompare(
              b.entries[0]?.startedAtIso || b.hourFolderName
            )
          ),
      }));
  }, [dailyTranscripts]);

  const [selectedDate, setSelectedDate] = useState<string>(
    () => dateBuckets[0]?.localDate ?? ""
  );
  const [selectedHour, setSelectedHour] = useState<string>(
    () => dateBuckets[0]?.hourFolders[0]?.hourFolderName ?? ""
  );

  useEffect(() => {
    if (dateBuckets.length === 0) {
      setSelectedDate("");
      setSelectedHour("");
      return;
    }
    const foundDate =
      dateBuckets.find((d) => d.localDate === selectedDate) ?? dateBuckets[0];
    if (foundDate.localDate !== selectedDate) {
      setSelectedDate(foundDate.localDate);
    }
    const foundHour =
      foundDate.hourFolders.find((h) => h.hourFolderName === selectedHour) ??
      foundDate.hourFolders[0];
    if (foundHour && foundHour.hourFolderName !== selectedHour) {
      setSelectedHour(foundHour.hourFolderName);
    }
  }, [dateBuckets, selectedDate, selectedHour]);

  const activeDateBucket = dateBuckets.find((d) => d.localDate === selectedDate);
  const activeHourBucket = activeDateBucket?.hourFolders.find(
    (h) => h.hourFolderName === selectedHour
  );

  const renderedHourTxt = useMemo(() => {
    if (!activeDateBucket || !activeHourBucket) return "";
    return renderDailyTranscriptTxt(activeHourBucket.entries, {
      ownerDisplayName: ownerProfile?.displayName,
      dateFolderName: activeDateBucket.dateFolderName,
      hourFolderName: activeHourBucket.hourFolderName,
    });
  }, [activeDateBucket, activeHourBucket, ownerProfile?.displayName]);

  const handleAuthorize = async () => {
    setBusy(true);
    setActionErr(null);
    setActionMsg(null);
    try {
      const res = await onAuthorizeFolder();
      if (res.granted) {
        setActionMsg(
          `Authorized "${res.folderName || "Device Folder"}". Verified hourly transcripts will now save automatically.`
        );
      } else if (res.error) {
        setActionErr(res.error);
      }
    } catch (err: unknown) {
      setActionErr(
        err instanceof Error ? err.message : "Could not authorize folder."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRetry = async () => {
    setBusy(true);
    setActionErr(null);
    setActionMsg(null);
    try {
      const res = await onRetryPendingWrites();
      if (res.failedHours > 0) {
        setActionErr(
          res.errors[0] ||
            `${res.failedHours} hour slot(s) still need folder permission.`
        );
      } else if (res.flushedHours > 0) {
        setActionMsg(
          `Verified and wrote ${res.flushedHours} pending hourly transcript file(s).`
        );
      } else {
        setActionMsg("All hourly transcript files are already up to date.");
      }
    } catch (err: unknown) {
      setActionErr(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setBusy(false);
    }
  };

  const backendLabel =
    archiveStatus?.backend === "native_android_saf"
      ? `Android SAF Folder (${archiveStatus.authorizedFolderName || "Granted"})`
      : archiveStatus?.backend === "file_system_access"
      ? `Authorized Device Folder (${archiveStatus.authorizedFolderName || "Granted"})`
      : "IndexedDB Local Vault (No OS Folder Authorized Yet)";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-transcript-archive-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border border-[#2C334A] bg-[#111521] shadow-2xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2
              id="daily-transcript-archive-title"
              className="font-display text-2xl font-semibold text-[#F5EFE2]"
            >
              Daily Transcript Archive &amp; Hourly Rollover
            </h2>
            <p className="text-xs text-[#9CA3B8]">
              Continuous local archive organized by Date → Hour without
              interrupting active microphone recording.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Daily Transcript Archive"
            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-white/10 bg-[#181D2C] text-[#C9C4B8] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Runtime Status Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-white/10 bg-[#161B29] p-3">
              <div className="text-[11px] uppercase tracking-wider text-[#8E95A8]">
                Capture Status
              </div>
              <div className="mt-1 text-sm font-semibold text-[#F5EFE2]">
                {archiveStatus?.currentRecordingActive
                  ? archiveStatus.currentRecordingPaused
                    ? "Paused (Stream Held)"
                    : "Recording Live"
                  : "Idle"}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#161B29] p-3">
              <div className="text-[11px] uppercase tracking-wider text-[#8E95A8]">
                Active Hour Slot
              </div>
              <div className="mt-1 truncate text-xs font-semibold text-[#D4A353]">
                {archiveStatus?.currentHourDateFolder || "Local Date"}
              </div>
              <div className="truncate text-[11px] text-[#C9C4B8]">
                {archiveStatus?.currentHourSlot || "Current Hour"}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#161B29] p-3">
              <div className="text-[11px] uppercase tracking-wider text-[#8E95A8]">
                Last File Commit
              </div>
              <div className="mt-1 text-xs font-semibold text-[#F5EFE2]">
                {archiveStatus?.lastSavedAt
                  ? new Date(archiveStatus.lastSavedAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })
                  : "Not committed to disk yet"}
              </div>
              <div className="text-[11px] text-[#8E95A8]">
                {archiveStatus?.archivedSegmentsCount ?? 0} /{" "}
                {archiveStatus?.savedSegmentsCount ?? dailyTranscripts.length}{" "}
                segments verified
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#161B29] p-3">
              <div className="text-[11px] uppercase tracking-wider text-[#8E95A8]">
                Pending Write Queue
              </div>
              <div className="mt-1 text-sm font-semibold text-[#F5EFE2]">
                {archiveStatus?.pendingWritesCount ?? 0} pending
              </div>
              <div
                className={`text-[11px] ${
                  (archiveStatus?.failedWritesCount ?? 0) > 0
                    ? "text-amber-300"
                    : "text-[#8E95A8]"
                }`}
              >
                {archiveStatus?.failedWritesCount ?? 0} awaiting retry
              </div>
            </div>
          </div>

          {/* Storage Authorization & Honesty Panel */}
          <div className="rounded-xl border border-white/12 bg-[#161B29] p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F5EFE2]">
                  {archiveStatus?.folderAuthorized ? (
                    <FolderCheck className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <FolderOpen className="h-4 w-4 text-[#D4A353]" />
                  )}
                  <span>{backendLabel}</span>
                </div>
                <p className="max-w-2xl text-xs leading-relaxed text-[#9CA3B8]">
                  {archiveStatus?.folderAuthorized
                    ? "Verified hourly writes create Brain Castle/Daily Transcripts/YYYY-MM-DD DayName/HH-00 AM - HH-00 PM/transcript.txt in your authorized folder with read-back verification."
                    : fsaSupported
                    ? "Browser IndexedDB preserves every transcript inside this app, but does not automatically create ordinary Android or desktop OS folders without folder authorization. Authorize a folder below to write live hourly .txt files directly to disk."
                    : "This browser does not expose the File System Access directory picker. Every transcript remains durably stored inside IndexedDB and can be downloaded as clean .txt files below."}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {fsaSupported && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleAuthorize}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#D4A353] px-3.5 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-50"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>
                      {archiveStatus?.folderAuthorized
                        ? "Change Folder"
                        : "Authorize Folder"}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRetry}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-[#1D2336] px-3.5 py-2 text-xs font-medium text-[#EDE8DC] hover:bg-[#262E46] disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry Pending Writes</span>
                </button>

                {archiveStatus?.folderAuthorized &&
                  archiveStatus.backend === "file_system_access" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await onRevokeFolder();
                        setActionMsg(
                          "Detached folder handle. Transcripts remain safely in IndexedDB."
                        );
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-950/25 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-950/45 disabled:opacity-50"
                    >
                      <span>Disconnect</span>
                    </button>
                  )}
              </div>
            </div>

            {onToggleRetroactiveArchiveUpdate && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-white/10 bg-[#121623] px-3 py-2.5 text-xs text-[#E3DEC8]">
                <input
                  type="checkbox"
                  checked={allowRetroactiveArchiveUpdate}
                  disabled={busy}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setBusy(true);
                    setActionErr(null);
                    void onToggleRetroactiveArchiveUpdate(checked)
                      .then(() => {
                        setActionMsg(
                          checked
                            ? "Enabled retroactive speaker updates: completed 1-hour .txt files will replace saved speaker numbers when you rename speakers in the app."
                            : "Disabled retroactive speaker updates: already-saved 1-hour .txt files will keep original speaker numbers."
                        );
                      })
                      .catch((err: unknown) => {
                        setActionErr(
                          err instanceof Error
                            ? err.message
                            : "Could not update retroactive rename permission."
                        );
                      })
                      .finally(() => setBusy(false));
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-white/25 bg-[#0D1019] accent-[#D4A353]"
                />
                <span>
                  <span className="font-semibold text-[#F5EFE2]">
                    Update saved hourly files when speaker numbers are renamed
                  </span>
                  <span className="mt-0.5 block text-[11px] text-[#9CA3B8]">
                    Grants permission to replace saved labels like Speaker 004
                    with updated names inside already-committed 1-hour
                    transcript.txt files.
                  </span>
                </span>
              </label>
            )}

            {archiveStatus?.recoveryNotice && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{archiveStatus.recoveryNotice}</span>
              </div>
            )}

            {(actionMsg || actionErr || archiveStatus?.lastError) && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                  actionErr || archiveStatus?.lastError
                    ? "border-amber-500/35 bg-amber-950/25 text-amber-200"
                    : "border-emerald-500/30 bg-emerald-950/25 text-emerald-200"
                }`}
              >
                {actionErr || archiveStatus?.lastError ? (
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>
                  {actionErr || actionMsg || archiveStatus?.lastError}
                </span>
              </div>
            )}
          </div>

          {/* Date -> Hour Explorer */}
          {dateBuckets.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#141825] p-8 text-center">
              <Clock className="mx-auto h-7 w-7 text-[#9CA3B8]" />
              <div className="mt-2 font-display text-xl text-[#F5EFE2]">
                No Hourly Transcripts Logged Yet
              </div>
              <p className="mt-1 text-xs text-[#9CA3B8]">
                Start continuous microphone capture or process an audio session.
                Each hour with recognized speech automatically creates a
                timestamped transcript folder here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              {/* Date List */}
              <div className="space-y-2 md:col-span-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8E95A8]">
                  Date Folders
                </div>
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {dateBuckets.map((d) => {
                    const totalEntries = d.hourFolders.reduce(
                      (acc, h) => acc + h.entries.length,
                      0
                    );
                    const hasPending = d.hourFolders.some((h) =>
                      h.entries.some((e) => e.archiveStatus !== "archived")
                    );
                    const isActive = d.localDate === selectedDate;
                    return (
                      <button
                        key={d.localDate}
                        type="button"
                        onClick={() => {
                          setSelectedDate(d.localDate);
                          setSelectedHour(
                            d.hourFolders[0]?.hourFolderName ?? ""
                          );
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition-colors ${
                          isActive
                            ? "border-[#D4A353]/60 bg-[#22283C] text-[#F5EFE2]"
                            : "border-white/10 bg-[#151927] text-[#B4B9C9] hover:bg-[#1B2031]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-medium truncate">
                            <Calendar className="h-3.5 w-3.5 shrink-0 text-[#D4A353]" />
                            <span className="truncate">{d.dateFolderName}</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#8E95A8]">
                            {d.hourFolders.length} hour
                            {d.hourFolders.length === 1 ? "" : "s"} ·{" "}
                            {totalEntries} segment
                            {totalEntries === 1 ? "" : "s"}
                          </div>
                        </div>
                        {hasPending && (
                          <AlertCircle
                            className="h-4 w-4 shrink-0 text-amber-300"
                            aria-label="Contains segments pending file write"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Hour Folders & Content */}
              <div className="space-y-3 md:col-span-8">
                {activeDateBucket && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8E95A8]">
                        Hour Slots — {activeDateBucket.dateFolderName}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const allDayEntries =
                            activeDateBucket.hourFolders.flatMap(
                              (h) => h.entries
                            );
                          const txt = renderDailyTranscriptTxt(allDayEntries, {
                            ownerDisplayName: ownerProfile?.displayName,
                            dateFolderName: activeDateBucket.dateFolderName,
                          });
                          downloadTxtFile(
                            `${activeDateBucket.localDate}-full-day-transcript.txt`,
                            txt
                          );
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#191F30] px-2.5 py-1.5 text-[11px] font-medium text-[#EDE8DC] hover:bg-[#232B42]"
                      >
                        <Download className="h-3 w-3" />
                        <span>Download Full Day (.txt)</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {activeDateBucket.hourFolders.map((h) => {
                        const isHourActive = h.hourFolderName === selectedHour;
                        const allArchived = h.entries.every(
                          (e) => e.archiveStatus === "archived"
                        );
                        return (
                          <button
                            key={h.hourFolderName}
                            type="button"
                            onClick={() => setSelectedHour(h.hourFolderName)}
                            className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                              isHourActive
                                ? "border-[#D4A353]/70 bg-[#252B40] text-[#F5EFE2]"
                                : "border-white/10 bg-[#151927] text-[#B4B9C9] hover:bg-[#1B2031]"
                            }`}
                          >
                            <div className="font-medium">
                              {h.hourFolderName}
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#8E95A8]">
                              {h.entries.length} seg ·{" "}
                              {allArchived
                                ? "File Verified"
                                : "Stored in IndexedDB"}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {activeHourBucket && (
                      <div className="rounded-xl border border-white/10 bg-[#0D1019] p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                          <div className="min-w-0 font-mono text-[11px] text-[#D4A353] truncate">
                            Brain Castle/Daily Transcripts/
                            {activeDateBucket.dateFolderName}/
                            {activeHourBucket.hourFolderName}/transcript.txt
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              downloadTxtFile(
                                `${activeDateBucket.localDate}-${activeHourBucket.hourFolderName.replace(
                                  /\s+/g,
                                  "_"
                                )}-transcript.txt`,
                                renderedHourTxt
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4A353] px-3 py-1.5 text-[11px] font-semibold text-[#11131C] hover:bg-[#E2B567]"
                          >
                            <Download className="h-3 w-3" />
                            <span>Download Hour transcript.txt</span>
                          </button>
                        </div>

                        <pre className="max-h-64 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[#E3DEC8]">
                          {renderedHourTxt}
                        </pre>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
