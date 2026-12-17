import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { TurnstileGuard } from '../common/turnstile/turnstile.guard';

@Injectable()
export class GuestTurnstileGuard implements CanActivate {
  constructor(private readonly turnstile: TurnstileGuard) {}

  canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{ user?: unknown }>();
    if (request.user) return Promise.resolve(true);
    return this.turnstile.canActivate(context);
  }
}
