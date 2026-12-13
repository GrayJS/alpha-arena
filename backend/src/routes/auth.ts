import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { Op } from 'sequelize';
import { User } from '../models';
import { AuthRequest, requireAuth, signToken } from '../middleware/auth';
import logger from '../utils/logger';

const router = Router();

/**
 * 用户注册
 * POST /api/auth/register
 */
router.post('/register', async (req: AuthRequest, res: Response) => {
  try {
    const { username, email, password } = req.body || {};

    if (!username || !email || !password) {
      return res.status(400).json({ code: -1, message: '请填写完整的用户名、邮箱和密码' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ code: -1, message: '密码长度至少为 6 位' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedUsername = String(username).trim();

    const existing = await User.findOne({
      where: {
        [Op.or]: [{ email: normalizedEmail }, { username: normalizedUsername }]
      }
    });

    if (existing) {
      return res.status(409).json({
        code: -1,
        message: existing.email === normalizedEmail ? '该邮箱已被注册' : '该用户名已被占用'
      });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const user = await User.create({
      username: normalizedUsername,
      email: normalizedEmail,
      passwordHash,
      role: 'user'
    });

    const token = signToken({
      userId: user.id,
      username: user.username,
      email: user.email,
      role: user.role
    });

    res.status(201).json({
      code: 0,
      data: {
        token,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role
        }
      },
      message: '注册成功'
    });
  } catch (error) {
    logger.error('用户注册失败:', error);
    res.status(500).json({ code: -1, message: '注册失败，请稍后重试' });
  }
});

/**
 * 用户登录（支持邮箱或用户名）
 * POST /api/auth/login
 */
router.post('/login', async (req: AuthRequest, res: Response) => {
  try {
    const { account, email, password } = req.body || {};
    const identifier = String(account || email || '').trim();

    if (!identifier || !password) {
      return res.status(400).json({ code: -1, message: '请输入账号和密码' });
    }

    const user = await User.findOne({
      where: {
        [Op.or]: [{ email: identifier.toLowerCase() }, { username: identifier }]
      }
    });

    if (!user) {
      return res.status(401).json({ code: -1, message: '账号或密码错误' });
    }

    const ok = await bcrypt.compare(String(password), user.passwordHash);
    if (!ok) {
      return res.status(401).json({ code: -1, message: '账号或密码错误' });
    }

    const token = signToken({
      userId: user.id,
      username: user.username,
      email: user.email,
      role: user.role
    });

    res.json({
      code: 0,
      data: {
        token,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role
        }
      },
      message: '登录成功'
    });
  } catch (error) {
    logger.error('用户登录失败:', error);
    res.status(500).json({ code: -1, message: '登录失败，请稍后重试' });
  }
});

/**
 * 获取当前登录用户信息
 * GET /api/auth/me
 */
router.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await User.findByPk(req.user!.userId, {
      attributes: ['id', 'username', 'email', 'role', 'createdAt']
    });
    if (!user) {
      return res.status(404).json({ code: -1, message: '用户不存在' });
    }
    res.json({ code: 0, data: user, message: 'success' });
  } catch (error) {
    logger.error('获取用户信息失败:', error);
    res.status(500).json({ code: -1, message: '获取用户信息失败' });
  }
});

export default router;
