import { auth, db } from './firebase';
import {
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  collection,
  CollectionReference,
  DocumentReference,
  DocumentData,
  Firestore
} from 'firebase/firestore';

const OFFLINE_QUEUE_KEY = 'app_offline_writes_queue';

export function isQuotaExceeded(): boolean {
  try {
    const todayStr = new Date().toDateString();
    const quotaDate = localStorage.getItem('firestore_quota_date');
    if (quotaDate && quotaDate !== todayStr) {
      localStorage.removeItem('firestore_quota_exceeded');
      localStorage.removeItem('firestore_quota_date');
      return false;
    }
    return localStorage.getItem('firestore_quota_exceeded') === 'true';
  } catch {
    return false;
  }
}

export function markQuotaExceeded(): void {
  try {
    localStorage.setItem('firestore_quota_exceeded', 'true');
    localStorage.setItem('firestore_quota_date', new Date().toDateString());
  } catch {}
}

export function isQuotaError(err: any): boolean {
  const errStr = err?.message || String(err || '');
  return errStr.includes('Quota limit exceeded') || errStr.includes('resource-exhausted');
}

function isQuotaOrNetworkError(err: any): boolean {
  const errStr = (err?.message || String(err || '')).toLowerCase();
  return (
    errStr.includes('quota limit exceeded') ||
    errStr.includes('resource-exhausted') ||
    errStr.includes('offline') ||
    errStr.includes('network') ||
    errStr.includes('timeout') ||
    errStr.includes('unavailable')
  );
}

export function sanitizeFirestorePayload<T>(obj: T): T {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== 'object') return obj;

  // Keep Firestore Sentinel objects (like serverTimestamp(), deleteField()) and Date objects intact
  if (obj instanceof Date || ('_methodName' in (obj as any)) || ('seconds' in (obj as any))) {
    return obj;
  }

  if (Array.isArray(obj)) {
    return (obj as any[])
      .filter(item => item !== undefined)
      .map(item => sanitizeFirestorePayload(item)) as unknown as T;
  }

  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = sanitizeFirestorePayload(value);
    }
  }
  return cleaned as T;
}

// Strip Firestore FieldValue sentinels for safe JSON serialization in localStorage outbox
function serializeForOutbox(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== 'object') return obj;
  if (obj instanceof Date) return obj.toISOString();
  if ('_methodName' in obj) return new Date().toISOString();
  if (Array.isArray(obj)) return obj.filter(i => i !== undefined).map(serializeForOutbox);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = serializeForOutbox(v);
    }
  }
  return out;
}

interface OfflineQueueOp {
  opId: string;
  type: 'add' | 'set' | 'update' | 'delete';
  path: string;
  data?: any;
  options?: any;
  timestamp: number;
}

function readOutbox(): OfflineQueueOp[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOutbox(ops: OfflineQueueOp[]): void {
  try {
    // Cap queue size defensively so localStorage never overflows
    const capped = ops.length > 500 ? ops.slice(ops.length - 500) : ops;
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(capped));
  } catch {}
}

