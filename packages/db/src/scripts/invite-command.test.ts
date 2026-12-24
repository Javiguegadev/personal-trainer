import { describe, expect, it } from 'vitest';
import { parseInviteCommand } from './invite-command';

describe('beta:invite arguments (spec 018 AC9)', () => {
  it('adds an email in lower case, with an optional note', () => {
    expect(parseInviteCommand(['add', 'Ana@Example.com'])).toEqual({
      action: 'add',
      email: 'ana@example.com',
      note: null,
    });
    expect(parseInviteCommand(['add', 'ana@example.com', 'gym', 'friend'])).toEqual({
      action: 'add',
      email: 'ana@example.com',
      note: 'gym friend',
    });
  });

  it('removes one email and lists without arguments', () => {
    expect(parseInviteCommand(['remove', ' ANA@example.com '])).toEqual({
      action: 'remove',
      email: 'ana@example.com',
    });
    expect(parseInviteCommand(['list'])).toEqual({ action: 'list' });
  });

  it('marks and unmarks a lab account (spec 028 AC11)', () => {
    expect(parseInviteCommand(['lab', 'Ana@Example.com'])).toEqual({
      action: 'lab',
      email: 'ana@example.com',
    });
    expect(parseInviteCommand(['unlab', 'ana@example.com'])).toEqual({
      action: 'unlab',
      email: 'ana@example.com',
    });
    expect(parseInviteCommand(['lab', 'ana@example.com', 'x'])).toHaveProperty('error');
    expect(parseInviteCommand(['lab', 'ana'])).toHaveProperty('error');
  });

  it('refuses a wrong command, a wrong email, extra arguments and a long note', () => {
    expect(parseInviteCommand([])).toHaveProperty('error');
    expect(parseInviteCommand(['invite', 'ana@example.com'])).toHaveProperty('error');
    expect(parseInviteCommand(['add', 'ana'])).toHaveProperty('error');
    expect(parseInviteCommand(['remove', 'ana@example.com', 'x'])).toHaveProperty('error');
    expect(parseInviteCommand(['list', 'ana@example.com'])).toHaveProperty('error');
    expect(parseInviteCommand(['add', 'ana@example.com', 'x'.repeat(201)])).toHaveProperty('error');
  });
});
