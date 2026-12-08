import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, Pause, Play, Square } from "lucide-react";
import { Castle3DView } from "./components/Castle3DView";
import { CastleMapView } from "./components/CastleMapView";
import { CaptureModal } from "./components/CaptureModal";
import { ConstellationView } from "./components/ConstellationView";
import { DailyTranscriptArchiveModal } from "./components/DailyTranscriptArchiveModal";
import { ManualMemoryModal } from "./components/ManualMemoryModal";
import { MemoryDetailModal } from "./components/MemoryDetailModal";
import { RoomView } from "./components/RoomView";
import { SearchView } from "./components/SearchView";
import { SettingsView } from "./components/SettingsView";
import { SpeakerManagementModal } from "./components/SpeakerManagementModal";
import {
  OnboardingStepId,
  WelcomeOnboardingModal,
} from "./components/WelcomeOnboardingModal";
import {
  DEFAULT_SETTINGS,
  assignSpeakerName,
  confirmSpeakerSegmentMatch,
  createDefaultAccountState,
  createDefaultCastleWorldState,
  createOrEnsureOwnerProfile,
  deleteAudioDataForSession,
  deleteMemory,
  deleteOwnerVaultData,
  deleteRelationship,
  deleteSessionAndJob,
  deleteSpeakerProfileAndBiometrics,
  exportCastleBundle,
  getActiveOwnerProfile,
  getAllAudioSessions,
  getAllContextEntities,
  getAllConversations,
  getAllDailyTranscripts,
  getAllMemories,
  getAllOwnerProfiles,
  getAllProcessingJobs,
  getAllRelationships,
  getAllSpeakerProfiles,
  getAllSpeakerSamples,
  getCastleWorldState,
  getIdentityEvents,
  getOwnerProfileByGoogleUid,
  getSettings,
  getStorageStatus,
  getUserAccountState,
  importCastleBundle,
  initializeCastleDatabase,
  markSpeakerProfileAsDistinct,
  markSpeakerSegmentDifferentPerson,
  mergeSpeakerProfiles,
  moveMemoryLocation,
  reclusterAllMemories,
  restoreMemoryOriginalLocation,
  runSpeakerSampleRetentionSweep,
  saveCastleWorldState,
  saveMemoriesBatch,
  saveMemory,
  saveOwnerProfile,
  saveRelationship,
  saveSettings,
  saveUserAccountState,
  switchActiveOwnerProfile,
  undoIdentityEvent,
  wipeAllVoiceBiometrics,
} from "./db/indexedDb";
import {
  ActiveRecorderHandle,
  MicSensitivityMode,
  createTextNoteSession,
  importAudioFileSession,
  startConsentedRecordingSession,
} from "./services/audioCapture";
import { DrawerDefinition } from "./services/castleWorldPlanner";
import {
  deleteGoogleAccountAndCloudData,
  isFirebaseConfigured,
  listMySharedMemories,
  pullCloudMemories,
  shareMemoryDeliberately,
  signInWithGooglePopup,
  signOutGoogleAccount,
  subscribeToAuthState,
  syncSelectedMemoriesToCloud,
  testFirestoreConnection,
  unshareMemory,
  updateCloudAccountPreferences,
} from "./services/firebaseClient";
import {
  AiServerHealth,
  checkAiServerHealth,
  enqueueSessionJob,
  processJob,
  resumeQueuedCloudEscalations,
  runRetentionSweep,
} from "./services/geminiPipeline";
import { localModelManager } from "./services/modelManager";
import {
  NativeRecordingServiceStatus,
  getNativeHostEnvironment,
  pauseNativeRecording,
  readNativeRecordingStatus,
  resumeNativeRecording,
  setNativeAllowRetroactiveTranscriptRename,
  startNativeForegroundRecording,
  stopNativeRecording,
  subscribeNativeArchiveAuthorization,
  subscribeNativeRecordingUpdates,
  syncSpeakerNameInNativeTranscripts,
} from "./services/nativeAndroidBridge";
import { hourlyTranscriptArchiver } from "./services/hourlyTranscriptArchiver";
import { createRelationshipRecord } from "./services/relationshipEngine";
import { transcribeSingleAudioBlob } from "./services/processingRouter";
import { ROOM_AREAS } from "./services/spatialPlacement";
import {
  AudioSession,
  CastleExportBundle,
  CastleWorldState,
  ContextEntity,
  ConversationRecord,
  DailyTranscriptEntry,
  IdentityMergeEvent,
  Memory,
  MemoryRelationship,
  OwnerProfile,
  OwnerStorageMode,
  PermanentRoomId,
  ProcessingJob,
  RelationshipType,
  RoomId,
  SharedMemoryInfo,
  SpeakerProfile,
  SpeakerSampleClip,
  StorageStatus,
  TranscriptArchiveRuntimeStatus,
  UserAccountState,
  UserSettings,
} from "./types/brainCastle";

type AppView = "castle" | "room" | "constellation" | "settings";

