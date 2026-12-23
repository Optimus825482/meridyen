import type { Request, Response, NextFunction } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import { verifySessionToken, type SessionPayload } from '../lib/localAuth.ts';

export type VerifiedAuthUser = SessionPayload & { isFirebase?: boolean };

export interface AuthRequest extends Request {
  user?: VerifiedAuthUser;
}

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

function hashUidToNumeric(raw: string): number {
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.max(1, (h >>> 0) & 0x7fffffff);
}

export async function verifyAnyBearerToken(token: string): Promise<VerifiedAuthUser | null> {
  if (!token || typeof token !== 'string') return null;

  try {
    const decodedFb = await adminAuth.verifyIdToken(token);
    const email = (decodedFb.email || '').toLowerCase();
    const isErkan =
      email === 'erkanerdem8254@gmail.com' ||
      email === 'erkan@neksus.studio' ||
      email === 'erkan@nexus.studio';
    const isYigit = email === 'yigit@neksus.studio' || email === 'yigit@nexus.studio';
    if (!isErkan && !isYigit) {
      return null;
    }
    return {
      userId: hashUidToNumeric(decodedFb.uid),
      uid: decodedFb.uid,
      username: isErkan ? 'erkan' : 'yigit',
      email,
      name: decodedFb.name || (isErkan ? 'Erkan Erdem' : 'Yiğit Avcı'),
      devSlot: isYigit ? 'dev2' : 'dev1',
      exp: decodedFb.exp,
      isFirebase: true,
    };
  } catch {
    const decoded = verifySessionToken(token);
    if (!decoded) return null;
    return decoded;
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Yetkilendirme gerekli: lütfen giriş yapın.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Yetkilendirme gerekli: boş oturum belirteci.' });
    return;
  }

  const verified = await verifyAnyBearerToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Oturum süresi doldu veya geçersiz. Lütfen yeniden giriş yapın.' });
    return;
  }

  req.user = verified;
  next();
};
