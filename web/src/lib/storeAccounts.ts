import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';

export type StoreTaxMode = 'unregistered' | 'composition' | 'regular';
export type StoreLang = 'hinglish' | 'hindi' | 'english';

export interface KiranaStoreAccount {
  storeId: string;
  ownerId: string;
  name: string;
  ownerName: string;
  phone: string;
  address: string;
  stateCode: string;
  gstin: string;
  taxMode: StoreTaxMode;
  upiVpa: string;
  lang: StoreLang;
  deliveryEnabled: boolean;
  seedSampleCatalog: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CreateKiranaStoreInput {
  name: string;
  ownerName: string;
  phone: string;
  address: string;
  stateCode: string;
  gstin: string;
  taxMode: StoreTaxMode;
  upiVpa: string;
  lang: StoreLang;
  deliveryEnabled: boolean;
  seedSampleCatalog: boolean;
}

export interface UpdateKiranaStoreInput {
  name: string;
  ownerName: string;
  phone: string;
  address: string;
  stateCode: string;
  gstin: string;
  taxMode: StoreTaxMode;
  upiVpa: string;
  lang: StoreLang;
  deliveryEnabled: boolean;
}

const STORE_ID_RE = /^[a-z0-9][a-z0-9-]{3,47}$/;
const PHONE_RE = /^[0-9+ -]{10,15}$/;
const STATE_CODE_RE = /^[0-9]{2}$/;
const GSTIN_RE = /^([0-9A-Z]{15})?$/;
const UPI_VPA_RE = /^([a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+)?$/;

// Deduplicate concurrent profile syncs per uid so first-time Google Sign-In
// and immediate store creation never race on /users/{uid} creation.
const inFlightProfileSyncs = new Map<string, Promise<string>>();

export const INDIAN_STATE_CODES: { code: string; name: string }[] = [
  { code: '07', name: '07 — Delhi' },
  { code: '08', name: '08 — Rajasthan' },
  { code: '09', name: '09 — Uttar Pradesh' },
  { code: '06', name: '06 — Haryana' },
  { code: '03', name: '03 — Punjab' },
  { code: '10', name: '10 — Bihar' },
  { code: '19', name: '19 — West Bengal' },
  { code: '23', name: '23 — Madhya Pradesh' },
  { code: '24', name: '24 — Gujarat' },
  { code: '27', name: '27 — Maharashtra' },
  { code: '29', name: '29 — Karnataka' },
  { code: '32', name: '32 — Kerala' },
  { code: '33', name: '33 — Tamil Nadu' },
  { code: '36', name: '36 — Telangana' },
  { code: '37', name: '37 — Andhra Pradesh' },
  { code: '21', name: '21 — Odisha' },
  { code: '18', name: '18 — Assam' },
];

export function generateStoreSlug(storeName: string): string {
  const base = storeName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const rand = Math.random().toString(36).slice(2, 8).replace(/[^a-z0-9]/g, '0');
  const prefix = base && /^[a-z0-9]/.test(base) ? base : 'kirana';
  const candidate = `${prefix}-${rand}`.slice(0, 48).replace(/-+$/g, '');
  if (STORE_ID_RE.test(candidate)) return candidate;
  return `kirana-${rand.padEnd(6, '0')}`;
}

export function validateStoreInput(input: UpdateKiranaStoreInput): string | null {
  const name = input.name.trim();
  const ownerName = input.ownerName.trim();
  const phone = input.phone.trim();
  const address = input.address.trim();
  const stateCode = input.stateCode.trim();
  const gstin = input.gstin.trim().toUpperCase();
  const upiVpa = input.upiVpa.trim();

  if (name.length < 2 || name.length > 100) return 'Store name must be 2–100 characters.';
  if (ownerName.length < 2 || ownerName.length > 80) return 'Owner name must be 2–80 characters.';
  if (!PHONE_RE.test(phone)) return 'Phone must be 10–15 digits (optional +, space, or -).';
  if (address.length < 3 || address.length > 250) return 'Address must be 3–250 characters.';
  if (!STATE_CODE_RE.test(stateCode)) return 'State code must be a valid 2-digit GST code (e.g. 08, 27).';
  if (!GSTIN_RE.test(gstin)) return 'GSTIN must be blank or a valid 15-character alphanumeric GSTIN.';
  if (!['unregistered', 'composition', 'regular'].includes(input.taxMode)) {
    return 'Invalid GST registration mode.';
  }
  if (!UPI_VPA_RE.test(upiVpa) || upiVpa.length > 80) {
    return 'UPI ID must be blank or look like shopname@bank.';
  }
  if (!['hinglish', 'hindi', 'english'].includes(input.lang)) {
    return 'Invalid language selection.';
  }
  return null;
}

/**
 * Atomically synchronizes the authenticated user's profile (/users/{uid}) and owner-only PII
 * (/users_private/{uid}) via a deduplicated Firestore transaction, returning activeStoreId.
 */
export async function syncUserProfileDocs(user: User): Promise<string> {
  if (!db) return '';
  const firestore = db;

  const existingPromise = inFlightProfileSyncs.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const syncPromise = (async () => {
    const userPath = `users/${user.uid}`;
    const userRef = doc(firestore, 'users', user.uid);
    const privateRef = doc(firestore, 'users_private', user.uid);

    const displayName = (user.displayName || 'Kirana Owner').trim().slice(0, 120);
    const rawPhoto = (user.photoURL || '').trim();
    const photoURL =
      rawPhoto.length <= 2048 && (rawPhoto.startsWith('https://') || rawPhoto.startsWith('http://'))
        ? rawPhoto
        : '';
    const email = (user.email || '').trim().slice(0, 320);

    try {
      return await runTransaction(firestore, async (tx) => {
        // Perform all reads before writes inside the transaction.
        const userSnap = await tx.get(userRef);
        const privSnap = email ? await tx.get(privateRef) : null;

        let activeStoreId = '';
        if (!userSnap.exists()) {
          tx.set(userRef, {
            uid: user.uid,
            displayName,
            photoURL,
            activeStoreId: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const data = userSnap.data();
          activeStoreId = typeof data?.activeStoreId === 'string' ? data.activeStoreId : '';
          tx.update(userRef, {
            displayName,
            photoURL,
            updatedAt: serverTimestamp(),
          });
        }

        if (email && privSnap) {
          if (!privSnap.exists()) {
            tx.set(privateRef, {
              uid: user.uid,
              email,
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.update(privateRef, {
              email,
              updatedAt: serverTimestamp(),
            });
          }
        }

        return activeStoreId;
      });
    } catch (err: any) {
      if (String(err?.message || '').toLowerCase().includes('the client is offline')) {
        console.warn('Firestore connectivity hint: client appears offline; verify Firebase project/database config.');
      }
      handleFirestoreError(err, OperationType.WRITE, userPath);
    }
  })().finally(() => {
    inFlightProfileSyncs.delete(user.uid);
  });

  inFlightProfileSyncs.set(user.uid, syncPromise);
  return syncPromise;
}

export function subscribeOwnerStores(
  uid: string,
  onStores: (stores: KiranaStoreAccount[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  if (!db) {
    onStores([]);
    return () => {};
  }
  const q = query(collection(db, 'stores'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: KiranaStoreAccount[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          storeId: String(data.storeId || d.id),
          ownerId: String(data.ownerId || uid),
          name: String(data.name || ''),
          ownerName: String(data.ownerName || ''),
          phone: String(data.phone || ''),
          address: String(data.address || ''),
          stateCode: String(data.stateCode || '08'),
          gstin: String(data.gstin || ''),
          taxMode: (data.taxMode || 'regular') as StoreTaxMode,
          upiVpa: String(data.upiVpa || ''),
          lang: (data.lang || 'hinglish') as StoreLang,
          deliveryEnabled: Boolean(data.deliveryEnabled),
          seedSampleCatalog: Boolean(data.seedSampleCatalog),
          createdAt: data.createdAt ?? null,
          updatedAt: data.updatedAt ?? null,
        };
      });
      items.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });
      onStores(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'stores');
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export async function createKiranaStoreAccount(
  user: User,
  input: CreateKiranaStoreInput,
): Promise<KiranaStoreAccount> {
  if (!db) {
    throw new Error('Firebase is not configured in this local build.');
  }
  const validationErr = validateStoreInput(input);
  if (validationErr) {
    throw new Error(validationErr);
  }

  // Ensure /users/{uid} exists (joining any in-flight profile sync transaction) before updating activeStoreId.
  await syncUserProfileDocs(user);

  const storeId = generateStoreSlug(input.name);
  const storePath = `stores/${storeId}`;
  const storeRef = doc(db, 'stores', storeId);

  const payload = {
    storeId,
    ownerId: user.uid,
    name: input.name.trim(),
    ownerName: input.ownerName.trim(),
    phone: input.phone.trim(),
    address: input.address.trim(),
    stateCode: input.stateCode.trim(),
    gstin: input.gstin.trim().toUpperCase(),
    taxMode: input.taxMode,
    upiVpa: input.upiVpa.trim(),
    lang: input.lang,
    deliveryEnabled: Boolean(input.deliveryEnabled),
    seedSampleCatalog: Boolean(input.seedSampleCatalog),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(storeRef, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, storePath);
  }

  await setUserActiveStoreId(user.uid, storeId);

  return {
    storeId,
    ownerId: user.uid,
    name: payload.name,
    ownerName: payload.ownerName,
    phone: payload.phone,
    address: payload.address,
    stateCode: payload.stateCode,
    gstin: payload.gstin,
    taxMode: payload.taxMode,
    upiVpa: payload.upiVpa,
    lang: payload.lang,
    deliveryEnabled: payload.deliveryEnabled,
    seedSampleCatalog: payload.seedSampleCatalog,
    createdAt: null,
    updatedAt: null,
  };
}

export async function updateKiranaStoreProfile(
  storeId: string,
  input: UpdateKiranaStoreInput,
): Promise<void> {
  if (!db) return;
  const validationErr = validateStoreInput(input);
  if (validationErr) {
    throw new Error(validationErr);
  }
  const storePath = `stores/${storeId}`;
  try {
    await updateDoc(doc(db, 'stores', storeId), {
      name: input.name.trim(),
      ownerName: input.ownerName.trim(),
      phone: input.phone.trim(),
      address: input.address.trim(),
      stateCode: input.stateCode.trim(),
      gstin: input.gstin.trim().toUpperCase(),
      taxMode: input.taxMode,
      upiVpa: input.upiVpa.trim(),
      lang: input.lang,
      deliveryEnabled: Boolean(input.deliveryEnabled),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, storePath);
  }
}

export async function setUserActiveStoreId(uid: string, activeStoreId: string): Promise<void> {
  if (!db) return;
  const clean = activeStoreId.trim();
  if (clean && !STORE_ID_RE.test(clean)) {
    throw new Error('Invalid store ID.');
  }
  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeStoreId: clean,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, userPath);
  }
}

export async function deleteKiranaStoreAccount(user: User, storeId: string): Promise<void> {
  if (!db) return;
  const storePath = `stores/${storeId}`;
  try {
    await deleteDoc(doc(db, 'stores', storeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, storePath);
  }
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists() && snap.data()?.activeStoreId === storeId) {
      await updateDoc(userRef, {
        activeStoreId: '',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
  }
}
