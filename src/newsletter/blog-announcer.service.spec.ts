import { BadRequestException } from '@nestjs/common';
import { BlogAnnouncer } from './blog-announcer.service';

describe('BlogAnnouncer', () => {
  let prisma: {
    blog: { findMany: jest.Mock; updateMany: jest.Mock };
    newsletterCampaign: { create: jest.Mock; update: jest.Mock };
  };
  let mailer: { isReady: jest.Mock };
  let campaigns: { startSending: jest.Mock };
  let announcer: BlogAnnouncer;

  const blog = {
    id: 'b1',
    title: 'Hello world',
    slug: 'hello-world',
    excerpt: 'A short summary.',
    content: '# Heading\n\nLong body',
    authorId: 'u1',
  };

  beforeEach(() => {
    prisma = {
      blog: {
        findMany: jest.fn().mockResolvedValue([blog]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      newsletterCampaign: {
        create: jest.fn().mockResolvedValue({ id: 'c1' }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    mailer = { isReady: jest.fn().mockReturnValue(true) };
    campaigns = { startSending: jest.fn().mockResolvedValue(3) };
    announcer = new BlogAnnouncer(
      prisma as never,
      mailer as never,
      campaigns as never,
      {
        get: (key: string) =>
          key === 'PUBLIC_SITE_URL' ? 'https://site.test/' : undefined,
      } as never,
    );
  });

  it('only looks at published, not-yet-announced posts with the flag on', async () => {
    await announcer.announcePublishedBlogs();

    expect(prisma.blog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'PUBLISHED',
          deletedAt: null,
          notifySubscribers: true,
          subscribersNotifiedAt: null,
        },
      }),
    );
  });

  it('creates a campaign linking to the post and starts sending it', async () => {
    await announcer.announcePublishedBlogs();

    expect(prisma.newsletterCampaign.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        subject: 'Hello world',
        createdById: 'u1',
        content: expect.stringContaining(
          '[Read the full article](https://site.test/blog/hello-world)',
        ),
      }),
      select: { id: true },
    });
    expect(campaigns.startSending).toHaveBeenCalledWith('c1', 'DRAFT');
  });

  it('claims the post first, so two instances cannot announce it twice', async () => {
    prisma.blog.updateMany.mockResolvedValue({ count: 0 });

    await announcer.announcePublishedBlogs();

    expect(prisma.newsletterCampaign.create).not.toHaveBeenCalled();
    expect(campaigns.startSending).not.toHaveBeenCalled();
  });

  it('waits, without claiming anything, until email is configured', async () => {
    mailer.isReady.mockReturnValue(false);

    await announcer.announcePublishedBlogs();

    expect(prisma.blog.findMany).not.toHaveBeenCalled();
  });

  it('cancels the campaign instead of leaving a stray draft when nobody is subscribed', async () => {
    campaigns.startSending.mockRejectedValue(new BadRequestException());

    await announcer.announcePublishedBlogs();

    expect(prisma.newsletterCampaign.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { status: 'CANCELLED', completedAt: expect.any(Date) },
    });
  });

  it('keeps going after one post fails', async () => {
    prisma.blog.findMany.mockResolvedValue([blog, { ...blog, id: 'b2' }]);
    prisma.newsletterCampaign.create
      .mockRejectedValueOnce(new Error('db'))
      .mockResolvedValueOnce({ id: 'c2' });

    await expect(announcer.announcePublishedBlogs()).resolves.toBeUndefined();

    expect(campaigns.startSending).toHaveBeenCalledWith('c2', 'DRAFT');
  });

  it('gives the post back if its campaign could not be created, so it is retried', async () => {
    prisma.newsletterCampaign.create.mockRejectedValue(new Error('db blip'));

    await announcer.announcePublishedBlogs();

    const claim = prisma.blog.updateMany.mock.calls[0][0];
    const release = prisma.blog.updateMany.mock.calls[1][0];
    expect(release).toEqual({
      where: {
        id: 'b1',
        subscribersNotifiedAt: claim.data.subscribersNotifiedAt,
      },
      data: { subscribersNotifiedAt: null },
    });
    expect(campaigns.startSending).not.toHaveBeenCalled();
  });
});
