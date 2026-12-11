import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const USER_PERMISSIONS = [
  'users:create',
  'users:read',
  'users:update',
  'users:delete',
] as const;

const CATEGORY_PERMISSIONS = [
  'categories:create',
  'categories:read',
  'categories:update',
  'categories:delete',
] as const;

const TAG_PERMISSIONS = [
  'tags:create',
  'tags:read',
  'tags:update',
  'tags:delete',
] as const;

const BLOG_PERMISSIONS = [
  'blogs:create',
  'blogs:read',
  'blogs:update',
  'blogs:delete',
  // Scoping permissions, checked directly by BlogsService.update() (not just
  // the route guard) since they govern behavior *within* an already-permitted
  // call, not whether the route can be hit at all:
  // - manage-all: update a blog authored by someone else (without it,
  //   blogs:update only works on the actor's own posts — blogs:delete has no
  //   such scoping, it's all-or-nothing via the plain permission below).
  // - publish: set status to anything other than DRAFT, on create or update
  //   (without it, attempting PUBLISHED/SCHEDULED/ARCHIVED is a 403).
  'blogs:manage-all',
  'blogs:publish',
] as const;

const MEDIA_PERMISSIONS = [
  'media:create',
  'media:read',
  'media:update',
  'media:delete',
] as const;

// Jobs are a completely separate panel from the blog/content side, on purpose:
// no blogs:* grant implies any jobs:* grant or vice versa, and NO account holds
// both — not even ADMIN. Only the HR role gets these. There is no jobs:publish:
// HR publishes directly, so publishing is just a jobs:update.
const JOB_PERMISSIONS = [
  'jobs:create',
  'jobs:read',
  'jobs:update',
  'jobs:delete',
] as const;

const DASHBOARD_PERMISSIONS = ['dashboard:read'] as const;

const AUDIT_PERMISSIONS = ['audit:read'] as const;

// Subscriber emails are personal data, so like audit:read these go to ADMIN
// only (ADMIN gets everything in ALL_PERMISSIONS except jobs:*).
const NEWSLETTER_PERMISSIONS = [
  'newsletter:read',
  'newsletter:delete',
  // Draft/edit/delete campaigns vs. actually mailing the list: separate so a
  // role can be allowed to write a newsletter without being able to send it.
  'newsletter:manage',
  'newsletter:send',
] as const;

const ALL_PERMISSIONS = [
  ...USER_PERMISSIONS,
  ...CATEGORY_PERMISSIONS,
  ...TAG_PERMISSIONS,
  ...BLOG_PERMISSIONS,
  ...MEDIA_PERMISSIONS,
  ...JOB_PERMISSIONS,
  ...DASHBOARD_PERMISSIONS,
  ...AUDIT_PERMISSIONS,
  ...NEWSLETTER_PERMISSIONS,
] as const;

const ROLE_PERMISSIONS: Record<
  'ADMIN' | 'EDITOR' | 'AUTHOR' | 'HR',
  readonly string[]
> = {
  // ADMIN gets every permission *except* jobs:* — the jobs panel belongs to HR
  // alone. (ADMIN can still create HR accounts via users:create.)
  // ADMIN alone gets audit:read — audit logs are a security/oversight concern,
  // not content, so this is a deliberate exception to EDITOR otherwise getting
  // full access everywhere else.
  ADMIN: ALL_PERMISSIONS.filter(
    (name) => !(JOB_PERMISSIONS as readonly string[]).includes(name),
  ),
  // EDITOR's own description is "Can manage content" — full access to content
  // resources (categories/tags/blogs/media) plus dashboard visibility, but only
  // read access to user management, and no access to the audit log.
  EDITOR: [
    'users:read',
    ...CATEGORY_PERMISSIONS,
    ...TAG_PERMISSIONS,
    ...BLOG_PERMISSIONS,
    ...MEDIA_PERMISSIONS,
    ...DASHBOARD_PERMISSIONS,
  ],
  // AUTHOR is a scoped content-contributor role: can write blogs, but only
  // ever their own (no blogs:manage-all) and only as DRAFT (no blogs:publish
  // — BlogsService enforces both, not just this grant list). Can create new
  // categories/tags in addition to reading them (so they aren't blocked from
  // tagging a post with a taxonomy that doesn't exist yet), but not update or
  // delete existing ones. Can upload media for their own posts, no user/audit
  // visibility at all.
  AUTHOR: [
    'blogs:create',
    'blogs:read',
    'blogs:update',
    'categories:create',
    'categories:read',
    'tags:create',
    'tags:read',
    'media:create',
    'media:read',
    'dashboard:read',
  ],
  // HR manages job postings and nothing else: no blogs/categories/tags/media,
  // no users, no audit, and no dashboard (it only shows blog statistics). The
  // content roles above (ADMIN/EDITOR/AUTHOR) get no jobs:* grant either, so
  // the two panels are fully separate: no account spans both.
  HR: [...JOB_PERMISSIONS],
};

async function main() {
  const adminRole = await prisma.role.upsert({
    where: { name: 'ADMIN' },
    update: {},
    create: {
      name: 'ADMIN',
      description: 'Full system access',
    },
  });

  const editorRole = await prisma.role.upsert({
    where: { name: 'EDITOR' },
    update: {},
    create: {
      name: 'EDITOR',
      description: 'Can manage content',
    },
  });

  const authorRole = await prisma.role.upsert({
    where: { name: 'AUTHOR' },
    update: {},
    create: {
      name: 'AUTHOR',
      description: 'Can write and edit their own blog posts as drafts',
    },
  });

  const hrRole = await prisma.role.upsert({
    where: { name: 'HR' },
    update: {},
    create: {
      name: 'HR',
      description: 'Can manage job postings',
    },
  });

  const permissions = await Promise.all(
    ALL_PERMISSIONS.map((name) =>
      prisma.permission.upsert({
        where: { name },
        update: {},
        create: { name },
      }),
    ),
  );
  const permissionIdByName = new Map(
    permissions.map((permission) => [permission.name, permission.id]),
  );

  const roleByName = {
    ADMIN: adminRole,
    EDITOR: editorRole,
    AUTHOR: authorRole,
    HR: hrRole,
  };

  for (const [roleName, permissionNames] of Object.entries(
    ROLE_PERMISSIONS,
  ) as [keyof typeof roleByName, readonly string[]][]) {
    const role = roleByName[roleName];

    for (const permissionName of permissionNames) {
      // Guaranteed present: permissionIdByName was populated from
      // ALL_PERMISSIONS, which every ROLE_PERMISSIONS entry draws from.
      const permissionId = permissionIdByName.get(permissionName)!;

      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: { roleId: role.id, permissionId },
        },
        update: {},
        create: { roleId: role.id, permissionId },
      });
    }
  }
}

main()
  .then(() => {
    console.log('Seed completed.');
  })
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
