import type { Request, Response, NextFunction } from 'express';
import { verifySessionToken, type SessionPayload } from '../lib/localAuth.ts';

export interface AuthRequest extends Request {
  user?: SessionPayload;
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

  const decoded = verifySessionToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'Oturum süresi doldu veya geçersiz. Lütfen yeniden giriş yapın.' });
    return;
  }

  req.user = decoded;
  next();
};
