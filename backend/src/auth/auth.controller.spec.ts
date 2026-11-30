import { AuthController } from './auth.controller';
import type { JwtPayload } from './jwt.strategy';

describe('AuthController — GET /auth/me com permissões atuais', () => {
  const COOKIE_NAME = 'codaqui_token';

  // JWT "antigo": roles que já não refletem o estado atual do membro.
  const stalePayload: JwtPayload = {
    sub: 'member-1',
    githubId: '123',
    handle: 'octo',
    name: 'Octo Cat',
    email: 'octo@example.test',
    avatarUrl: 'https://avatars.example.test/octo',
    roles: ['admin', 'diretor'],
  };

  const currentMember = {
    id: 'member-1',
    githubId: '123',
    githubHandle: 'octo',
    name: 'Octo Cat',
    email: 'octo@example.test',
    avatarUrl: 'https://avatars.example.test/octo',
    roles: ['membro'],
    isActive: true,
    // Campos internos que NUNCA podem aparecer na resposta pública:
    githubAccessToken: 'gho_secret',
    secondaryEmails: ['octo@private.example.test'],
    marketingEmailOptIn: true,
    eventCommsOptIn: false,
    profileVisibility: { email: false },
  };

  let jwtService: { verify: jest.Mock; sign: jest.Mock };
  let membersService: { findMe: jest.Mock };
  let controller: AuthController;

  const requestWithCookie = (token?: string) =>
    ({
      cookies: token ? { [COOKIE_NAME]: token } : {},
    }) as never;

  const responseStub = () => {
    const res: {
      status: jest.Mock;
      json: jest.Mock;
      [key: string]: unknown;
    } = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);
    res.json.mockReturnValue(res);
    return res;
  };

  beforeEach(() => {
    jwtService = { verify: jest.fn(), sign: jest.fn() };
    membersService = { findMe: jest.fn() };
    controller = new AuthController(
      jwtService as never,
      membersService as never,
    );
  });

  it('projects the current member data instead of the stale JWT roles', async () => {
    jwtService.verify.mockReturnValue(stalePayload);
    membersService.findMe.mockResolvedValue(currentMember);
    const res = responseStub();

    await controller.getMe(requestWithCookie('token'), res as never);

    expect(membersService.findMe).toHaveBeenCalledWith('member-1');
    expect(res.json).toHaveBeenCalledWith({
      sub: 'member-1',
      githubId: '123',
      handle: 'octo',
      name: 'Octo Cat',
      email: 'octo@example.test',
      avatarUrl: 'https://avatars.example.test/octo',
      roles: ['membro'],
    });
  });

  it('never leaks internal member fields in the public shape', async () => {
    jwtService.verify.mockReturnValue(stalePayload);
    membersService.findMe.mockResolvedValue(currentMember);
    const res = responseStub();

    await controller.getMe(requestWithCookie('token'), res as never);

    const body = res.json.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
      [
        'avatarUrl',
        'email',
        'githubId',
        'handle',
        'name',
        'roles',
        'sub',
      ].sort(),
    );
    expect(body).not.toHaveProperty('githubAccessToken');
    expect(body).not.toHaveProperty('secondaryEmails');
    expect(body).not.toHaveProperty('marketingEmailOptIn');
    expect(body).not.toHaveProperty('profileVisibility');
  });

  it('returns 401 when the session cookie is missing', async () => {
    const res = responseStub();

    await controller.getMe(requestWithCookie(), res as never);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(membersService.findMe).not.toHaveBeenCalled();
  });

  it('returns 401 for an invalid token without querying the member', async () => {
    jwtService.verify.mockImplementation(() => {
      throw new Error('jwt expired');
    });
    const res = responseStub();

    await controller.getMe(requestWithCookie('token'), res as never);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(membersService.findMe).not.toHaveBeenCalled();
  });

  it('returns 401 when the member was deactivated or removed', async () => {
    jwtService.verify.mockReturnValue(stalePayload);
    membersService.findMe.mockResolvedValue(null);
    const res = responseStub();

    await controller.getMe(requestWithCookie('token'), res as never);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      message: 'Usuário inativo ou não encontrado.',
    });
  });
});
