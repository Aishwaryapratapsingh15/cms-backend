import {
  ExecutionContext,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { BounceWebhookGuard } from './bounce-webhook.guard';

function guardWith(secret: string | undefined) {
  return new BounceWebhookGuard({ get: () => secret } as never);
}

function contextWith(header: string | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ header: () => header }),
    }),
  } as unknown as ExecutionContext;
}

describe('BounceWebhookGuard', () => {
  it('is disabled (404) when no secret is configured', () => {
    expect(() => guardWith(undefined).canActivate(contextWith('x'))).toThrow(
      NotFoundException,
    );
    expect(() => guardWith('  ').canActivate(contextWith('x'))).toThrow(
      NotFoundException,
    );
  });

  it('lets the correct secret through', () => {
    expect(guardWith('s3cret').canActivate(contextWith('s3cret'))).toBe(true);
  });

  it('rejects a missing or wrong secret, whatever its length', () => {
    for (const header of [undefined, '', 'nope', 's3cret-and-more']) {
      expect(() =>
        guardWith('s3cret').canActivate(contextWith(header)),
      ).toThrow(UnauthorizedException);
    }
  });
});
