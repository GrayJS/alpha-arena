import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

export interface AuthPayload {
  userId: number;
  username: string;
  email: string;
  role: 'user' | 'admin';
}

export interface AuthRequest extends Request {
  user?: AuthPayload;
}

export function getJwtSecret(): string {
  return process.env.JWT_SECRET || 'alpha-arena-dev-secret-change-in-production';
}

export function signToken(payload: AuthPayload): string {
  const expiresIn = (process.env.JWT_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'];
  return jwt.sign(payload, getJwtSecret(), { expiresIn });
}

/**
 * 可选认证中间件：有合法 Token 则解析注入 req.user，无 Token 则放行
 */
export const optionalAuth = (req: AuthRequest, _res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    try {
      req.user = jwt.verify(token, getJwtSecret()) as AuthPayload;
    } catch {
      // 忽略无效 token，按游客处理
    }
  }
  next();
};

/**
 * 强制认证中间件：必须携带合法 Bearer JWT
 */
export const requireAuth = (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      code: -1,
      message: '请先登录后再执行该操作'
    });
  }

  const token = authHeader.slice(7).trim();
  try {
    req.user = jwt.verify(token, getJwtSecret()) as AuthPayload;
    next();
  } catch {
    return res.status(401).json({
      code: -1,
      message: '登录状态已过期，请重新登录'
    });
  }
};
