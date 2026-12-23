import { randomBytes } from 'node:crypto';
import prisma from '../config/database.js';
import { ROLES } from '../constants/roles.js';
import { AuthError } from '../utils/authError.js';
import { hashPassword, verifyPassword, DUMMY_HASH } from '../utils/passwordUtils.js';
import {
  ACCESS_TTL_SECONDS,
  REFRESH_TTL_MS,
  newRefreshToken,
  refreshOrganization,
  signAccessToken,
  tokenDigest,
} from '../utils/jwtUtils.js';

const userSelect = { id: true, name: true, email: true, isActive: true };
const organizationSelect = { id: true, name: true, slug: true };

const unauthorized = () => new AuthError(401, 'Invalid or expired session.', 'INVALID_SESSION');
const badCredentials = () => new AuthError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');

export function publicIdentity(user, membership, organization) {
  return {
    user: { id: user.id, name: user.name, email: user.email },
    organization: { id: organization.id, name: organization.name, slug: organization.slug },
    memberId: membership.id,
    role: membership.role,
  };
}

function organizationSlug(name) {
  const prefix =
    name
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 70)
      .replace(/-+$/g, '') || 'fleet';
  return prefix + '-' + randomBytes(6).toString('hex');
}

async function membershipFor(db, userId, organizationId) {
  const member = await db.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    include: { user: { select: userSelect }, organization: { select: organizationSelect } },
  });
  if (!member?.isActive || !member.user.isActive) throw unauthorized();
  return member;
}

async function createSession(db, member) {
  const raw = newRefreshToken(member.organizationId);
  const session = await db.refreshToken.create({
    data: {
      userId: member.userId,
      tokenHash: tokenDigest(raw),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    },
    select: { id: true },
  });
  return {
    refreshToken: raw,
    data: {
      ...publicIdentity(member.user, member, member.organization),
      accessToken: signAccessToken(member.userId, member.organizationId, session.id),
      tokenType: 'Bearer',
      expiresIn: ACCESS_TTL_SECONDS,
    },
  };
}

export async function register({ name, email, password, organizationName }) {
  const passwordHash = await hashPassword(password);
  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { name, email, passwordHash },
        select: userSelect,
      });
      const organization = await tx.organization.create({
        data: { name: organizationName, slug: organizationSlug(organizationName) },
        select: organizationSelect,
      });
      await tx.organizationSettings.create({ data: { organizationId: organization.id } });
      const member = await tx.organizationMember.create({
        data: { organizationId: organization.id, userId: user.id, role: ROLES.OWNER },
      });
      return createSession(tx, { ...member, user, organization });
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      throw new AuthError(
        409,
        'Unable to create this account. Try signing in or use another email.',
        'ACCOUNT_CONFLICT',
      );
    }
    throw error;
  }
}

export async function login({ email, password, organizationSlug: slug }) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { ...userSelect, passwordHash: true },
  });
  const matches = await verifyPassword(password, user?.passwordHash || DUMMY_HASH);
  if (!user?.isActive || !matches) throw badCredentials();

  return prisma.$transaction(async (tx) => {
    // Serialize session creation with password changes. Verification happened
    // before this transaction, so recheck that the credential is still current.
    const [current] = await tx.$queryRaw`
      SELECT "passwordHash" FROM users WHERE id = ${user.id}::uuid AND "isActive" FOR SHARE
    `;
    if (current?.passwordHash !== user.passwordHash) throw badCredentials();
    const members = await tx.organizationMember.findMany({
      where: {
        userId: user.id,
        isActive: true,
        user: { isActive: true },
        ...(slug ? { organization: { slug } } : {}),
      },
      include: { user: { select: userSelect }, organization: { select: organizationSelect } },
      orderBy: { joinedAt: 'asc' },
      take: 2,
    });
    if (!members.length) throw badCredentials();
    if (members.length > 1) {
      throw new AuthError(409, 'Select your organization using its slug.', 'ORGANIZATION_REQUIRED');
    }
    return createSession(tx, members[0]);
  });
}

// A cookie can renew only the signed-in session that issued it.
export async function refresh(raw, sessionId, userId) {
  const organizationId = refreshOrganization(raw);
  if (!organizationId) throw unauthorized();

  return prisma.$transaction(async (tx) => {
    // Lock in the same order as the reset transaction (user, then sessions).
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR SHARE`;
    const now = new Date();
    const previous = await tx.refreshToken.findUnique({
      where: { tokenHash: tokenDigest(raw) },
      select: { id: true, userId: true, expiresAt: true, revokedAt: true },
    });
    if (
      !previous ||
      previous.userId !== userId ||
      previous.id !== sessionId ||
      previous.revokedAt ||
      previous.expiresAt <= now
    )
      throw unauthorized();
    const member = await membershipFor(tx, previous.userId, organizationId);

    // Conditional update makes refresh single-use even for concurrent requests.
    const consumed = await tx.refreshToken.updateMany({
      where: { id: previous.id, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });
    if (consumed.count !== 1) throw unauthorized();
    return createSession(tx, member);
  });
}

export async function logout(raw) {
  if (!refreshOrganization(raw)) return;
  await prisma.refreshToken.updateMany({
    where: { tokenHash: tokenDigest(raw), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function currentIdentity(claims) {
  const session = await prisma.refreshToken.findFirst({
    where: {
      id: claims.sid,
      userId: claims.sub,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });
  if (!session) throw unauthorized();
  const member = await membershipFor(prisma, claims.sub, claims.org);
  return publicIdentity(member.user, member, member.organization);
}

export async function organizationSettings(organizationId) {
  return prisma.organizationSettings.findUnique({ where: { organizationId } });
}