function enqueueOutboxOp(op: Omit<OfflineQueueOp, 'opId' | 'timestamp'>): string {
  const opId = `op_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ops = readOutbox();
  ops.push({
    ...op,
    opId,
    data: op.data !== undefined ? serializeForOutbox(op.data) : undefined,
    timestamp: Date.now()
  });
  writeOutbox(ops);
  return opId;
}

function removeOutboxOp(opId: string): void {
  const ops = readOutbox();
  const next = ops.filter(o => o.opId !== opId);
  if (next.length !== ops.length) {
    writeOutbox(next);
  }
}

function withSoftTimeout<T>(promise: Promise<T>, ms: number = 6000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      val => {
        clearTimeout(timer);
        resolve(val);
      },
      err => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Instant-return document creation for attendant actions.
 * Generates the real Firestore document ID synchronously, persists to local outbox,
 * fires the cloud write immediately in the background, and NEVER blocks the UI.
 */
export function fastAddDoc(colRef: CollectionReference<DocumentData>, data: any): DocumentReference<DocumentData> {
  const newRef = doc(colRef);
  const cleanData = sanitizeFirestorePayload(data);
  const opId = enqueueOutboxOp({ type: 'set', path: newRef.path, data: cleanData });

  if (!isQuotaExceeded()) {
    void setDoc(newRef, cleanData)
      .then(() => {
        removeOutboxOp(opId);
      })
      .catch((err: any) => {
        if (isQuotaError(err)) {
          markQuotaExceeded();
        } else {
          console.warn('[fastAddDoc] Background write queued for retry:', err?.message || err);
        }
      });
  }

  return newRef;
}

/**
 * Instant-return setDoc for attendant actions.
 */
export function fastSetDoc(docRef: DocumentReference<DocumentData>, data: any, options?: any): void {
  const cleanData = sanitizeFirestorePayload(data);
  const opId = enqueueOutboxOp({ type: 'set', path: docRef.path, data: cleanData, options });

  if (!isQuotaExceeded()) {
    const p = options !== undefined ? setDoc(docRef, cleanData, options) : setDoc(docRef, cleanData);
    void p
      .then(() => {
        removeOutboxOp(opId);
      })
      .catch((err: any) => {
        if (isQuotaError(err)) {
          markQuotaExceeded();
        } else {
          console.warn('[fastSetDoc] Background write queued for retry:', err?.message || err);
        }
      });
  }
}

/**
 * Instant-return updateDoc for attendant actions.
 * Uses merge setDoc under the hood so updates on freshly created docs always succeed cleanly.
 */
export function fastUpdateDoc(docRef: DocumentReference<DocumentData>, data: any): void {
  const cleanData = sanitizeFirestorePayload(data);
  const opId = enqueueOutboxOp({ type: 'set', path: docRef.path, data: cleanData, options: { merge: true } });

  if (!isQuotaExceeded()) {
    void setDoc(docRef, cleanData, { merge: true })
      .then(() => {
        removeOutboxOp(opId);
      })
      .catch((err: any) => {
        if (isQuotaError(err)) {
          markQuotaExceeded();
        } else {
          console.warn('[fastUpdateDoc] Background update queued for retry:', err?.message || err);
        }
      });
  }
}

/**
 * Instant-return deleteDoc for attendant actions.
 */
export function fastDeleteDoc(docRef: DocumentReference<DocumentData>): void {
  const opId = enqueueOutboxOp({ type: 'delete', path: docRef.path });

  if (!isQuotaExceeded()) {
    void deleteDoc(docRef)
      .then(() => {
        removeOutboxOp(opId);
      })
      .catch((err: any) => {
        if (isQuotaError(err)) {
          markQuotaExceeded();
        } else {
          console.warn('[fastDeleteDoc] Background delete queued for retry:', err?.message || err);
        }
      });
  }
}

let isFlushingOfflineQueue = false;

/**
 * Flushes any pending writes stored in app_offline_writes_queue back to Firestore in background.
 */
export async function flushOfflineWritesQueue(firestoreDb: Firestore = db): Promise<void> {
  if (isFlushingOfflineQueue || isQuotaExceeded()) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const ops = readOutbox();
  if (ops.length === 0) return;

  isFlushingOfflineQueue = true;
  try {
    for (const op of ops) {
      if (isQuotaExceeded()) break;
      try {
        if (!op.path) {
          removeOutboxOp(op.opId);
          continue;
        }
        const segments = op.path.split('/').filter(Boolean);
        if (op.type === 'add') {
          if (segments.length % 2 === 1) {
            await withSoftTimeout(addDoc(collection(firestoreDb, op.path), sanitizeFirestorePayload(op.data || {})), 8000);
          }
        } else if (op.type === 'set') {
          if (segments.length % 2 === 0) {
            const ref = doc(firestoreDb, op.path);
            const payload = sanitizeFirestorePayload(op.data || {});
            await withSoftTimeout(
              op.options ? setDoc(ref, payload, op.options) : setDoc(ref, payload, { merge: true }),
              8000
            );
          }
        } else if (op.type === 'update') {
          if (segments.length % 2 === 0) {
            const ref = doc(firestoreDb, op.path);
            await withSoftTimeout(setDoc(ref, sanitizeFirestorePayload(op.data || {}), { merge: true }), 8000);
          }
        } else if (op.type === 'delete') {
          if (segments.length % 2 === 0) {
            await withSoftTimeout(deleteDoc(doc(firestoreDb, op.path)), 8000);
          }
        }
        removeOutboxOp(op.opId);
      } catch (err: any) {
        if (isQuotaError(err)) {
          markQuotaExceeded();
          break;
        }
        // Stop on network/timeout so we retry in order later
        break;
      }
    }
  } finally {
    isFlushingOfflineQueue = false;
  }
}

export async function safeAddDoc(colRef: CollectionReference<DocumentData>, data: any) {
  const cleanData = sanitizeFirestorePayload(data);
  if (isQuotaExceeded()) {
    const newRef = doc(colRef);
    enqueueOutboxOp({ type: 'set', path: newRef.path, data: cleanData });
    return newRef;
  }
  const newRef = doc(colRef);
  try {
    await withSoftTimeout(setDoc(newRef, cleanData), 6000);
    return newRef;
  } catch (err: any) {
    if (isQuotaError(err)) {
      markQuotaExceeded();
    }
    if (isQuotaOrNetworkError(err)) {
      enqueueOutboxOp({ type: 'set', path: newRef.path, data: cleanData });
      console.warn('Firestore write queued offline due to quota/network/timeout');
      return newRef;
    }
    throw err;
  }
}

export async function safeSetDoc(docRef: DocumentReference<DocumentData>, data: any, options?: any) {
  const cleanData = sanitizeFirestorePayload(data);
  if (isQuotaExceeded()) {
    enqueueOutboxOp({ type: 'set', path: docRef.path, data: cleanData, options });
    return;
  }
  try {
    return await withSoftTimeout(
      options !== undefined ? setDoc(docRef, cleanData, options) : setDoc(docRef, cleanData),
      6000
    );
  } catch (err: any) {
    if (isQuotaError(err)) {
      markQuotaExceeded();
    }
    if (isQuotaOrNetworkError(err)) {
      enqueueOutboxOp({ type: 'set', path: docRef.path, data: cleanData, options });
      console.warn('Firestore setDoc queued offline due to quota/network/timeout');
      return;
    }
    throw err;
  }
}

export async function safeUpdateDoc(docRef: DocumentReference<DocumentData>, data: any) {
  const cleanData = sanitizeFirestorePayload(data);
  if (isQuotaExceeded()) {
    enqueueOutboxOp({ type: 'set', path: docRef.path, data: cleanData, options: { merge: true } });
    return;
  }
  try {
    return await withSoftTimeout(updateDoc(docRef, cleanData), 6000);
  } catch (err: any) {
    if (isQuotaError(err)) {
      markQuotaExceeded();
    }
    if (isQuotaOrNetworkError(err)) {
      enqueueOutboxOp({ type: 'set', path: docRef.path, data: cleanData, options: { merge: true } });
      console.warn('Firestore updateDoc queued offline due to quota/network/timeout');
      return;
    }
    throw err;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  if (isQuotaError(error)) {
    markQuotaExceeded();
    return;
  }
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
}
