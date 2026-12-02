import { Test, TestingModule } from '@nestjs/testing';
import { PERMISSIONS_KEY } from '../auth/decorators/permissions.decorator';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';

describe('JobsController', () => {
  let controller: JobsController;
  let jobsService: Record<string, jest.Mock>;

  const user = { id: 'hr-id' } as AuthenticatedUser;

  beforeEach(async () => {
    jobsService = {
      create: jest.fn(),
      findAll: jest.fn(),
      findPublished: jest.fn(),
      findBySlug: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      remove: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [JobsController],
      providers: [{ provide: JobsService, useValue: jobsService }],
    }).compile();

    controller = module.get(JobsController);
  });

  it('delegates create with the current user', () => {
    const dto = { title: 'x' } as never;
    void controller.create(dto, user);
    expect(jobsService.create).toHaveBeenCalledWith(dto, user);
  });

  it('returns an empty object after delete', async () => {
    await expect(controller.remove('id')).resolves.toEqual({});
    expect(jobsService.remove).toHaveBeenCalledWith('id');
  });

  describe('access rules', () => {
    const proto = JobsController.prototype as unknown as Record<
      string,
      () => void
    >;
    const requiredPermissions = (handler: string) =>
      Reflect.getMetadata(PERMISSIONS_KEY, proto[handler]) as
        string[] | undefined;
    const isPublic = (handler: string) =>
      Reflect.getMetadata(IS_PUBLIC_KEY, proto[handler]) === true;

    it.each([
      ['create', 'jobs:create'],
      ['findAll', 'jobs:read'],
      ['findOne', 'jobs:read'],
      ['update', 'jobs:update'],
      ['remove', 'jobs:delete'],
    ])('%s requires %s and nothing from the blogs family', (handler, perm) => {
      expect(requiredPermissions(handler)).toEqual([perm]);
      expect(isPublic(handler)).toBe(false);
    });

    it.each(['findPublished', 'findBySlug'])(
      '%s is public and needs no permission',
      (handler) => {
        expect(isPublic(handler)).toBe(true);
        expect(requiredPermissions(handler)).toBeUndefined();
      },
    );
  });
});
