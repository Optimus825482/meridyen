import {
  EmailAuthProvider,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import { auth } from './firebaseClient';
import {
  clearFirestoreUserCache,
  ensureUserAndWorkspace,
  handleFirestoreApiRequest,
  isFirestoreHandledRoute,
  updateProfileInFirestore,
} from './firestoreStore';
import type { AuthUser } from '../types';
import { disconnectGoogleWorkspace } from './googleWorkspace';

export { auth, db, OperationType, handleFirestoreError } from './firebaseClient';

export const ACCOUNT_EMAIL_MAP: Record<'erkan' | 'yigit', string> = {
  erkan: 'erkan@neksus.studio',
  yigit: 'yigit@neksus.studio',
};

export function getSessionToken(): string | null {
  return auth.currentUser ? 'firebase' : null;
}

export async function getFreshIdToken(): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

export function setSessionToken(_token: string | null): void {
  // Firebase Auth manages session tokens securely in memory/IndexedDB
}

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'E-posta/Şifre girişi Firebase Console üzerinde henüz etkinleştirilmedi. Lütfen Authentication → Sign-in method bölümünden Email/Password sağlayıcısını açın.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      return 'Şifre hatalı veya hesap bulunamadı. Bilgilerinizi kontrol edin.';
    case 'auth/user-not-found':
      return 'Bu kullanıcı henüz Firebase Authentication → Users bölümüne eklenmemiş.';
    case 'auth/too-many-requests':
      return 'Çok fazla başarısız deneme yapıldı. Birkaç dakika sonra tekrar deneyin.';
    case 'auth/network-request-failed':
      return 'Ağ bağlantısı kurulamadı. İnternet bağlantınızı kontrol edin.';
    case 'auth/popup-closed-by-user':
      return 'Giriş penceresi kapatıldı. Tekrar deneyin.';
    case 'auth/popup-blocked':
      return 'Tarayıcı açılır pencereyi engelledi. İzin verip tekrar deneyin.';
    default:
      return err instanceof Error ? err.message : 'Giriş yapılamadı.';
  }
}

export async function loginWithPassword(
  usernameOrEmail: string,
  password: string
): Promise<AuthUser> {
  const raw = usernameOrEmail.trim().toLowerCase();
  const email =
    raw === 'erkan'
      ? ACCOUNT_EMAIL_MAP.erkan
      : raw === 'yigit'
        ? ACCOUNT_EMAIL_MAP.yigit
        : raw;

  try {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    return ensureUserAndWorkspace(cred.user);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function loginWithGoogle(): Promise<AuthUser> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider);
    return ensureUserAndWorkspace(cred.user);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export function subscribeToAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function restoreSession(): Promise<AuthUser | null> {
  const fbUser = await new Promise<User | null>((resolve) => {
    const current = auth.currentUser;
    if (current) {
      resolve(current);
      return;
    }
    const unsub = onAuthStateChanged(auth, (u) => {
      unsub();
      resolve(u);
    });
  });
  if (!fbUser) return null;
  try {
    return await ensureUserAndWorkspace(fbUser);
  } catch (err) {
    console.error('Failed to restore Firestore workspace session:', err);
    return null;
  }
}

export async function logOut(): Promise<void> {
  clearFirestoreUserCache();
  await disconnectGoogleWorkspace().catch(() => {});
  await signOut(auth).catch(() => {});
}

export async function changeUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<string> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email) {
    throw new Error('Oturum açmanız gerekiyor.');
  }
  const usesPasswordProvider = fbUser.providerData.some((p) => p.providerId === 'password');
  if (!usesPasswordProvider) {
    return 'Google ile giriş kullanıldığı için şifrenizi Google Hesabı ayarlarınızdan yönetebilirsiniz.';
  }
  try {
    const credential = EmailAuthProvider.credential(fbUser.email, currentPassword);
    await reauthenticateWithCredential(fbUser, credential);
    await updatePassword(fbUser, newPassword);
    return 'Şifreniz başarıyla güncellendi.';
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function updateUserProfile(patch: {
  displayName?: string;
  avatarDataUrl?: string;
}): Promise<AuthUser> {
  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('Oturum açmanız gerekiyor.');
  }
  return updateProfileInFirestore(fbUser, patch);
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('Oturum açmanız gerekiyor.');
  }

  if (isFirestoreHandledRoute(input)) {
    return handleFirestoreApiRequest(input, init, fbUser);
  }

  const idToken = await fbUser.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${idToken}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, credentials: 'include', headers });
}
