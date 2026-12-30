import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { MarketInquiryMessage, MarketProduct } from '../types/pkall.ts';
import { OperationType, auth, db, handleFirestoreError } from './firebase.ts';

const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 128);
  return VALID_ID_RE.test(cleaned) ? cleaned : `item-${Date.now()}`;
}

function sanitizeImageUrls(urls: string[]): string[] {
  const MAX_TOTAL_BYTES = 600_000;
  const out: string[] = [];
  let totalBytes = 0;
  for (const raw of urls) {
    if (out.length >= 6) break;
    const u = (raw || '').trim();
    if (!u) continue;
    if (u.startsWith('https://') || u.startsWith('http://')) {
      const clipped = u.slice(0, 2000);
      if (totalBytes + clipped.length <= MAX_TOTAL_BYTES) {
        out.push(clipped);
        totalBytes += clipped.length;
      }
    } else if (u.startsWith('data:image/')) {
      // Preserve compact compressed product photos while staying well under Firestore's 1MB doc limit.
      if (u.length <= 280_000 && totalBytes + u.length <= MAX_TOTAL_BYTES) {
        out.push(u);
        totalBytes += u.length;
      }
    }
  }
  return out;
}

export function isMarketFirebaseReady(): boolean {
  return Boolean(auth.currentUser?.uid && auth.currentUser?.emailVerified);
}

export async function saveMarketProductToFirestore(product: MarketProduct): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;
  const docId = sanitizeId(product.id);
  const path = `marketProducts/${docId}`;
  try {
    await setDoc(doc(db, 'marketProducts', docId), {
      id: docId,
      sellerId: uid,
      sellerName: (product.sellerName || 'Member').trim().slice(0, 64),
      sellerAvatar: (product.sellerAvatar || '').trim().slice(0, 2000),
      title: (product.title || 'Product').trim().slice(0, 120),
      category: (product.category || 'Other').trim().slice(0, 48),
      description: (product.description || '').trim().slice(0, 1500),
      location: (product.location || '').trim().slice(0, 120),
      price: Number.isFinite(product.price) && product.price >= 0 ? product.price : 0,
      currency: (product.currency || 'RWF').trim().slice(0, 8),
      images: sanitizeImageUrls(product.images || []),
      contactNote: (product.contactNote || '').trim().slice(0, 240),
      sellerVerified: Boolean(product.sellerVerified),
      status: product.status === 'sold' ? 'sold' : 'available',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.CREATE, path);
    } catch {
      // Non-blocking after diagnostic log
    }
  }
}

export async function updateMarketProductInFirestore(
  productId: string,
  patch: {
    title?: string;
    category?: string;
    description?: string;
    location?: string;
    price?: number;
    currency?: string;
    images?: string[];
    contactNote?: string;
    sellerVerified?: boolean;
    status?: 'available' | 'sold';
  }
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;
  const docId = sanitizeId(productId);
  const path = `marketProducts/${docId}`;
  try {
    const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) cleanPatch.title = patch.title.trim().slice(0, 120);
    if (patch.category !== undefined) cleanPatch.category = patch.category.trim().slice(0, 48);
    if (patch.description !== undefined) cleanPatch.description = patch.description.trim().slice(0, 1500);
    if (patch.location !== undefined) cleanPatch.location = patch.location.trim().slice(0, 120);
    if (patch.price !== undefined && Number.isFinite(patch.price) && patch.price >= 0) {
      cleanPatch.price = patch.price;
    }
    if (patch.currency !== undefined) cleanPatch.currency = patch.currency.trim().slice(0, 8);
    if (patch.images !== undefined) cleanPatch.images = sanitizeImageUrls(patch.images);
    if (patch.contactNote !== undefined) cleanPatch.contactNote = patch.contactNote.trim().slice(0, 240);
    if (patch.sellerVerified !== undefined) cleanPatch.sellerVerified = Boolean(patch.sellerVerified);
    if (patch.status === 'available' || patch.status === 'sold') cleanPatch.status = patch.status;
    await updateDoc(doc(db, 'marketProducts', docId), cleanPatch);
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } catch {
      // Non-blocking after diagnostic log
    }
  }
}

export async function deleteMarketProductFromFirestore(productId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;
  const docId = sanitizeId(productId);
  const path = `marketProducts/${docId}`;
  try {
    await deleteDoc(doc(db, 'marketProducts', docId));
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.DELETE, path);
    } catch {
      // Non-blocking after diagnostic log
    }
  }
}

export async function fetchMarketProductsFromFirestore(): Promise<MarketProduct[]> {
  if (!auth.currentUser?.uid) return [];
  const path = 'marketProducts';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const created =
        data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
      const updated =
        data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : created;
      return {
        id: String(data.id || d.id),
        sellerId: String(data.sellerId || ''),
        sellerName: String(data.sellerName || 'Member'),
        sellerAvatar: String(data.sellerAvatar || ''),
        title: String(data.title || 'Product'),
        category: String(data.category || 'Other'),
        description: String(data.description || ''),
        location: String(data.location || ''),
        price: typeof data.price === 'number' ? data.price : 0,
        currency: String(data.currency || 'RWF'),
        images: Array.isArray(data.images)
          ? data.images.filter((u): u is string => typeof u === 'string')
          : [],
        contactNote: typeof data.contactNote === 'string' && data.contactNote.trim() ? data.contactNote.trim() : undefined,
        sellerVerified: Boolean(data.sellerVerified),
        status: data.status === 'sold' ? 'sold' : 'available',
        createdAt: created,
        updatedAt: updated,
      };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch {
      // Non-blocking
    }
    return [];
  }
}

export async function saveMarketInquiryToFirestore(
  msg: MarketInquiryMessage
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;
  const docId = sanitizeId(msg.id);
  const path = `marketInquiries/${docId}`;
  try {
    await setDoc(doc(db, 'marketInquiries', docId), {
      id: docId,
      productId: sanitizeId(msg.productId),
      sellerId: sanitizeId(msg.sellerId),
      buyerId: sanitizeId(msg.buyerId),
      senderId: uid,
      senderName: (msg.senderName || 'Member').trim().slice(0, 64),
      text: (msg.text || '').trim().slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.CREATE, path);
    } catch {
      // Non-blocking
    }
  }
}

export async function fetchMyMarketInquiriesFromFirestore(): Promise<MarketInquiryMessage[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return [];
  const path = 'marketInquiries';
  try {
    const asBuyer = query(collection(db, path), where('buyerId', '==', uid), limit(80));
    const asSeller = query(collection(db, path), where('sellerId', '==', uid), limit(80));
    const [buyerSnap, sellerSnap] = await Promise.all([getDocs(asBuyer), getDocs(asSeller)]);
    const map = new Map<string, MarketInquiryMessage>();
    for (const d of [...buyerSnap.docs, ...sellerSnap.docs]) {
      const data = d.data() as Record<string, unknown>;
      const created =
        data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
      map.set(d.id, {
        id: String(data.id || d.id),
        productId: String(data.productId || ''),
        sellerId: String(data.sellerId || ''),
        buyerId: String(data.buyerId || ''),
        senderId: String(data.senderId || ''),
        senderName: String(data.senderName || 'Member'),
        senderAvatar: '',
        text: String(data.text || ''),
        createdAt: created,
      });
    }
    return Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch {
      // Non-blocking
    }
    return [];
  }
}
