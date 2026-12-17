import { ExecutionContext } from '@nestjs/common';
import { TurnstileGuard } from '../common/turnstile/turnstile.guard';
import { GuestTurnstileGuard } from './guest-turnstile.guard';

describe('GuestTurnstileGuard', () => {
  const delegate = { canActivate: jest.fn() };
  let guard: GuestTurnstileGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    delegate.canActivate.mockResolvedValue(true);
    guard = new GuestTurnstileGuard(delegate as unknown as TurnstileGuard);
  });

  function contextWith(user?: { sub: string }): ExecutionContext {
    return {
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as ExecutionContext;
  }

  it('delegates a guest request to the Turnstile guard', async () => {
    const context = contextWith();

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(delegate.canActivate).toHaveBeenCalledTimes(1);
    expect(delegate.canActivate).toHaveBeenCalledWith(context);
  });

  it('bypasses Turnstile for an authenticated member', async () => {
    await expect(
      guard.canActivate(contextWith({ sub: 'member-1' })),
    ).resolves.toBe(true);
    expect(delegate.canActivate).not.toHaveBeenCalled();
  });
});
