import { FirebaseApp, getApps, initializeApp } from "firebase/app";
import {
  Auth,
  GoogleAuthProvider,
  User,
  deleteUser,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import {
  Firestore,
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import firebaseConfigJson from "../../firebase-applet-config.json";
import {
  Memory,
  MemoryRelationship,
  PermanentRoomId,
  SharedMemoryInfo,
} from "../types/brainCastle";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

interface FirebaseAppletConfig {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

const config = firebaseConfigJson as FirebaseAppletConfig;

export function isFirebaseConfigured(): boolean {
  return Boolean(
    config &&
      config.apiKey &&
      config.projectId &&
      config.authDomain &&
      config.appId
  );
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

function ensureFirebase(): { app: FirebaseApp; auth: Auth; db: Firestore } {
  if (!isFirebaseConfigured()) {
    throw new Error(
      "Google Authentication is not configured in this environment (missing Firebase project configuration)."
    );
  }
  if (!cachedApp) {
    cachedApp =
      getApps().length > 0
        ? getApps()[0]
        : initializeApp({
            apiKey: config.apiKey,
            authDomain: config.authDomain,
            projectId: config.projectId,
            appId: config.appId,
            storageBucket: config.storageBucket,
            messagingSenderId: config.messagingSenderId,
          });
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }
  if (!cachedDb) {
    cachedDb = config.firestoreDatabaseId
      ? getFirestore(cachedApp, config.firestoreDatabaseId)
      : getFirestore(cachedApp);
  }
  return { app: cachedApp, auth: cachedAuth, db: cachedDb };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const auth = cachedAuth;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error:", JSON.stringify(errInfo));
  throw new Error(errInfo.error || "Cloud sync database operation failed.");
}

export async function testFirestoreConnection(): Promise<{
  ok: boolean;
  message?: string;
}> {
  if (!isFirebaseConfigured()) {
    return {
      ok: false,
      message: "Firebase configuration missing.",
    };
  }
  try {
    const { db } = ensureFirebase();
    await getDocFromServer(doc(db, "test", "connection"));
    return { ok: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("the client is offline")) {
      return {
        ok: false,
        message:
          "Cloud database unreachable or misconfigured (client reported offline).",
      };
    }
    // Permission denied on nonexistent test/connection doc means server responded cleanly
    return { ok: true };
  }
}

export function subscribeToAuthState(
  callback: (user: User | null) => void
): () => void {
  if (!isFirebaseConfigured()) {
    callback(null);
    return () => {};
  }
  const { auth } = ensureFirebase();
  return onAuthStateChanged(auth, callback);
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

function sanitizeTags(tags: string[]): string[] {
  return tags
    .slice(0, 20)
    .map((t) => t.trim().toLowerCase().slice(0, 48))
    .filter(Boolean);
}

export interface SignedInAccountResult {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  cloudSyncEnabled: boolean;
  audioBackupOptIn: boolean;
}

export function isStandaloneAndroidAppOrigin(): boolean {
  if (typeof window === "undefined") return false;
  const win = window as unknown as { BrainCastleNative?: unknown };
  const host = window.location?.hostname || "";
  return Boolean(win.BrainCastleNative) || host === "appassets.androidplatform.net";
}

export async function signInWithGooglePopup(): Promise<SignedInAccountResult> {
  if (isStandaloneAndroidAppOrigin()) {
    throw new Error(
      "Google Sign-In cannot open inside the standalone Android APK because Google OAuth blocks embedded WebViews unless configured via Credential Manager + release SHA-1. Switch to Local-Only Mode — every Brain Castle feature works 100% offline."
    );
  }
  const { auth, db } = ensureFirebase();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  let cred;
  try {
    cred = await signInWithPopup(auth, provider);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || "";
    if (
      code === "auth/unauthorized-domain" ||
      code === "auth/operation-not-supported-in-this-environment"
    ) {
      throw new Error(
        "Google Sign-In is disabled on standalone/offline APK domains unless authorized in Firebase Console. Switch to Local-Only Mode to use all MNEMOSYNE features offline without an account."
      );
    }
    throw err;
  }
  const user = cred.user;
  if (!user.emailVerified) {
    await signOut(auth);
    throw new Error(
      "Google account email must be verified before enabling Brain Castle identity."
    );
  }

  const uid = sanitizeId(user.uid);
  const accountRef = doc(db, "users", uid);
  const privateRef = doc(db, "users", uid, "private", "profile");

  let cloudSyncEnabled = false;
  let audioBackupOptIn = false;

  // Ensure /users/{uid} exists with strict opt-in defaults (NEVER auto-sync memories on sign-in)
  try {
    const existingSnap = await getDoc(accountRef);
    if (existingSnap.exists()) {
      const data = existingSnap.data();
      cloudSyncEnabled = Boolean(data.cloudSyncEnabled);
      audioBackupOptIn = Boolean(data.audioBackupOptIn);
      await updateDoc(accountRef, {
        mode: "account",
        cloudSyncEnabled,
        audioBackupOptIn,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(accountRef, {
        uid,
        mode: "account",
        cloudSyncEnabled: false,
        audioBackupOptIn: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  // Isolate PII in /users/{uid}/private/profile
  try {
    const privSnap = await getDoc(privateRef);
    const payload = {
      uid,
      email: (user.email || "").slice(0, 254),
      displayName: (user.displayName || "Castle Keeper").slice(0, 120),
      updatedAt: serverTimestamp(),
    };
    if (privSnap.exists()) {
      await updateDoc(privateRef, {
        email: payload.email,
        displayName: payload.displayName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(privateRef, payload);
    }
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `users/${uid}/private/profile`
    );
  }

  return {
    uid,
    email: user.email || "",
    displayName: user.displayName || user.email || "Google Account",
    photoURL: user.photoURL || undefined,
    cloudSyncEnabled,
    audioBackupOptIn,
  };
}

export async function signOutGoogleAccount(): Promise<void> {
  if (!isFirebaseConfigured()) return;
  const { auth } = ensureFirebase();
  await signOut(auth);
}

export async function updateCloudAccountPreferences(
  uid: string,
  prefs: {
    mode: "local" | "account";
    cloudSyncEnabled: boolean;
    audioBackupOptIn: boolean;
  }
): Promise<void> {
  const { auth, db } = ensureFirebase();
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error("Sign in with Google before updating cloud account preferences.");
  }
  const ref = doc(db, "users", sanitizeId(uid));
  try {
    await updateDoc(ref, {
      mode: prefs.mode,
      cloudSyncEnabled: prefs.cloudSyncEnabled,
      audioBackupOptIn: prefs.audioBackupOptIn,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function syncSelectedMemoriesToCloud(
  uid: string,
  memories: Memory[],
  relationships: MemoryRelationship[]
): Promise<{ syncedMemories: number; syncedRelationships: number }> {
  const { auth, db } = ensureFirebase();
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error("Google sign-in required before cloud synchronization.");
  }

  const safeUid = sanitizeId(uid);
  const eligibleMemories = memories.filter(
    (m) => !m.isArchived && m.confirmationStatus !== "rejected"
  );
  const syncedIdSet = new Set<string>();
  let syncedMemories = 0;

  for (const mem of eligibleMemories) {
    const safeId = sanitizeId(mem.id);
    const ref = doc(db, "users", safeUid, "memories", safeId);
    try {
      const snap = await getDoc(ref);
      const baseFields = {
        title: mem.title.slice(0, 200),
        content: mem.content.slice(0, 20000),
        room: mem.room,
        category: (mem.category || "note").slice(0, 64),
        tags: sanitizeTags(mem.tags),
        areaId: (mem.location?.areaId || "general").slice(0, 64),
        shelfId: (mem.location?.shelfId || "shelf_0").slice(0, 64),
        objectType: (mem.location?.objectType || "book").slice(0, 48),
        placementIndex: Math.min(10000, Math.max(0, mem.location?.placementIndex ?? 0)),
        confidence: Math.min(1, Math.max(0, mem.confidence)),
        confirmationStatus: mem.confirmationStatus,
        isFavorite: Boolean(mem.isFavorite),
        isArchived: Boolean(mem.isArchived),
        updatedAt: serverTimestamp(),
      };

      if (snap.exists()) {
        await updateDoc(ref, baseFields);
      } else {
        await setDoc(ref, {
          id: safeId,
          ownerId: safeUid,
          ...baseFields,
          createdAt: serverTimestamp(),
        });
      }
      syncedIdSet.add(safeId);
      syncedMemories += 1;
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `users/${safeUid}/memories/${safeId}`
      );
    }
  }

  let syncedRelationships = 0;
  for (const rel of relationships) {
    if (rel.status === "rejected") continue;
    const src = sanitizeId(rel.sourceMemoryId);
    const tgt = sanitizeId(rel.targetMemoryId);
    if (!syncedIdSet.has(src) || !syncedIdSet.has(tgt)) continue;

    const safeRelId = sanitizeId(rel.id);
    const ref = doc(db, "users", safeUid, "relationships", safeRelId);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          type: rel.type,
          status: rel.status,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          id: safeRelId,
          ownerId: safeUid,
          sourceMemoryId: src,
          targetMemoryId: tgt,
          type: rel.type,
          status: rel.status,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      syncedRelationships += 1;
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `users/${safeUid}/relationships/${safeRelId}`
      );
    }
  }

  return { syncedMemories, syncedRelationships };
}

export async function pullCloudMemories(uid: string): Promise<Memory[]> {
  const { auth, db } = ensureFirebase();
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error("Sign in with Google to restore synced cloud memories.");
  }
  const safeUid = sanitizeId(uid);
  const path = `users/${safeUid}/memories`;
  try {
    const q = query(
      collection(db, "users", safeUid, "memories"),
      where("ownerId", "==", safeUid)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const createdAt =
        data.createdAt instanceof Timestamp
          ? data.createdAt.toDate().toISOString()
          : new Date().toISOString();
      const updatedAt =
        data.updatedAt instanceof Timestamp
          ? data.updatedAt.toDate().toISOString()
          : new Date().toISOString();
      const room = data.room as PermanentRoomId;
      return {
        id: String(data.id),
        title: String(data.title),
        content: String(data.content),
        room,
        category: String(data.category || "note"),
        tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
        captureDate: createdAt.slice(0, 10),
        confidence: typeof data.confidence === "number" ? data.confidence : 0.85,
        evidence: "Synced from Brain Castle Cloud Vault",
        epistemicStatus: "directly_stated",
        confirmationStatus: data.confirmationStatus ?? "approved",
        relatedMemoryIds: [],
        fingerprint: `${room}:${String(data.title).toLowerCase()}`,
        isFavorite: Boolean(data.isFavorite),
        isArchived: Boolean(data.isArchived),
        cloudSyncedAt: updatedAt,
        version: 1,
        createdAt,
        updatedAt,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function shareMemoryDeliberately(
  uid: string,
  memory: Memory
): Promise<SharedMemoryInfo> {
  const { auth, db } = ensureFirebase();
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error("Sign in with Google before deliberately sharing a memory.");
  }
  const safeUid = sanitizeId(uid);
  const shareId = sanitizeId(memory.shareId || `share_${memory.id}`);
  const ref = doc(db, "sharedMemories", shareId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        title: memory.title.slice(0, 200),
        content: memory.content.slice(0, 20000),
        room: memory.room,
        category: (memory.category || "note").slice(0, 64),
        tags: sanitizeTags(memory.tags),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: shareId,
        ownerId: safeUid,
        title: memory.title.slice(0, 200),
        content: memory.content.slice(0, 20000),
        room: memory.room,
        category: (memory.category || "note").slice(0, 64),
        tags: sanitizeTags(memory.tags),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id: shareId,
      title: memory.title,
      room: memory.room,
      category: memory.category,
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `sharedMemories/${shareId}`);
  }
}

export async function listMySharedMemories(
  uid: string
): Promise<SharedMemoryInfo[]> {
  const { auth, db } = ensureFirebase();
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return [];
  }
  const safeUid = sanitizeId(uid);
  try {
    const q = query(
      collection(db, "sharedMemories"),
      where("ownerId", "==", safeUid)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const updatedAt =
        data.updatedAt instanceof Timestamp
          ? data.updatedAt.toDate().toISOString()
          : new Date().toISOString();
      return {
        id: String(data.id),
        title: String(data.title),
        room: data.room as PermanentRoomId,
        category: String(data.category || "note"),
        updatedAt,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "sharedMemories");
  }
}

export async function unshareMemory(shareId: string): Promise<void> {
  const { auth, db } = ensureFirebase();
  if (!auth.currentUser) {
    throw new Error("Sign in required to revoke shared memory.");
  }
  const safeShareId = sanitizeId(shareId);
  try {
    await deleteDoc(doc(db, "sharedMemories", safeShareId));
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `sharedMemories/${safeShareId}`
    );
  }
}

export async function deleteGoogleAccountAndCloudData(): Promise<void> {
  const { auth, db } = ensureFirebase();
  const user = auth.currentUser;
  if (!user) {
    throw new Error("No Google account is currently signed in.");
  }
  const safeUid = sanitizeId(user.uid);

  // Delete cloud memories, relationships, shared items, private profile, and root user doc
  try {
    const memSnap = await getDocs(
      query(
        collection(db, "users", safeUid, "memories"),
        where("ownerId", "==", safeUid)
      )
    );
    for (const d of memSnap.docs) {
      await deleteDoc(d.ref);
    }

    const relSnap = await getDocs(
      query(
        collection(db, "users", safeUid, "relationships"),
        where("ownerId", "==", safeUid)
      )
    );
    for (const d of relSnap.docs) {
      await deleteDoc(d.ref);
    }

    const sharedSnap = await getDocs(
      query(
        collection(db, "sharedMemories"),
        where("ownerId", "==", safeUid)
      )
    );
    for (const d of sharedSnap.docs) {
      await deleteDoc(d.ref);
    }

    await deleteDoc(doc(db, "users", safeUid, "private", "profile"));
    await deleteDoc(doc(db, "users", safeUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${safeUid}`);
  }

  // Delete Firebase Auth user (re-authenticating if recent login is required)
  try {
    await deleteUser(user);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === "auth/requires-recent-login") {
      const provider = new GoogleAuthProvider();
      await reauthenticateWithPopup(user, provider);
      await deleteUser(user);
    } else {
      throw err;
    }
  }
}
