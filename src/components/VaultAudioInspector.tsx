import React, { useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Play,
  Volume2,
} from "lucide-react";
import { getChunksForSession } from "../db/indexedDb";
import {
  AudioInspectionReport,
  getAudioDiagnosticForSession,
  inspectAndValidateSessionAudio,
} from "../services/audioDiagnostics";
import { AudioSession, ProcessingJob } from "../types/brainCastle";

interface VaultAudioInspectorProps {
  session: AudioSession;
  job?: ProcessingJob;
}

export const VaultAudioInspector: React.FC<VaultAudioInspectorProps> = ({
  session,
  job,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<AudioInspectionReport | null>(() =>
    getAudioDiagnosticForSession(session.id)
  );
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);

  useEffect(() => {
    setReport(getAudioDiagnosticForSession(session.id));
  }, [session.id, session.updatedAt, job?.updatedAt]);

  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  if (session.chunkIds.length === 0) {
    return null;
  }

  const handleInspectAndPlay = async () => {
    if (expanded && audioUrl) {
      setExpanded(false);
      return;
    }

    setExpanded(true);
    setLoading(true);
    setProbeError(null);
    try {
      const chunks = await getChunksForSession(session.id);
      const res = await inspectAndValidateSessionAudio({
        sessionId: session.id,
        session,
        chunks,
        idbSaveVerified:
          chunks.length === session.chunkIds.length && chunks.length > 0,
        finalized: session.status !== "recording",
        decodeAudio: true,
      });
      setReport(res.report);

      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
      if (res.combinedBlob.size > 0) {
        setAudioUrl(URL.createObjectURL(res.combinedBlob));
      } else {
        setAudioUrl(null);
      }
    } catch (err: unknown) {
      setProbeError(
        err instanceof Error ? err.message : "Could not inspect local audio."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleInspectAndPlay()}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#1B2030] px-3 py-1 text-xs font-medium text-[#EDE8DC] hover:border-[#D4A353]/50 hover:bg-[#242B40]"
        >
          {audioUrl && expanded ? (
            <Volume2 className="h-3.5 w-3.5 text-[#D4A353]" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5 text-[#D4A353]" aria-hidden="true" />
          )}
          <span>
            {loading
              ? "Inspecting Audio..."
              : expanded
              ? "Hide Audio Player & Diagnostics"
              : "Listen & Validate Audio"}
          </span>
        </button>

        {report && (
          <span
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
              report.isValidForProcessing
                ? "bg-emerald-950/50 text-emerald-300 border border-emerald-500/30"
                : "bg-rose-950/50 text-rose-300 border border-rose-500/30"
            }`}
          >
            {report.isValidForProcessing ? (
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-3 w-3" aria-hidden="true" />
            )}
            <span>
              {report.isValidForProcessing
                ? `Valid ${report.detectedContainer.toUpperCase()} (${report.chunkCount} chunk${
                    report.chunkCount === 1 ? "" : "s"
                  })`
                : `Invalid (${report.decodeStatus.replace(/_/g, " ")})`}
            </span>
          </span>
        )}
      </div>

      {expanded && (
        <div className="space-y-2.5 rounded-lg border border-white/10 bg-[#0E121D] p-3 text-xs">
          {probeError && (
            <div className="text-rose-300">{probeError}</div>
          )}

          {audioUrl && (
            <div>
              <div className="mb-1 text-[11px] text-[#9CA3B8]">
                Local On-Device Playback Preview
              </div>
              <audio
                controls
                preload="metadata"
                src={audioUrl}
                className="h-9 w-full"
              />
            </div>
          )}

          {report && (
            <div className="space-y-1.5 text-[11px] text-[#B4B9C9] tabular-nums">
              <div className="flex items-center gap-1.5 font-medium text-[#D4A353]">
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Audio Pipeline Diagnostics</span>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
                <div>
                  <span className="text-[#8E95A8]">Bytes:</span>{" "}
                  {report.totalBytes.toLocaleString()} B
                </div>
                <div>
                  <span className="text-[#8E95A8]">Chunks:</span>{" "}
                  {report.chunkCount} ({report.chunkSizes.join(" + ")} B)
                </div>
                <div>
                  <span className="text-[#8E95A8]">Container:</span>{" "}
                  {report.detectedContainer.toUpperCase()} ({report.normalizedMime})
                </div>
                <div>
                  <span className="text-[#8E95A8]">Recorded:</span>{" "}
                  {(report.recordingDurationMs / 1000).toFixed(2)}s
                </div>
                <div>
                  <span className="text-[#8E95A8]">Decoded:</span>{" "}
                  {report.decodedDurationSec !== undefined
                    ? `${report.decodedDurationSec.toFixed(2)}s (${report.sampleRate ?? "?"} Hz)`
                    : report.decodeStatus}
                </div>
                <div>
                  <span className="text-[#8E95A8]">IndexedDB:</span>{" "}
                  {report.idbSaveVerified ? "Verified" : "Size mismatch"} ·{" "}
                  {report.finalized ? "Finalized" : "Unfinalized"}
                </div>
                {report.rmsLevel !== undefined && (
                  <div>
                    <span className="text-[#8E95A8]">Signal RMS/Peak:</span>{" "}
                    {report.rmsLevel.toFixed(4)} / {(report.peakLevel ?? 0).toFixed(4)}
                  </div>
                )}
                {report.geminiStatus !== undefined && (
                  <div>
                    <span className="text-[#8E95A8]">Gemini HTTP:</span>{" "}
                    {report.geminiStatus} ({report.geminiPayloadBytes ?? 0} B)
                  </div>
                )}
              </div>
              {report.validationFailureReason && (
                <div className="rounded border border-rose-500/30 bg-rose-950/30 p-2 text-rose-200">
                  Validation diagnosis: {report.validationFailureReason}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
