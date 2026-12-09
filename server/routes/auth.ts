import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma/client.js';
import { verifyPassword } from '../auth/password.js';
import { signToken } from '../auth/token.js';
import { HttpError } from '../middleware/errors.js';
import { requireAuth } from '../middleware/auth.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post('/auth/login', async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);

    const user = await prisma.user.findFirst({
      where: { email },
      include: { sites: { select: { siteId: true } }, company: { select: { code: true, name: true } } },
    });

    const ok = user?.isActive && (await verifyPassword(password, user.passwordHash));
    if (!user || !ok) throw new HttpError(401, 'Identifiants invalides');

    const siteIds = user.sites.map((s) => s.siteId);
    const token = await signToken({
      userId: user.id, companyId: user.companyId, role: user.role, siteIds,
    });

    res.json({
      token,
      user: {
        id: user.id, fullName: user.fullName, email: user.email, role: user.role,
        company: user.company, siteIds,
      },
    });
  } catch (error) {
    next(error);
  }
});

authRouter.get('/auth/me', requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findFirst({
      where: { id: req.user!.userId, companyId: req.user!.companyId },
      include: { sites: { include: { site: { select: { code: true, name: true, kind: true } } } } },
    });
    if (!user) throw new HttpError(404, 'Compte introuvable');

    res.json({
      id: user.id, fullName: user.fullName, email: user.email, role: user.role,
      sites: user.sites.map((s) => s.site),
    });
  } catch (error) {
    next(error);
  }
});
