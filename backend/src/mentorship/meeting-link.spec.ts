import { BadRequestException } from '@nestjs/common';
import { normalizeMentorshipMeetLink } from './meeting-link';

describe('normalizeMentorshipMeetLink', () => {
  it('accepts valid HTTPS links, trims surrounding whitespace, and normalizes host', () => {
    expect(
      normalizeMentorshipMeetLink('  https://MEET.Example.Test/sala-abc?authuser=0  '),
    ).toBe('https://meet.example.test/sala-abc?authuser=0');
  });

  it('normalizes bare HTTPS origin with trailing slash', () => {
    expect(normalizeMentorshipMeetLink('https://meet.example.test')).toBe(
      'https://meet.example.test/',
    );
  });

  it.each([
    ['empty string', ''],
    ['whitespace only', '   \t\n  '],
    ['http protocol', 'http://meet.example.test/sala'],
    ['javascript protocol', 'javascript:alert(1)'],
    ['ftp protocol', 'ftp://meet.example.test/sala'],
    ['malformed string', 'not-a-url'],
    ['embedded space', 'https://meet.example.test/sala com espaco'],
    ['embedded newline', 'https://meet.example.test/sala\nLOCATION:evil'],
    ['embedded crlf', 'https://meet.example.test/sala\r\nSUMMARY:evil'],
    ['credentials (user and pass)', 'https://user:pass@meet.example.test/sala'],
    ['credentials (user only)', 'https://user@meet.example.test/sala'],
    ['over 2000 characters', `https://meet.example.test/${'a'.repeat(2000)}`],
  ])('rejects %s', (_label, input) => {
    expect(() => normalizeMentorshipMeetLink(input)).toThrow(BadRequestException);
  });

  it('rejects non-string values at runtime', () => {
    expect(() => normalizeMentorshipMeetLink(null as unknown as string)).toThrow(
      BadRequestException,
    );
  });
});
