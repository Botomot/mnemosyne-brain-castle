import assert from "node:assert/strict";
import {
  getLocalFolderMetadata,
  renderDailyTranscriptTxt,
  splitSegmentAcrossHourlyBoundaries,
} from "../src/services/transcriptArchive";
import { DailyTranscriptEntry } from "../src/types/brainCastle";

function run(): void {
  // 1. Verify hour slot labels around midnight and noon
  const midnightStart = new Date(2026, 11, 6, 0, 15, 0).getTime();
  const midnightMeta = getLocalFolderMetadata(midnightStart);
  assert.equal(midnightMeta.localDate, "2026-12-06");
  assert.equal(midnightMeta.hourFolderName, "12-00 AM - 01-00 AM");
  assert.match(
    midnightMeta.relativePath,
    /^Brain Castle\/Daily Transcripts\/2026-12-06 \w+\/12-00 AM - 01-00 AM\/transcript\.txt$/
  );

  const noonStart = new Date(2026, 11, 6, 12, 5, 0).getTime();
  const noonMeta = getLocalFolderMetadata(noonStart);
  assert.equal(noonMeta.hourFolderName, "12-00 PM - 01-00 PM");

  // 2. Verify continuous split across an hourly boundary with zero lost or duplicated words
  const crossHourStart = new Date(2026, 11, 6, 10, 59, 40).getTime();
  const crossHourEnd = new Date(2026, 11, 6, 11, 0, 20).getTime();
  const sampleText =
    "one two three four five six seven eight nine ten eleven twelve";

  const splitHourly = splitSegmentAcrossHourlyBoundaries({
    baseId: "seg_hour_cross",
    ownerId: "owner_test",
    sessionId: "session_continuous",
    sessionTitle: "Continuous Recording",
    startMs: crossHourStart,
    endMs: crossHourEnd,
    text: sampleText,
    speakerId: "spk_1",
    speakerLabel: "Speaker 001",
    language: "en",
    confidence: 0.94,
  });

  assert.equal(splitHourly.length, 2);
  assert.equal(splitHourly[0].hourFolderName, "10-00 AM - 11-00 AM");
  assert.equal(splitHourly[1].hourFolderName, "11-00 AM - 12-00 PM");
  assert.equal(
    `${splitHourly[0].text} ${splitHourly[1].text}`,
    sampleText,
    "Hourly word split must preserve exact words without loss or duplication"
  );

  // 3. Verify continuous split across midnight date boundary
  const preMidnight = new Date(2026, 11, 6, 23, 59, 45).getTime();
  const postMidnight = new Date(2026, 11, 7, 0, 0, 15).getTime();
  const splitMidnight = splitSegmentAcrossHourlyBoundaries({
    baseId: "seg_midnight_cross",
    ownerId: "owner_test",
    sessionId: "session_midnight",
    sessionTitle: "Midnight Rollover",
    startMs: preMidnight,
    endMs: postMidnight,
    text: "late night thought flowing cleanly into tomorrow morning",
    speakerLabel: "Owner",
  });

  assert.equal(splitMidnight.length, 2);
  assert.equal(splitMidnight[0].localDate, "2026-12-06");
  assert.equal(splitMidnight[0].hourFolderName, "11-00 PM - 12-00 AM");
  assert.equal(splitMidnight[1].localDate, "2026-12-07");
  assert.equal(splitMidnight[1].hourFolderName, "12-00 AM - 01-00 AM");

  // 4. Verify deterministic TXT rendering and segment deduplication
  const duplicateEntry: DailyTranscriptEntry = { ...splitHourly[0] };
  const rendered = renderDailyTranscriptTxt(
    [splitHourly[0], duplicateEntry],
    {
      ownerDisplayName: "Primary User",
      dateFolderName: splitHourly[0].dateFolderName,
      hourFolderName: splitHourly[0].hourFolderName,
    }
  );

  assert.ok(
    rendered.includes("BRAIN CASTLE DAILY TRANSCRIPT ARCHIVE — Primary User")
  );
  assert.ok(
    rendered.includes(
      `Path: Brain Castle/Daily Transcripts/${splitHourly[0].dateFolderName}/10-00 AM - 11-00 AM/transcript.txt`
    )
  );
  const occurrences = rendered.split(splitHourly[0].text).length - 1;
  assert.equal(occurrences, 1, "Duplicate segmentId must render exactly once");

  console.log("ALL CORE ARCHIVE TESTS PASSED");
}

run();
