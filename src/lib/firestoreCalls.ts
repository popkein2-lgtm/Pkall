import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import type { CallKind, CallSignalPayload } from '../types/pkall.ts';
import { auth, db } from './firebase.ts';

export interface FirestoreCallSignal extends CallSignalPayload {
  fromCallUid: string;
  toCallUid: string;
  fromAppId?: string;
}

const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 128);
  return VALID_ID_RE.test(cleaned) ? cleaned : `sig-${Date.now()}`;
}

export function getMyFirebaseCallUid(): string | null {
  const uid = auth.currentUser?.uid;
  return uid && VALID_ID_RE.test(uid) ? uid : null;
}

export async function sendFirestoreCallSignal(params: {
  callId: string;
  callKind: CallKind;
  type: CallSignalPayload['type'];
  toCallUid: string;
  fromName: string;
  fromAvatar?: string;
  fromAppId?: string;
  groupId?: string;
  groupName?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}): Promise<boolean> {
  const myUid = getMyFirebaseCallUid();
  const targetUid = params.toCallUid?.trim();
  if (!myUid || !targetUid || targetUid === myUid || !VALID_ID_RE.test(targetUid)) {
    return false;
  }
  const signalId = sanitizeId(`csig-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  const cleanCallId = sanitizeId(params.callId);

  const payload: Record<string, unknown> = {
    id: signalId,
    callId: cleanCallId,
    callKind: params.callKind === 'video' ? 'video' : 'audio',
    type: params.type,
    fromUserId: myUid,
    toUserId: targetUid,
    fromName: (params.fromName || 'PK Member').trim().slice(0, 64),
    createdAt: serverTimestamp(),
  };

  if (params.fromAvatar && /^https?:\/\//i.test(params.fromAvatar)) {
    payload.fromAvatar = params.fromAvatar.slice(0, 2000);
  }
  if (params.fromAppId) {
    payload.fromAppId = params.fromAppId.slice(0, 128);
  }
  if (params.groupId) {
    payload.groupId = params.groupId.slice(0, 128);
  }
  if (params.groupName) {
    payload.groupName = params.groupName.slice(0, 100);
  }
  if (params.sdp?.type && ['offer', 'answer', 'pranswer', 'rollback'].includes(params.sdp.type)) {
    payload.sdpType = params.sdp.type;
    if (typeof params.sdp.sdp === 'string' && params.sdp.sdp.length <= 65_000) {
      payload.sdp = params.sdp.sdp;
    }
  }
  if (params.candidate?.candidate && params.candidate.candidate.length <= 2048) {
    payload.candidate = params.candidate.candidate;
    if (typeof params.candidate.sdpMid === 'string' && params.candidate.sdpMid.length <= 64) {
      payload.sdpMid = params.candidate.sdpMid;
    }
    if (
      typeof params.candidate.sdpMLineIndex === 'number' &&
      Number.isInteger(params.candidate.sdpMLineIndex) &&
      params.candidate.sdpMLineIndex >= 0 &&
      params.candidate.sdpMLineIndex <= 32
    ) {
      payload.sdpMLineIndex = params.candidate.sdpMLineIndex;
    }
  }

  try {
    await setDoc(doc(db, 'callSignals', signalId), payload);
    return true;
  } catch {
    return false;
  }
}

export async function deleteFirestoreCallSignal(signalId: string): Promise<void> {
  if (!signalId || !VALID_ID_RE.test(signalId)) return;
  try {
    await deleteDoc(doc(db, 'callSignals', signalId));
  } catch {
    // Non-blocking cleanup
  }
}

function mapDocToCallSignal(raw: Record<string, unknown>): FirestoreCallSignal | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  const callId = typeof raw.callId === 'string' ? raw.callId : '';
  const callKind = raw.callKind === 'video' ? 'video' : 'audio';
  const type = typeof raw.type === 'string' ? raw.type : '';
  const fromUserId = typeof raw.fromUserId === 'string' ? raw.fromUserId : '';
  const toUserId = typeof raw.toUserId === 'string' ? raw.toUserId : '';
  if (!id || !callId || !fromUserId || !toUserId) return null;
  if (!['offer', 'answer', 'ice', 'ringing', 'decline', 'hangup'].includes(type)) return null;

  const created = raw.createdAt as Timestamp | null | undefined;
  const createdAt =
    created && typeof created.toMillis === 'function' ? created.toMillis() : Date.now();

  const sig: FirestoreCallSignal = {
    id,
    callId,
    callKind,
    type: type as CallSignalPayload['type'],
    fromUserId: typeof raw.fromAppId === 'string' && raw.fromAppId ? raw.fromAppId : fromUserId,
    fromName: typeof raw.fromName === 'string' ? raw.fromName : 'PK Member',
    fromAvatar: typeof raw.fromAvatar === 'string' ? raw.fromAvatar : '',
    toUserId,
    fromCallUid: fromUserId,
    toCallUid: toUserId,
    fromAppId: typeof raw.fromAppId === 'string' ? raw.fromAppId : undefined,
    groupId: typeof raw.groupId === 'string' ? raw.groupId : undefined,
    groupName: typeof raw.groupName === 'string' ? raw.groupName : undefined,
    createdAt,
  };

  if (typeof raw.sdpType === 'string') {
    sig.sdp = {
      type: raw.sdpType as RTCSdpType,
      sdp: typeof raw.sdp === 'string' ? raw.sdp : undefined,
    };
  }
  if (typeof raw.candidate === 'string') {
    sig.candidate = {
      candidate: raw.candidate,
      sdpMid: typeof raw.sdpMid === 'string' ? raw.sdpMid : null,
      sdpMLineIndex: typeof raw.sdpMLineIndex === 'number' ? raw.sdpMLineIndex : null,
    };
  }
  return sig;
}

export function subscribeIncomingCallSignals(
  onSignals: (signals: FirestoreCallSignal[]) => void,
  filterCallId?: string
): () => void {
  const myUid = getMyFirebaseCallUid();
  if (!myUid) return () => {};
  const q = query(
    collection(db, 'callSignals'),
    where('toUserId', '==', myUid),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const matched: FirestoreCallSignal[] = [];
      for (const change of snap.docChanges()) {
        if (change.type !== 'added') continue;
        const parsed = mapDocToCallSignal(change.doc.data() as Record<string, unknown>);
        if (!parsed) continue;
        // Ignore stale signals older than 2 minutes
        if (now - parsed.createdAt > 120_000) {
          void deleteFirestoreCallSignal(parsed.id);
          continue;
        }
        if (filterCallId) {
          if (parsed.callId === filterCallId) {
            matched.push(parsed);
            void deleteFirestoreCallSignal(parsed.id);
          }
        } else if (parsed.type === 'offer') {
          matched.push(parsed);
          void deleteFirestoreCallSignal(parsed.id);
        }
      }
      if (matched.length > 0) {
        onSignals(matched);
      }
    },
    () => {
      // Ignore permission/offline listener glitches; server poll fallback stays active
    }
  );
}
