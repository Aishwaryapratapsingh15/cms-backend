import { Test, TestingModule } from '@nestjs/testing';
import { NewsletterController } from './newsletter.controller';
import { ConfigService } from '@nestjs/config';
import { NewsletterService } from './newsletter.service';

describe('NewsletterController', () => {
  let controller: NewsletterController;
  let newsletterService: {
    subscribe: jest.Mock;
    confirm: jest.Mock;
    suppress: jest.Mock;
    unsubscribe: jest.Mock;
    findAll: jest.Mock;
    remove: jest.Mock;
  };

  beforeEach(async () => {
    newsletterService = {
      subscribe: jest.fn(),
      confirm: jest.fn(),
      suppress: jest.fn(),
      unsubscribe: jest.fn(),
      findAll: jest.fn(),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [NewsletterController],
      providers: [
        { provide: NewsletterService, useValue: newsletterService },
        // Needed by BounceWebhookGuard, which the controller applies.
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();

    controller = module.get<NewsletterController>(NewsletterController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('subscribe delegates to NewsletterService.subscribe', () => {
    const dto = { email: 'jane@example.com' };
    controller.subscribe(dto);

    expect(newsletterService.subscribe).toHaveBeenCalledWith(dto);
  });

  it('confirm delegates the token and returns an empty body', async () => {
    const result = await controller.confirm({ token: 'tok' });

    expect(newsletterService.confirm).toHaveBeenCalledWith('tok');
    expect(result).toEqual({});
  });

  it('bounceWebhook delegates the events', () => {
    const events = [{ email: 'gone@example.com', type: 'bounce' as const }];
    controller.bounceWebhook({ events });

    expect(newsletterService.suppress).toHaveBeenCalledWith(events);
  });

  it('unsubscribe delegates the token and returns an empty body', async () => {
    const result = await controller.unsubscribe({ token: 'tok' });

    expect(newsletterService.unsubscribe).toHaveBeenCalledWith('tok');
    expect(result).toEqual({});
  });

  it('findAll delegates the query', () => {
    const query = { page: 1, limit: 10 } as never;
    controller.findAll(query);

    expect(newsletterService.findAll).toHaveBeenCalledWith(query);
  });

  it('remove delegates the id and returns an empty body', async () => {
    const result = await controller.remove('sub-id');

    expect(newsletterService.remove).toHaveBeenCalledWith('sub-id');
    expect(result).toEqual({});
  });
});
