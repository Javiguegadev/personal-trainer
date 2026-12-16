import { describe, expect, it } from 'vitest';
import { parseProReviewCommand, PRO_REVIEW_FROM } from './pro-review-command';

describe('pro:review arguments (spec 022 AC2)', () => {
  it('lists without arguments', () => {
    expect(parseProReviewCommand(['list'])).toEqual({ action: 'list' });
    expect(parseProReviewCommand(['list', 'ana@example.com'])).toHaveProperty('error');
  });

  it('approves one email in lower case', () => {
    expect(parseProReviewCommand(['approve', ' Ana@Example.com '])).toEqual({
      action: 'approve',
      email: 'ana@example.com',
    });
    expect(parseProReviewCommand(['approve', 'ana@example.com', 'x'])).toHaveProperty('error');
  });

  it('rejects with a reason, which is required', () => {
    expect(
      parseProReviewCommand(['reject', 'ana@example.com', 'No', 'figuras', 'en', 'el', 'registro']),
    ).toEqual({ action: 'reject', email: 'ana@example.com', reason: 'No figuras en el registro' });
    expect(parseProReviewCommand(['reject', 'ana@example.com'])).toHaveProperty('error');
  });

  it('suspends with an optional reason', () => {
    expect(parseProReviewCommand(['suspend', 'ana@example.com'])).toEqual({
      action: 'suspend',
      email: 'ana@example.com',
      reason: null,
    });
    expect(parseProReviewCommand(['suspend', 'ana@example.com', 'Denuncia'])).toEqual({
      action: 'suspend',
      email: 'ana@example.com',
      reason: 'Denuncia',
    });
  });

  it('refuses a wrong command, a wrong email and a long reason', () => {
    expect(parseProReviewCommand([])).toHaveProperty('error');
    expect(parseProReviewCommand(['accept', 'ana@example.com'])).toHaveProperty('error');
    expect(parseProReviewCommand(['approve', 'ana'])).toHaveProperty('error');
    expect(parseProReviewCommand(['reject', 'ana@example.com', 'x'.repeat(501)])).toHaveProperty(
      'error',
    );
  });

  it('never approves a rejected request: the professional sends a new one', () => {
    expect(PRO_REVIEW_FROM.approve).not.toContain('rejected');
    expect(PRO_REVIEW_FROM.reject).toEqual(['pending']);
  });
});
