import { BadRequestException } from '@nestjs/common';

const MAX_MEET_LINK_LENGTH = 2000;

/**
 * Normaliza e valida o link de videochamada de mentoria.
 * Exige HTTPS sem credenciais, sem espaços internos e com no máximo 2000 caracteres.
 */
export function normalizeMentorshipMeetLink(value: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException('Informe um link HTTPS válido para a sessão.');
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException('Informe um link HTTPS válido para a sessão.');
  }
  if (trimmed.length > MAX_MEET_LINK_LENGTH) {
    throw new BadRequestException('O link da sessão deve ter no máximo 2000 caracteres.');
  }
  if (/\s/.test(trimmed)) {
    throw new BadRequestException('O link da sessão não pode conter espaços ou quebras de linha.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException('Informe um link HTTPS válido para a sessão.');
  }

  if (parsed.protocol !== 'https:') {
    throw new BadRequestException('O link da sessão deve usar HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new BadRequestException('O link da sessão não pode conter usuário ou senha.');
  }
  if (!parsed.hostname) {
    throw new BadRequestException('Informe um link HTTPS válido para a sessão.');
  }

  const normalized = parsed.toString();
  if (normalized.length > MAX_MEET_LINK_LENGTH) {
    throw new BadRequestException('O link da sessão deve ter no máximo 2000 caracteres.');
  }
  return normalized;
}