export default function App() {
  const [hasEnteredCastle, setHasEnteredCastle] = useState(false);
  const [view, setView] = useState<AppView>("castle");
  const [castleRenderMode, setCastleRenderMode] = useState<"3d" | "2d">("3d");
  const [activeRoom, setActiveRoom] = useState<RoomId>("knowledge_library");
  const [focusTarget, setFocusTarget] = useState<{
    roomId: RoomId | "courtyard";
    memoryId?: string;
    nonce: number;
  } | null>(null);

  const [ownerProfile, setOwnerProfile] = useState<OwnerProfile | null>(null);
  const [allOwners, setAllOwners] = useState<OwnerProfile[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [relationships, setRelationships] = useState<MemoryRelationship[]>([]);
  const [sessions, setSessions] = useState<AudioSession[]>([]);
  const [jobs, setJobs] = useState<ProcessingJob[]>([]);
  const [speakerProfiles, setSpeakerProfiles] = useState<SpeakerProfile[]>([]);
  const [speakerSamples, setSpeakerSamples] = useState<SpeakerSampleClip[]>([]);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [contextEntities, setContextEntities] = useState<ContextEntity[]>([]);
  const [dailyTranscripts, setDailyTranscripts] = useState<DailyTranscriptEntry[]>([]);
  const [identityEvents, setIdentityEvents] = useState<IdentityMergeEvent[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [worldState, setWorldState] = useState<CastleWorldState>(
    createDefaultCastleWorldState
  );
  const [account, setAccount] = useState<UserAccountState>(
    createDefaultAccountState
  );
  const [sharedMemories, setSharedMemories] = useState<SharedMemoryInfo[]>([]);
  const [cloudReachable, setCloudReachable] = useState<{
    ok: boolean;
    message?: string;
  }>({ ok: true });
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [aiHealth, setAiHealth] = useState<AiServerHealth>({
    providerId: "gemini_server_proxy",
    displayName: "Google Gemini (Server Proxy)",
    online: typeof navigator !== "undefined" ? navigator.onLine : true,
    configured: false,
    textModels: ["gemini-4-hydrogen", "gemini-3.1-flash-lite"],
    transcribeModels: ["gemini-3.5-transcribe"],
    embeddingModel: "gemini-embedding-2",
  });
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  // Overlays & Modals
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingInitialStep, setOnboardingInitialStep] =
    useState<OnboardingStepId>("entrance");
  const [standaloneVoiceSetup, setStandaloneVoiceSetup] = useState(false);
  const [showSpeakerModal, setShowSpeakerModal] = useState(false);
  const [focusedSpeakerId, setFocusedSpeakerId] = useState<string | null>(null);
  const [showSearchOverlay, setShowSearchOverlay] = useState(false);
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(null);
  const [showCaptureModal, setShowCaptureModal] = useState(false);
  const [manualCreateRoom, setManualCreateRoom] =
    useState<PermanentRoomId | null>(null);

  const recorderRef = useRef<ActiveRecorderHandle | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isRecordingPaused, setIsRecordingPaused] = useState(false);
  const [supportsPause, setSupportsPause] = useState(false);
  const [recordingElapsedMs, setRecordingElapsedMs] = useState(0);
  const [recordingChunks, setRecordingChunks] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [liveTranscribeStatus, setLiveTranscribeStatus] = useState("");
  const [nativeHost] = useState(() => getNativeHostEnvironment());
  const [nativeServiceStatus, setNativeServiceStatus] =
    useState<NativeRecordingServiceStatus | null>(() => readNativeRecordingStatus());
  const [archiveRuntimeStatus, setArchiveRuntimeStatus] =
    useState<TranscriptArchiveRuntimeStatus | null>(null);
  const [showTranscriptArchiveModal, setShowTranscriptArchiveModal] =
    useState(false);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const firebaseConfigured = isFirebaseConfigured();

  const refreshAllState = useCallback(async () => {
    const [
      activeOwner,
      ownersList,
      mems,
      rels,
      sess,
      jobList,
      userSet,
      acc,
      profiles,
      samples,
      convs,
      entities,
      transcripts,
      events,
      cWorldState,
    ] = await Promise.all([
      getActiveOwnerProfile(),
      getAllOwnerProfiles(),
      getAllMemories(),
      getAllRelationships(),
      getAllAudioSessions(),
      getAllProcessingJobs(),
      getSettings(),
      getUserAccountState(),
      getAllSpeakerProfiles(),
      getAllSpeakerSamples(),
      getAllConversations(),
      getAllContextEntities(),
      getAllDailyTranscripts(),
      getIdentityEvents(),
      getCastleWorldState(),
    ]);
    const storage = await getStorageStatus(userSet.maxStorageMb);
    setOwnerProfile(activeOwner);
    setAllOwners(ownersList);
    setMemories(mems);
    setRelationships(rels);
    setSessions(sess);
    setJobs(jobList);
    setSettings(userSet);
    setAccount(acc);
    setSpeakerProfiles(profiles);
    setSpeakerSamples(samples);
    setConversations(convs);
    setContextEntities(entities);
    setDailyTranscripts(transcripts);
    setIdentityEvents(events);
    setWorldState(cWorldState);
    setStorageStatus(storage);
    return { acc, activeOwner };
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const init = await initializeCastleDatabase();
        const [health, userSet, conn] = await Promise.all([
          checkAiServerHealth(),
          getSettings(),
          testFirestoreConnection(),
        ]);
        await runRetentionSweep(userSet.retentionHours);
        await runSpeakerSampleRetentionSweep().catch(() => 0);
        await hourlyTranscriptArchiver.recoverPendingWrites().catch(() => null);
        if (!mounted) return;
        setAiHealth(health);
        setCloudReachable(conn);
        const { activeOwner } = await refreshAllState();
        if (nativeHost.isNativeAndroidLauncher) {
          setNativeAllowRetroactiveTranscriptRename(
            userSet.allowRetroactiveSpeakerRenameInSavedTranscripts !== false
          );
          if (!userSet.launcherHomeMode) {
            const launcherSettings = { ...userSet, launcherHomeMode: true };
            await saveSettings(launcherSettings);
            if (mounted) setSettings(launcherSettings);
          }
        }
        if (mounted && (!activeOwner || !activeOwner.onboardingCompleted)) {
          const resumeStep: OnboardingStepId = !activeOwner
            ? "entrance"
            : activeOwner.onboardingStepCompleted >= 2
            ? "voice_enrollment"
            : activeOwner.onboardingStepCompleted === 1
            ? "storage_login"
            : "owner_profile";
          setOnboardingInitialStep(resumeStep);
          setStandaloneVoiceSetup(false);
          setShowOnboarding(true);
        }
        if (init.recoveredJobs > 0) {
          setBannerNotice(
            `Recovered ${init.recoveredJobs} interrupted processing job(s). Source audio preserved safely.`
          );
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    const unsubArchive = hourlyTranscriptArchiver.subscribe((status) => {
      if (mounted) setArchiveRuntimeStatus(status);
    });

    const unsubNative = subscribeNativeRecordingUpdates((status) => {
      if (!mounted) return;
      setNativeServiceStatus(status);
      setIsRecording(status.isRunning);
      setIsRecordingPaused(status.isPaused);
      setSupportsPause(true);
      setRecordingElapsedMs(status.elapsedMs);
      setRecordingChunks(status.chunkCount);
    });

    const unsubNativeSaf = subscribeNativeArchiveAuthorization(async (res) => {
      if (!mounted) return;
      if (res.granted) {
        await hourlyTranscriptArchiver.flushPendingWrites().catch(() => null);
        await refreshAllState();
        setBannerNotice(
          `Authorized Android folder "${res.folderName || "SAF Folder"}" and flushed pending transcripts.`
        );
      }
    });

    const unsubAuth = subscribeToAuthState(async (fbUser) => {
      if (!mounted) return;
      if (fbUser && fbUser.emailVerified) {
        const list = await listMySharedMemories(fbUser.uid).catch(() => []);
        if (mounted) setSharedMemories(list);
      } else {
        setSharedMemories([]);
      }
    });

    const handleOnline = async () => {
      setIsOnline(true);
      const [health, conn, latestSettings] = await Promise.all([
        checkAiServerHealth(),
        testFirestoreConnection(),
        getSettings(),
      ]);
      setAiHealth(health);
      setCloudReachable(conn);
      if (health.configured) {
        const upgraded = await resumeQueuedCloudEscalations(
          latestSettings,
          () => void refreshAllState()
        );
        if (upgraded > 0) {
          await refreshAllState();
          setBannerNotice(
            `Completed optional Gemini refinement for ${upgraded} queued local session(s).`
          );
        }
      }
    };
    const handleOffline = () => setIsOnline(false);

    const handleNativeSync = () => {
      if (!mounted || !nativeHost.isNativeAndroidLauncher) return;
      const latest = readNativeRecordingStatus();
      if (latest) {
        setNativeServiceStatus(latest);
        setIsRecording(latest.isRunning);
        setIsRecordingPaused(latest.isPaused);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        handleNativeSync();
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", handleNativeSync);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      mounted = false;
      unsubArchive();
      unsubNative();
      unsubNativeSaf();
      unsubAuth();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", handleNativeSync);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [nativeHost.isNativeAndroidLauncher, refreshAllState]);

  // Live recording timer & Model Manager recording priority guard
  useEffect(() => {
    localModelManager.setRecordingPriorityActive(isRecording);
    if (!isRecording) return;
    const id = window.setInterval(() => {
      if (recorderRef.current) {
        setRecordingElapsedMs(recorderRef.current.getElapsedMs());
      }
    }, 500);
    return () => clearInterval(id);
  }, [isRecording]);

  const handleEnterCastle = () => {
    if (!ownerProfile || !ownerProfile.onboardingCompleted) {
      setOnboardingInitialStep(
        !ownerProfile ? "entrance" : "owner_profile"
      );
      setStandaloneVoiceSetup(false);
      setShowOnboarding(true);
      return;
    }
    setHasEnteredCastle(true);
  };

  const handleSaveOwnerDraft = async (options: {
    ownerId: string;
    displayName: string;
    onboardingStepCompleted?: number;
  }): Promise<OwnerProfile> => {
    const saved = await createOrEnsureOwnerProfile({
      ownerId: options.ownerId,
      displayName: options.displayName,
      onboardingStepCompleted: options.onboardingStepCompleted ?? 1,
    });
    await refreshAllState();
    return saved;
  };

  const handleSaveStorageConfig = async (options: {
    ownerId: string;
    mode: OwnerStorageMode;
    cloudSyncEnabled: boolean;
    localArchiveEnabled: boolean;
  }): Promise<OwnerProfile> => {
    const base =
      (await getActiveOwnerProfile()) ??
      (await createOrEnsureOwnerProfile({
        ownerId: options.ownerId,
        displayName: ownerProfile?.displayName || "Castle Keeper",
        onboardingStepCompleted: 2,
      }));
    const updated = await saveOwnerProfile({
      ...base,
      onboardingStepCompleted: Math.max(base.onboardingStepCompleted, 2),
      storageConfig: {
        ...base.storageConfig,
        mode: options.mode,
        cloudSyncEnabled:
          options.mode === "google_linked" ? options.cloudSyncEnabled : false,
        localArchiveEnabled: options.localArchiveEnabled,
        updatedAt: new Date().toISOString(),
      },
    });
    await saveSettings({
      ...settings,
      transcriptArchiveEnabled: options.localArchiveEnabled,
    });
    await refreshAllState();
    return updated;
  };

  const handleLinkGoogleAccount = async (
    targetOwnerId: string
  ): Promise<OwnerProfile> => {
    const res = await signInWithGooglePopup();
    const existingForUid = await getOwnerProfileByGoogleUid(res.uid);
    if (existingForUid && existingForUid.id !== targetOwnerId) {
      await switchActiveOwnerProfile(existingForUid.id);
      const switched = await createOrEnsureOwnerProfile({
        ownerId: existingForUid.id,
        displayName: existingForUid.displayName || res.displayName,
        linkedGoogleUid: res.uid,
        linkedEmail: res.email,
        photoURL: res.photoURL,
        storageMode: "google_linked",
        cloudSyncEnabled: existingForUid.storageConfig.cloudSyncEnabled,
        audioBackupOptIn: existingForUid.storageConfig.audioBackupOptIn,
      });
      await refreshAllState();
      const shared = await listMySharedMemories(res.uid).catch(() => []);
      setSharedMemories(shared);
      return switched;
    }

    const updated = await createOrEnsureOwnerProfile({
      ownerId: targetOwnerId,
      displayName: ownerProfile?.displayName || res.displayName || "Castle Keeper",
      linkedGoogleUid: res.uid,
      linkedEmail: res.email,
      photoURL: res.photoURL,
      storageMode: "google_linked",
      cloudSyncEnabled: false,
      audioBackupOptIn: false,
      onboardingStepCompleted: 2,
    });
    await refreshAllState();
    const shared = await listMySharedMemories(res.uid).catch(() => []);
    setSharedMemories(shared);
    return updated;
  };

  const handleUnlinkGoogleAccount = async (
    targetOwnerId: string
  ): Promise<OwnerProfile> => {
    await signOutGoogleAccount().catch(() => {});
    const current = (await getActiveOwnerProfile()) ?? ownerProfile;
    const saved = await createOrEnsureOwnerProfile({
      ownerId: targetOwnerId,
      displayName: current?.displayName || "Castle Keeper",
      linkedGoogleUid: undefined,
      linkedEmail: undefined,
      photoURL: undefined,
      storageMode: "local_only",
      cloudSyncEnabled: false,
      audioBackupOptIn: false,
    });
    setSharedMemories([]);
    await refreshAllState();
    return saved;
  };

  const handleSignInGoogle = async (): Promise<void> => {
    const res = await signInWithGooglePopup();
    const existingForUid = await getOwnerProfileByGoogleUid(res.uid);
    if (existingForUid && existingForUid.id !== ownerProfile?.id) {
      await switchActiveOwnerProfile(existingForUid.id);
      await createOrEnsureOwnerProfile({
        ownerId: existingForUid.id,
        displayName: existingForUid.displayName,
        linkedGoogleUid: res.uid,
        linkedEmail: res.email,
        photoURL: res.photoURL,
        storageMode: "google_linked",
      });
      await refreshAllState();
      const shared = await listMySharedMemories(res.uid).catch(() => []);
      setSharedMemories(shared);
      setBannerNotice(
        `Switched to isolated vault for "${existingForUid.displayName}" (${res.email}).`
      );
      return;
    }

    const active = await createOrEnsureOwnerProfile({
      ownerId: ownerProfile?.id || undefined,
      displayName:
        ownerProfile?.displayName || res.displayName || "Castle Keeper",
      linkedGoogleUid: res.uid,
      linkedEmail: res.email,
      photoURL: res.photoURL,
      storageMode: "google_linked",
      cloudSyncEnabled: ownerProfile?.storageConfig.cloudSyncEnabled ?? false,
      audioBackupOptIn: ownerProfile?.storageConfig.audioBackupOptIn ?? false,
      onboardingCompleted: ownerProfile?.onboardingCompleted ?? true,
    });
    await refreshAllState();
    const shared = await listMySharedMemories(res.uid).catch(() => []);
    setSharedMemories(shared);
    setBannerNotice(
      `Linked ${res.email} to owner "${active.displayName}". Cloud sync remains ${
        active.storageConfig.cloudSyncEnabled ? "enabled" : "off (local-first)"
      }.`
    );
  };

  const handleCompleteOnboarding = async (completedOwnerId: string) => {
    const current = (await getActiveOwnerProfile()) ?? ownerProfile;
    await createOrEnsureOwnerProfile({
      ownerId: completedOwnerId,
      displayName: current?.displayName || account.ownerDisplayName || "Castle Keeper",
      onboardingCompleted: true,
      onboardingStepCompleted: 4,
    });
    await saveUserAccountState({
      ...account,
      ownerId: completedOwnerId,
      onboardingCompleted: true,
      voiceEnrollmentPrompted: true,
    });
    await refreshAllState();
    setShowOnboarding(false);
    setStandaloneVoiceSetup(false);
    setHasEnteredCastle(true);
  };

  const handleSignOutGoogle = async () => {
    await signOutGoogleAccount();
    if (ownerProfile) {
      await saveOwnerProfile({
        ...ownerProfile,
        linkedGoogleUid: undefined,
        linkedEmail: undefined,
        photoURL: undefined,
        storageConfig: {
          ...ownerProfile.storageConfig,
          mode: "local_only",
          cloudSyncEnabled: false,
          audioBackupOptIn: false,
          updatedAt: new Date().toISOString(),
        },
      });
    }
    const next = await saveUserAccountState({
      ...account,
      userId: ownerProfile?.id || account.ownerId || "local_owner",
      googleUid: undefined,
      email: undefined,
      displayName: ownerProfile?.displayName,
      photoURL: undefined,
      mode: "local",
      cloudSyncEnabled: false,
      audioBackupOptIn: false,
    });
    setAccount(next);
    setSharedMemories([]);
    await refreshAllState();
  };

  const handleDeleteAccount = async () => {
    await deleteGoogleAccountAndCloudData();
    await handleSignOutGoogle();
  };

  const handleUpdateOwnerDisplayName = async (nextName: string) => {
    if (!ownerProfile) return;
    const clean = nextName.trim().slice(0, 80);
    if (!clean) throw new Error("Owner display name cannot be empty.");
    await saveOwnerProfile({
      ...ownerProfile,
      displayName: clean,
    });
    if (ownerProfile.primarySpeakerId) {
      await assignSpeakerName(ownerProfile.primarySpeakerId, clean, true).catch(
        () => {}
      );
      void hourlyTranscriptArchiver.flushPendingWrites().catch(() => null);
    }
    await refreshAllState();
  };

  const handleSwitchOwner = async (targetOwnerId: string) => {
    await switchActiveOwnerProfile(targetOwnerId);
    await hourlyTranscriptArchiver.recoverPendingWrites().catch(() => null);
    await refreshAllState();
    setSelectedMemoryId(null);
    setView("castle");
    setBannerNotice("Switched active isolated Brain Castle owner vault.");
  };

  const handleCreateSeparateOwnerVault = async (displayName: string) => {
    const clean = displayName.trim().slice(0, 80);
    if (!clean) throw new Error("Owner display name cannot be empty.");
    await createOrEnsureOwnerProfile({
      displayName: clean,
      storageMode: "local_only",
      cloudSyncEnabled: false,
      onboardingCompleted: true,
      onboardingStepCompleted: 4,
      explicitAdditionalOwner: true,
    });
    await hourlyTranscriptArchiver.recoverPendingWrites().catch(() => null);
    await refreshAllState();
    setSelectedMemoryId(null);
    setBannerNotice(`Created isolated local vault for "${clean}".`);
  };

  const handleDeleteLocalOwnerVault = async () => {
    if (!ownerProfile) return;
    const deletedName = ownerProfile.displayName;
    const { nextActiveOwnerId } = await deleteOwnerVaultData(ownerProfile.id);
    setSelectedMemoryId(null);
    await refreshAllState();
    if (!nextActiveOwnerId) {
      setHasEnteredCastle(false);
      setView("castle");
      setOnboardingInitialStep("entrance");
      setStandaloneVoiceSetup(false);
      setShowOnboarding(true);
    }
    setBannerNotice(
      `Deleted local vault and biometric keys for "${deletedName}". Other owner vaults remain untouched.`
    );
  };

  const handleToggleCloudSync = async (enabled: boolean) => {
    if (!account.googleUid) throw new Error("Sign in with Google first.");
    await updateCloudAccountPreferences(account.googleUid, {
      mode: "account",
      cloudSyncEnabled: enabled,
      audioBackupOptIn: account.audioBackupOptIn,
    });
    const next = await saveUserAccountState({
      ...account,
      cloudSyncEnabled: enabled,
    });
    setAccount(next);
    await refreshAllState();
  };

  const handleToggleAudioBackupOptIn = async (enabled: boolean) => {
    if (!account.googleUid) throw new Error("Sign in with Google first.");
    await updateCloudAccountPreferences(account.googleUid, {
      mode: "account",
      cloudSyncEnabled: account.cloudSyncEnabled,
      audioBackupOptIn: enabled,
    });
    const next = await saveUserAccountState({
      ...account,
      audioBackupOptIn: enabled,
    });
    setAccount(next);
    await refreshAllState();
  };

  const handleSyncNow = async () => {
    if (!account.googleUid || !account.cloudSyncEnabled) {
      throw new Error("Enable Cloud Sync while signed in before syncing.");
    }
    const res = await syncSelectedMemoriesToCloud(
      account.googleUid,
      memories,
      relationships
    );
    const next = await saveUserAccountState({
      ...account,
      lastSyncedAt: new Date().toISOString(),
    });
    setAccount(next);
    return res;
  };

  const handlePullCloudMemories = async () => {
    if (!account.googleUid) throw new Error("Sign in with Google first.");
    const cloudMems = await pullCloudMemories(account.googleUid);
    if (cloudMems.length === 0) return 0;
    const saved = await saveMemoriesBatch(cloudMems);
    await refreshAllState();
    return saved.length;
  };

  const handleShareMemory = async (memory: Memory) => {
    if (!account.googleUid) {
      throw new Error("Sign in with Google before sharing a memory.");
    }
    const info = await shareMemoryDeliberately(account.googleUid, memory);
    await saveMemory({ ...memory, shareId: info.id });
    const list = await listMySharedMemories(account.googleUid).catch(() => []);
    setSharedMemories(list);
    await refreshAllState();
  };

  const handleUnshareByMemory = async (memory: Memory) => {
    if (!memory.shareId) return;
    await unshareMemory(memory.shareId);
    await saveMemory({ ...memory, shareId: undefined });
    if (account.googleUid) {
      const list = await listMySharedMemories(account.googleUid).catch(() => []);
      setSharedMemories(list);
    }
    await refreshAllState();
  };

  const handleUnshareById = async (shareId: string) => {
    await unshareMemory(shareId);
    const target = memories.find((m) => m.shareId === shareId);
    if (target) {
      await saveMemory({ ...target, shareId: undefined });
    }
    if (account.googleUid) {
      const list = await listMySharedMemories(account.googleUid).catch(() => []);
      setSharedMemories(list);
    }
    await refreshAllState();
  };

  const handleEnterRoom = (roomId: RoomId) => {
    setHasEnteredCastle(true);
    setActiveRoom(roomId);
    setView("room");
  };

  const handleFocusWingIn3D = (roomId: RoomId) => {
    setHasEnteredCastle(true);
    setView("castle");
    setCastleRenderMode("3d");
    setFocusTarget({
      roomId,
      nonce: Date.now(),
    });
  };

  const handleTakeMeThere = (memory: Memory) => {
    setHasEnteredCastle(true);
    setShowSearchOverlay(false);
    setView("castle");
    setCastleRenderMode("3d");
    setFocusTarget({
      roomId: memory.room,
      memoryId: memory.id,
      nonce: Date.now(),
    });
  };

  const handleStartRecording = async (
    title: string,
    consentContext: string,
    sensitivity: MicSensitivityMode = settings.micSensitivityMode ?? "standard"
  ) => {
    const nextSettings: UserSettings = {
      ...settings,
      micSensitivityMode: sensitivity,
    };
    if (sensitivity !== settings.micSensitivityMode) {
      await saveSettings(nextSettings);
      setSettings(nextSettings);
    }

    if (nativeHost.isNativeAndroidLauncher) {
      const nativeRes = startNativeForegroundRecording(
        title,
        consentContext,
        sensitivity !== "standard"
      );
      if (!nativeRes.ok) {
        if (nativeRes.permissionRequested) {
          setBannerNotice(
            "Allow Microphone in the Android prompt — background capture begins automatically once granted."
          );
          return;
        }
        throw new Error(
          nativeRes.message || "Could not start native Android recording service."
        );
      }
      setIsRecording(true);
      setIsRecordingPaused(false);
      setSupportsPause(true);
      setRecordingElapsedMs(0);
      setRecordingChunks(0);
      return;
    }

    setLiveTranscript("");
    setLiveTranscribeStatus("Listening for speech...");

    const handle = await startConsentedRecordingSession({
      title,
      consentContext,
      settings: nextSettings,
      sensitivityOverride: sensitivity,
      onChunkSaved: (_sess, chunkCount) => {
        setRecordingChunks(chunkCount);
        void refreshAllState();
      },
      liveTranscriber: async (wavBlob) => {
        const onlineNow =
          typeof navigator !== "undefined" ? navigator.onLine : isOnline;
        return transcribeSingleAudioBlob({
          blob: wavBlob,
          mimeType: "audio/wav",
          settings: nextSettings,
          isOnline: onlineNow,
          aiConfigured: aiHealth.configured,
        });
      },
      onLiveTranscript: (update) => {
        setLiveTranscript(update.transcript);
        setLiveTranscribeStatus(update.statusText);
      },
      onAutoStoppedLowStorage: (reason) => {
        recorderRef.current = null;
        setIsRecording(false);
        setIsRecordingPaused(false);
        setLiveTranscript("");
        setLiveTranscribeStatus("");
        setBannerNotice(reason);
        void refreshAllState();
      },
      onInterrupted: (reason) => {
        recorderRef.current = null;
        setIsRecording(false);
        setIsRecordingPaused(false);
        setLiveTranscript("");
        setLiveTranscribeStatus("");
        setBannerNotice(reason);
        void refreshAllState();
      },
    });
    recorderRef.current = handle;
    setIsRecording(true);
    setIsRecordingPaused(false);
    setSupportsPause(handle.supportsPause);
    setRecordingElapsedMs(0);
    setRecordingChunks(0);
    await refreshAllState();
  };

  const handlePauseRecording = () => {
    if (nativeHost.isNativeAndroidLauncher) {
      if (pauseNativeRecording()) setIsRecordingPaused(true);
      return;
    }
    if (recorderRef.current?.pause()) {
      setIsRecordingPaused(true);
    }
  };

  const handleResumeRecording = () => {
    if (nativeHost.isNativeAndroidLauncher) {
      if (resumeNativeRecording()) setIsRecordingPaused(false);
      return;
    }
    if (recorderRef.current?.resume()) {
      setIsRecordingPaused(false);
    }
  };

  const handleStopRecording = async () => {
    if (nativeHost.isNativeAndroidLauncher && !recorderRef.current) {
      const res = stopNativeRecording();
      setIsRecording(false);
      setIsRecordingPaused(false);
      if (res.ok) {
        setBannerNotice(
          "Native Android recording service stopped cleanly and queued chunks locally."
        );
      }
      return;
    }
    const handle = recorderRef.current;
    if (!handle) return;
    recorderRef.current = null;
    setIsRecording(false);
    setIsRecordingPaused(false);
    const finishedSession = await handle.stop();
    const liveState = handle.getLiveTranscriptState();
    setLiveTranscript("");
    setLiveTranscribeStatus("");
    const job = await enqueueSessionJob(finishedSession, liveState);
    await refreshAllState();

    if (finishedSession.status === "failed") {
      setBannerNotice(
        `Audio preserved in Temporary Vault: ${
          job.lastError ||
          finishedSession.validationError ||
          "Captured recording failed local audio validation."
        }`
      );
      return;
    }

    setBannerNotice(
      liveState.transcript
        ? "Finishing final audio tail & saving memories..."
        : "Recording saved locally. Running on-device memory pipeline..."
    );
    const result = await processJob(job.id, {
      settings,
      aiConfigured: aiHealth.configured,
      onProgress: () => void refreshAllState(),
    });
    await refreshAllState();
    if (result.status === "completed") {
      setBannerNotice(
        `Saved ${result.extractedMemoryIds.length} verified memor${
          result.extractedMemoryIds.length === 1 ? "y" : "ies"
        }${result.tempAudioDeleted ? " and safely cleared temporary audio." : "."}`
      );
    } else if (result.lastError) {
      setBannerNotice(
        `Audio preserved in Temporary Vault: ${result.lastError}`
      );
    }
  };

  const handleImportAudio = async (
    file: File,
    title: string,
    consentContext: string
  ) => {
    const session = await importAudioFileSession({
      file,
      title,
      consentContext,
      settings,
    });
    const job = await enqueueSessionJob(session);
    await refreshAllState();

    if (session.status === "failed") {
      setHasEnteredCastle(true);
      setActiveRoom("temporary_storage");
      setView("room");
      setBannerNotice(
        `Audio preserved in Temporary Vault: ${
          job.lastError ||
          session.validationError ||
          "Imported audio failed validation."
        }`
      );
      return;
    }

    const result = await processJob(job.id, {
      settings,
      aiConfigured: aiHealth.configured,
      onProgress: () => void refreshAllState(),
    });
    await refreshAllState();
    if (result.status === "completed") {
      setBannerNotice(
        `Imported audio processed (${result.routedBy?.replace(/_/g, " ") || "local"}): ${result.extractedMemoryIds.length} memories stored.`
      );
    } else if (result.lastError) {
      setHasEnteredCastle(true);
      setActiveRoom("temporary_storage");
      setView("room");
      setBannerNotice(
        `Audio preserved in Temporary Vault: ${result.lastError}`
      );
    }
  };

  const handleSubmitTextOrSample = async (options: {
    title: string;
    text: string;
    sourceType: "text_note" | "demo_sample";
    runDemoFallback: boolean;
  }) => {
    const session = await createTextNoteSession({
      title: options.title,
      text: options.text,
      sourceType: options.sourceType,
    });
    const job = await enqueueSessionJob(session);
    await refreshAllState();

    const result = await processJob(job.id, {
      settings,
      aiConfigured: aiHealth.configured,
      useDemoModeForSample: options.runDemoFallback,
      onProgress: () => void refreshAllState(),
    });
    await refreshAllState();
    if (result.status === "completed") {
      setBannerNotice(
        `${
          result.usedDemoFallback ? "[Demo Preview] " : ""
        }Stored ${result.extractedMemoryIds.length} verified memories (${
          result.pendingCloudEscalation ? "queued cloud refinement" : "local-first"
        }).`
      );
    } else if (result.lastError) {
      setBannerNotice(`Queued in Temporary Vault: ${result.lastError}`);
    }
  };

  const handleRetryJob = async (jobId: string, useDemo = false) => {
    const result = await processJob(jobId, {
      settings,
      aiConfigured: aiHealth.configured,
      forceRetry: true,
      useDemoModeForSample: useDemo,
      onProgress: () => void refreshAllState(),
    });
    await refreshAllState();
    if (result.status === "completed") {
      setBannerNotice(
        `Processed and stored ${result.extractedMemoryIds.length} memories.`
      );
    } else if (result.lastError) {
      setBannerNotice(result.lastError);
    }
  };

  const handleProcessAllPending = async () => {
    const pending = jobs.filter(
      (j) => j.status === "pending" || j.status === "failed"
    );
    for (const j of pending) {
      await processJob(j.id, {
        settings,
        aiConfigured: aiHealth.configured,
        forceRetry: true,
        onProgress: () => void refreshAllState(),
      });
    }
    await refreshAllState();
  };

  const handleResumeEscalations = async () => {
    const upgraded = await resumeQueuedCloudEscalations(
      settings,
      () => void refreshAllState()
    );
    await refreshAllState();
    setBannerNotice(
      upgraded > 0
        ? `Refined ${upgraded} queued session(s) with Gemini fallback.`
        : "No pending cloud refinement tasks could be upgraded right now."
    );
  };

  const handleSaveMemory = async (updated: Memory) => {
    await saveMemory(updated);
    await refreshAllState();
  };

  const handleMoveMemory = useCallback(
    async (options: {
      memoryId: string;
      targetRoomId: PermanentRoomId;
      targetDrawer: DrawerDefinition;
    }) => {
      const areas = ROOM_AREAS[options.targetRoomId] ?? [];
      const area =
        areas.find((a) => a.id === options.targetDrawer.legacyAreaId) ??
        areas[0];
      const shelf =
        area?.shelves.find(
          (s) => s.id === options.targetDrawer.legacyShelfId
        ) ?? area?.shelves[0];

      const moved = await moveMemoryLocation({
        memoryId: options.memoryId,
        targetRoomId: options.targetRoomId,
        areaId: area?.id ?? options.targetDrawer.legacyAreaId,
        areaLabel: area?.label ?? options.targetDrawer.label,
        shelfId: shelf?.id ?? options.targetDrawer.legacyShelfId,
        shelfLabel: shelf?.label ?? options.targetDrawer.subtitle,
        drawerId: options.targetDrawer.id,
        drawerLabel: options.targetDrawer.label,
      });
      await refreshAllState();
      setBannerNotice(
        `Placed "${moved.title}" in ${options.targetDrawer.label}. Original location preserved.`
      );
    },
    [refreshAllState]
  );

  const handleRestoreOriginalLocation = useCallback(
    async (memoryId: string) => {
      const restored = await restoreMemoryOriginalLocation(memoryId);
      await refreshAllState();
      setBannerNotice(
        `Restored "${restored.title}" to its original chamber (${
          restored.location?.drawerLabel || restored.location?.shelfLabel || "default shelf"
        }).`
      );
    },
    [refreshAllState]
  );

  const handleSaveWorldState = useCallback(
    async (next: CastleWorldState) => {
      setWorldState(next);
      await saveCastleWorldState(next);
    },
    []
  );

  const handleApproveMemory = async (memoryId: string) => {
    const target = memories.find((m) => m.id === memoryId);
    if (!target) return;
    await saveMemory({
      ...target,
      confirmationStatus: "approved",
      reviewReason: undefined,
      updatedAt: new Date().toISOString(),
    });
    await refreshAllState();
  };

  const handleDeleteMemory = async (memoryId: string) => {
    await deleteMemory(memoryId);
    setSelectedMemoryId(null);
    await refreshAllState();
  };

  const handleMergeIntoTarget = async (
    duplicateId: string,
    targetId: string
  ) => {
    const dup = memories.find((m) => m.id === duplicateId);
    const target = memories.find((m) => m.id === targetId);
    if (!dup || !target) return;

    const mergedTags = Array.from(new Set([...target.tags, ...dup.tags]));
    await saveMemory({
      ...target,
      content: `${target.content}\n\nMerged note (${dup.captureDate}): ${dup.content}`,
      tags: mergedTags,
      version: target.version + 1,
      updatedAt: new Date().toISOString(),
    });
    await deleteMemory(dup.id);
    setSelectedMemoryId(target.id);
    await refreshAllState();
    setBannerNotice(`Merged "${dup.title}" into "${target.title}".`);
  };

  const handleAcceptRelationship = async (relId: string) => {
    const rel = relationships.find((r) => r.id === relId);
    if (!rel) return;
    await saveRelationship({
      ...rel,
      status: "accepted",
      updatedAt: new Date().toISOString(),
    });
    await refreshAllState();
  };

  const handleRejectRelationship = async (relId: string) => {
    await deleteRelationship(relId);
    await refreshAllState();
  };

  const handleAddRelationship = async (
    sourceId: string,
    targetId: string,
    type: RelationshipType,
    rationale: string
  ) => {
    const rel = createRelationshipRecord(
      sourceId,
      targetId,
      type,
      rationale,
      "accepted"
    );
    await saveRelationship(rel);
    await refreshAllState();
  };

  const handleExportBundle = async () => {
    const bundle = await exportCastleBundle();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `brain-castle-backup-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBundle = async (bundle: CastleExportBundle) => {
    const res = await importCastleBundle(bundle);
    await refreshAllState();
    return res;
  };

  const selectedMemory =
    memories.find((m) => m.id === selectedMemoryId) ?? null;

  const formatDuration = (ms: number) => {
    const sec = Math.floor(ms / 1000);
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const tempSessionCount = sessions.filter(
    (s) => s.status !== "deleted"
  ).length;

  const handleToggleLauncherMode = async () => {
    const next = { ...settings, launcherHomeMode: !settings.launcherHomeMode };
    await saveSettings(next);
    setSettings(next);
  };

  const handleAuthorizeArchiveFolder = async () => {
    const res = await hourlyTranscriptArchiver.authorizeFolder();
    await refreshAllState();
    if (res.granted) {
      setBannerNotice(
        `Authorized "${res.folderName || "Device Folder"}" for hourly transcript archiving.`
      );
    }
    return res;
  };

  const handleRetryTranscriptWrites = async () => {
    const res = await hourlyTranscriptArchiver.flushPendingWrites();
    await refreshAllState();
    return res;
  };

  const handleToggleRetroactiveSpeakerRename = async (allowed: boolean) => {
    const next = {
      ...settings,
      allowRetroactiveSpeakerRenameInSavedTranscripts: allowed,
    };
    await saveSettings(next);
    setSettings(next);
    setNativeAllowRetroactiveTranscriptRename(allowed);

    if (allowed) {
      await hourlyTranscriptArchiver
        .ensureWritePermissionFromUserGesture()
        .catch(() => null);
      const res = await hourlyTranscriptArchiver
        .syncRenamedSpeakersToSavedArchives()
        .catch(() => ({
          updatedSegments: 0,
          queuedHours: 0,
          flushedHours: 0,
          failedHours: 0,
          errors: [],
        }));
      await refreshAllState();
      if (res.flushedHours > 0) {
        setBannerNotice(
          `Updated and verified ${res.flushedHours} saved hourly transcript file(s) with latest speaker names.`
        );
      } else {
        setBannerNotice(
          "Enabled permission to update saved 1-hour transcript files when speaker names change."
        );
      }
    } else {
      await refreshAllState();
      setBannerNotice(
        "Paused retroactive transcript edits: saved 1-hour .txt files will stay unchanged when speakers are renamed."
      );
    }
  };

  const is3DCastleActive =
    !loading && view === "castle" && castleRenderMode === "3d";

  return (
    <div
      className={`min-h-screen bg-[#0B0E18] text-[#EDE8DC] ${
        settings.reducedMotion || settings.lowPerformanceMode
          ? "reduced-motion"
          : ""
      }`}
    >
      {/* Active Recording Safety Bar on Secondary Screens (Castle 3D renders its own clean indicator) */}
      {isRecording && !is3DCastleActive && (
        <div
          role="status"
          aria-live="assertive"
          className="sticky top-0 z-30 border-b border-rose-500/45 bg-[#1B0E14]/95 px-4 py-2 text-rose-50"
        >
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <Mic className="h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
              <span className="font-medium">
                {isRecordingPaused ? "Recording Paused" : "Listening"}
              </span>
              <span className="font-mono tabular-nums text-rose-200">
                {formatDuration(recordingElapsedMs)} ({recordingChunks})
              </span>
            </div>

            <div className="flex items-center gap-2">
              {supportsPause && (
                <button
                  type="button"
                  onClick={
                    isRecordingPaused
                      ? handleResumeRecording
                      : handlePauseRecording
                  }
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-white/20 bg-rose-900/50 px-3 py-1 text-xs font-medium text-white hover:bg-rose-800"
                >
                  {isRecordingPaused ? (
                    <>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>Resume</span>
                    </>
                  ) : (
                    <>
                      <Pause className="h-3 w-3" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={handleStopRecording}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1 text-xs font-semibold text-white hover:bg-rose-500"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>Stop</span>
              </button>
            </div>
          </div>
          {(liveTranscript || liveTranscribeStatus) && (
            <div className="mx-auto mt-1.5 flex max-w-5xl items-baseline gap-2 border-t border-rose-500/20 pt-1.5 text-[11px] text-rose-100/90">
              {liveTranscribeStatus && (
                <span className="shrink-0 font-semibold uppercase tracking-wider text-amber-300">
                  {liveTranscribeStatus}:
                </span>
              )}
              <span className="truncate">
                {liveTranscript || "Listening for speech..."}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Subtle Floating Notice Toast */}
      {bannerNotice && hasEnteredCastle && (
        <div className="pointer-events-none fixed inset-x-0 top-16 z-40 flex justify-center px-4">
          <div className="pointer-events-auto flex max-w-lg items-center justify-between gap-3 rounded-xl border border-[#D4A353]/45 bg-[#121624] px-4 py-2.5 text-xs text-[#EDE8DC] shadow-2xl">
            <span>{bannerNotice}</span>
            <button
              type="button"
              onClick={() => setBannerNotice(null)}
              className="shrink-0 font-medium text-[#D4A353] hover:underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Primary Experience Routing */}
      <main>
        {loading ? (
          <div className="flex h-dvh items-center justify-center bg-[#0B0E18] px-6 text-center font-display text-2xl tracking-wide text-[#CFC8BA]">
            Awakening the Castle...
          </div>
        ) : view === "castle" ? (
          castleRenderMode === "3d" ? (
            <Castle3DView
              hasEnteredCastle={hasEnteredCastle}
              memories={memories}
              relationships={relationships}
              sessions={sessions}
              jobs={jobs}
              conversations={conversations}
              contextEntities={contextEntities}
              speakerProfiles={speakerProfiles}
              worldState={worldState}
              tempSessionCount={tempSessionCount}
              reducedMotion={settings.reducedMotion}
              lowPerformanceMode={settings.lowPerformanceMode}
              launcherMode={Boolean(settings.launcherHomeMode)}
              isNativeAndroidHost={nativeHost.isNativeAndroidLauncher}
              isRecording={isRecording}
              isRecordingPaused={isRecordingPaused}
              supportsPause={supportsPause}
              recordingElapsedText={formatDuration(recordingElapsedMs)}
              recordingChunks={recordingChunks}
              liveTranscript={liveTranscript}
              liveTranscribeStatus={liveTranscribeStatus}
              focusTarget={focusTarget}
              onEnterCastle={handleEnterCastle}
              onEnterRoom={handleEnterRoom}
              onSelectMemory={(m) => setSelectedMemoryId(m.id)}
              onMoveMemory={handleMoveMemory}
              onRestoreOriginalLocation={handleRestoreOriginalLocation}
              onRetryJob={handleRetryJob}
              onDeleteSessionAudio={async (sid) => {
                await deleteAudioDataForSession(sid);
                await refreshAllState();
              }}
              onDeleteSessionAndJob={async (sid, jid) => {
                await deleteSessionAndJob(sid, jid);
                await refreshAllState();
              }}
              onSaveWorldState={handleSaveWorldState}
              onSwitchTo2D={() => setCastleRenderMode("2d")}
              onOpenConstellation={() => setView("constellation")}
              onReclusterMemories={async () => {
                await reclusterAllMemories();
                await refreshAllState();
                setBannerNotice(
                  "Re-clustered castle shelves by subject and project."
                );
              }}
              onOpenCapture={() => setShowCaptureModal(true)}
              onOpenSearch={() => setShowSearchOverlay(true)}
              onOpenSettings={() => setView("settings")}
              onOpenSpeakerManager={(focusSpeakerId) => {
                setFocusedSpeakerId(focusSpeakerId ?? null);
                setShowSpeakerModal(true);
              }}
              onOpenTranscriptArchive={() => setShowTranscriptArchiveModal(true)}
              onToggleLauncherMode={handleToggleLauncherMode}
              onPauseRecording={handlePauseRecording}
              onResumeRecording={handleResumeRecording}
              onStopRecording={handleStopRecording}
            />
          ) : (
            <CastleMapView
              memories={memories}
              jobs={jobs}
              tempSessionCount={tempSessionCount}
              reducedMotion={settings.reducedMotion}
              lowPerformanceMode={settings.lowPerformanceMode}
              onEnterRoom={handleEnterRoom}
              onSwitchTo3D={() => setCastleRenderMode("3d")}
              onOpenCapture={() => setShowCaptureModal(true)}
              onOpenSearch={() => setShowSearchOverlay(true)}
            />
          )
        ) : view === "room" ? (
          <RoomView
            roomId={activeRoom}
            memories={memories}
            relationships={relationships}
            sessions={sessions}
            jobs={jobs}
            storageStatus={storageStatus}
            isOnline={isOnline}
            aiConfigured={aiHealth.configured}
            onBackToCastle={() => setView("castle")}
            onFocusWingIn3D={handleFocusWingIn3D}
            onSelectMemory={(m) => setSelectedMemoryId(m.id)}
            onLocateIn3D={handleTakeMeThere}
            onCreateManualMemory={(r) =>
              setManualCreateRoom(
                r === "temporary_storage" ? "unsorted_hall" : r
              )
            }
            onApproveMemory={handleApproveMemory}
            onRetryJob={handleRetryJob}
            onDeleteSessionAudio={async (sid) => {
              await deleteAudioDataForSession(sid);
              await refreshAllState();
            }}
            onDeleteSessionAndJob={async (sid, jid) => {
              await deleteSessionAndJob(sid, jid);
              await refreshAllState();
            }}
            onProcessAllPending={handleProcessAllPending}
            onResumeEscalations={handleResumeEscalations}
            onOpenCapture={() => setShowCaptureModal(true)}
          />
        ) : view === "constellation" ? (
          <ConstellationView
            memories={memories}
            relationships={relationships}
            contextEntities={contextEntities}
            speakerProfiles={speakerProfiles}
            onBackToCastle={() => setView("castle")}
            onSelectMemory={(m) => setSelectedMemoryId(m.id)}
            onAcceptRelationship={handleAcceptRelationship}
          />
        ) : (
          <SettingsView
            settings={settings}
            account={account}
            ownerProfile={ownerProfile}
            allOwners={allOwners}
            dailyTranscripts={dailyTranscripts}
            speakerProfiles={speakerProfiles}
            archiveStatus={archiveRuntimeStatus}
            firebaseConfigured={firebaseConfigured}
            cloudReachable={cloudReachable}
            sharedMemories={sharedMemories}
            storageStatus={storageStatus}
            aiConfigured={aiHealth.configured}
            nativeHost={nativeHost}
            nativeServiceStatus={nativeServiceStatus}
            onBackToCastle={() => setView("castle")}
            onUpdateSettings={async (next) => {
              await saveSettings(next);
              setSettings(next);
            }}
            onUpdateOwnerName={handleUpdateOwnerDisplayName}
            onSwitchOwner={handleSwitchOwner}
            onCreateSeparateOwner={handleCreateSeparateOwnerVault}
            onDeleteLocalOwnerVault={handleDeleteLocalOwnerVault}
            onSignInGoogle={handleSignInGoogle}
            onSignOutGoogle={handleSignOutGoogle}
            onDeleteAccount={handleDeleteAccount}
            onToggleCloudSync={handleToggleCloudSync}
            onToggleAudioBackupOptIn={handleToggleAudioBackupOptIn}
            onSyncNow={handleSyncNow}
            onPullCloudMemories={handlePullCloudMemories}
            onUnshareMemory={handleUnshareById}
            onReopenOnboarding={() => {
              setOnboardingInitialStep("owner_profile");
              setStandaloneVoiceSetup(false);
              setShowOnboarding(true);
            }}
            onOpenSpeakerManager={() => {
              setFocusedSpeakerId(null);
              setShowSpeakerModal(true);
            }}
            onOpenVoiceEnrollment={() => {
              setOnboardingInitialStep("voice_enrollment");
              setStandaloneVoiceSetup(true);
              setShowOnboarding(true);
            }}
            onOpenTranscriptArchive={() => setShowTranscriptArchiveModal(true)}
            onAuthorizeArchiveFolder={async () => {
              await handleAuthorizeArchiveFolder();
            }}
            onRetryArchiveWrites={async () => {
              await handleRetryTranscriptWrites();
            }}
            onToggleRetroactiveArchiveUpdate={handleToggleRetroactiveSpeakerRename}
            onWipeAllVoiceBiometrics={async () => {
              await wipeAllVoiceBiometrics();
              await refreshAllState();
            }}
            onExportBundle={handleExportBundle}
            onImportBundle={handleImportBundle}
          />
        )}
      </main>

      {/* Experience E: Floating Search Spotlight Overlay (Accessible Anywhere) */}
      {showSearchOverlay && (
        <SearchView
          memories={memories}
          semanticEnabled={settings.semanticSearchEnabled}
          isOnline={isOnline}
          aiConfigured={aiHealth.configured}
          onClose={() => setShowSearchOverlay(false)}
          onSelectMemory={(m) => setSelectedMemoryId(m.id)}
          onTakeMeThere={handleTakeMeThere}
        />
      )}

      {/* First-Launch Owner Setup, Storage Config & Voice Enrollment Gate */}
      {showOnboarding && !loading && (
        <WelcomeOnboardingModal
          firebaseConfigured={firebaseConfigured}
          existingMemoryCount={memories.length}
          existingOwner={ownerProfile}
          initialStep={onboardingInitialStep}
          standaloneVoiceMode={standaloneVoiceSetup}
          isNativeAndroidHost={nativeHost.isNativeAndroidLauncher}
          nativeServiceStatus={nativeServiceStatus}
          onSaveOwnerDraft={handleSaveOwnerDraft}
          onSaveStorageConfig={handleSaveStorageConfig}
          onLinkGoogleAccount={handleLinkGoogleAccount}
          onUnlinkGoogleAccount={handleUnlinkGoogleAccount}
          onCompleteOnboarding={handleCompleteOnboarding}
          onVoiceEnrolled={(name) => {
            setBannerNotice(`Enrolled local voiceprint for "${name}".`);
            void refreshAllState();
          }}
          onCloseDirect={
            standaloneVoiceSetup
              ? () => {
                  setShowOnboarding(false);
                  setStandaloneVoiceSetup(false);
                }
              : undefined
          }
        />
      )}

      {/* Speaker Identity & Voice Vault Manager */}
      {showSpeakerModal && (
        <SpeakerManagementModal
          profiles={speakerProfiles}
          samples={speakerSamples}
          identityEvents={identityEvents}
          memories={memories}
          conversations={conversations}
          initialSelectedSpeakerId={focusedSpeakerId}
          allowRetroactiveArchiveUpdate={
            settings.allowRetroactiveSpeakerRenameInSavedTranscripts !== false
          }
          onToggleRetroactiveArchiveUpdate={handleToggleRetroactiveSpeakerRename}
          archiveStatus={archiveRuntimeStatus}
          onAuthorizeArchiveFolder={handleAuthorizeArchiveFolder}
          onSyncSavedArchiveFiles={async () => {
            await hourlyTranscriptArchiver
              .ensureWritePermissionFromUserGesture()
              .catch(() => null);
            await hourlyTranscriptArchiver
              .syncRenamedSpeakersToSavedArchives()
              .catch(() => null);
            await refreshAllState();
          }}
          onClose={() => {
            setShowSpeakerModal(false);
            setFocusedSpeakerId(null);
          }}
          onOpenVoiceEnrollment={() => {
            setOnboardingInitialStep("voice_enrollment");
            setStandaloneVoiceSetup(true);
            setShowOnboarding(true);
          }}
          onAssignName={async (id, name) => {
            const oldDisplayName =
              speakerProfiles.find((p) => p.id === id)?.displayName || "";
            const allowRetro =
              settings.allowRetroactiveSpeakerRenameInSavedTranscripts !== false;
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .ensureWritePermissionFromUserGesture()
                .catch(() => null);
            }
            await assignSpeakerName(id, name);
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .flushPendingWrites()
                .catch(() => null);
            }
            if (nativeHost.isNativeAndroidLauncher && oldDisplayName) {
              syncSpeakerNameInNativeTranscripts(oldDisplayName, name);
            }
            await refreshAllState();
          }}
          onMergeProfiles={async (sourceId, targetId) => {
            const oldDisplayName =
              speakerProfiles.find((p) => p.id === sourceId)?.displayName || "";
            const targetDisplayName =
              speakerProfiles.find((p) => p.id === targetId)?.displayName || "";
            const allowRetro =
              settings.allowRetroactiveSpeakerRenameInSavedTranscripts !== false;
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .ensureWritePermissionFromUserGesture()
                .catch(() => null);
            }
            await mergeSpeakerProfiles(sourceId, targetId);
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .flushPendingWrites()
                .catch(() => null);
            }
            if (
              nativeHost.isNativeAndroidLauncher &&
              oldDisplayName &&
              targetDisplayName
            ) {
              syncSpeakerNameInNativeTranscripts(
                oldDisplayName,
                targetDisplayName
              );
            }
            await refreshAllState();
          }}
          onMarkDifferentPerson={async (speakerId) => {
            const allowRetro =
              settings.allowRetroactiveSpeakerRenameInSavedTranscripts !== false;
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .ensureWritePermissionFromUserGesture()
                .catch(() => null);
            }
            await markSpeakerProfileAsDistinct(speakerId);
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .flushPendingWrites()
                .catch(() => null);
            }
            await refreshAllState();
          }}
          onUndoEvent={async (eventId) => {
            const allowRetro =
              settings.allowRetroactiveSpeakerRenameInSavedTranscripts !== false;
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .ensureWritePermissionFromUserGesture()
                .catch(() => null);
            }
            await undoIdentityEvent(eventId);
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .flushPendingWrites()
                .catch(() => null);
            }
            await refreshAllState();
          }}
          onDeleteProfile={async (speakerId) => {
            const allowRetro =
              settings.allowRetroactiveSpeakerRenameInSavedTranscripts !== false;
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .ensureWritePermissionFromUserGesture()
                .catch(() => null);
            }
            await deleteSpeakerProfileAndBiometrics(speakerId);
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .flushPendingWrites()
                .catch(() => null);
            }
            await refreshAllState();
          }}
          onSelectMemory={(m) => setSelectedMemoryId(m.id)}
        />
      )}

      {/* Experience D: Side Chronicle Detail Drawer */}
      {selectedMemory && (
        <MemoryDetailModal
          memory={selectedMemory}
          allMemories={memories}
          relationships={relationships}
          conversation={conversations.find(
            (c) => c.id === selectedMemory.conversationId
          )}
          allConversations={conversations}
          contextEntities={contextEntities}
          speakerProfiles={speakerProfiles}
          isSignedIn={account.mode === "account" && Boolean(account.googleUid)}
          onClose={() => setSelectedMemoryId(null)}
          onSave={handleSaveMemory}
          onDelete={handleDeleteMemory}
          onSelectConnectedMemory={(m) => setSelectedMemoryId(m.id)}
          onAcceptRelationship={handleAcceptRelationship}
          onRejectRelationship={handleRejectRelationship}
          onAddRelationship={handleAddRelationship}
          onMergeIntoTarget={handleMergeIntoTarget}
          onTakeMeThere={handleTakeMeThere}
          onRestoreOriginalLocation={handleRestoreOriginalLocation}
          onShareMemory={handleShareMemory}
          onUnshareMemory={handleUnshareByMemory}
          onOpenSpeakerManager={(spId) => {
            setSelectedMemoryId(null);
            setFocusedSpeakerId(spId ?? null);
            setShowSpeakerModal(true);
          }}
          onConfirmSegmentMatch={async (convId, segId) => {
            const allowRetro =
              settings.allowRetroactiveSpeakerRenameInSavedTranscripts !== false;
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .ensureWritePermissionFromUserGesture()
                .catch(() => null);
            }
            await confirmSpeakerSegmentMatch({
              conversationId: convId,
              segmentId: segId,
            });
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .flushPendingWrites()
                .catch(() => null);
            }
            await refreshAllState();
            setBannerNotice("Confirmed speaker attribution for conversation turn.");
          }}
          onMarkSegmentDifferentPerson={async (convId, segId) => {
            const allowRetro =
              settings.allowRetroactiveSpeakerRenameInSavedTranscripts !== false;
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .ensureWritePermissionFromUserGesture()
                .catch(() => null);
            }
            await markSpeakerSegmentDifferentPerson({
              conversationId: convId,
              segmentId: segId,
            });
            if (allowRetro) {
              await hourlyTranscriptArchiver
                .flushPendingWrites()
                .catch(() => null);
            }
            await refreshAllState();
            setBannerNotice("Split turn into a separate unidentified speaker profile.");
          }}
        />
      )}

      {/* Voice / Audio Capture Modal */}
      {showCaptureModal && (
        <CaptureModal
          isRecording={isRecording}
          isRecordingPaused={isRecordingPaused}
          supportsPause={supportsPause}
          micExplainedCompleted={account.micExplainedCompleted}
          aiConfigured={aiHealth.configured}
          isOnline={isOnline}
          settings={settings}
          isNativeAndroidHost={nativeHost.isNativeAndroidLauncher}
          nativeServiceStatus={nativeServiceStatus}
          liveTranscript={liveTranscript}
          liveTranscribeStatus={liveTranscribeStatus}
          archiveStatus={archiveRuntimeStatus}
          onOpenTranscriptArchive={() => setShowTranscriptArchiveModal(true)}
          onAcknowledgeMicExplanation={async () => {
            const next = await saveUserAccountState({
              ...account,
              micExplainedCompleted: true,
            });
            setAccount(next);
          }}
          onClose={() => setShowCaptureModal(false)}
          onStartRecording={handleStartRecording}
          onPauseRecording={handlePauseRecording}
          onResumeRecording={handleResumeRecording}
          onStopRecording={handleStopRecording}
          onImportAudioFile={handleImportAudio}
          onSubmitTextOrSample={handleSubmitTextOrSample}
        />
      )}

      {/* Daily Transcript Archive & Hourly Rollover Browser */}
      {showTranscriptArchiveModal && (
        <DailyTranscriptArchiveModal
          dailyTranscripts={dailyTranscripts}
          ownerProfile={ownerProfile}
          archiveStatus={archiveRuntimeStatus}
          onAuthorizeFolder={handleAuthorizeArchiveFolder}
          onRetryPendingWrites={handleRetryTranscriptWrites}
          onRevokeFolder={async () => {
            await hourlyTranscriptArchiver.revokeFolder();
          }}
          allowRetroactiveArchiveUpdate={
            settings.allowRetroactiveSpeakerRenameInSavedTranscripts !== false
          }
          onToggleRetroactiveArchiveUpdate={handleToggleRetroactiveSpeakerRename}
          onClose={() => setShowTranscriptArchiveModal(false)}
        />
      )}

      {/* Manual Memory Creation Modal */}
      {manualCreateRoom && (
        <ManualMemoryModal
          initialRoom={manualCreateRoom}
          onClose={() => setManualCreateRoom(null)}
          onCreate={async (mem) => {
            await saveMemory(mem);
            await refreshAllState();
            setBannerNotice(`Saved "${mem.title}" to your local castle.`);
          }}
        />
      )}
    </div>
  );
}
