import { describe, it, expect } from 'vitest';
import { classifyKind } from './classify';

describe('classifyKind', () => {
  it('classifies a positive amount as income', () => {
    expect(classifyKind(1200)).toBe('income');
  });

  it('classifies a negative amount as expense', () => {
    expect(classifyKind(-42.5)).toBe('expense');
  });

  it('does NOT auto-classify bank transfers/standing orders — they fall back to sign', () => {
    // The bank's TRANSFER/STANDING ORDER type is ignored: a standing order paying
    // rent is a real expense, and money moved in is income. The user marks the
    // genuine account-to-account / credit-card transfers manually.
    expect(classifyKind(-500)).toBe('expense');
    expect(classifyKind(500)).toBe('income');
  });

  it('treats a zero amount as expense (needs allocation review)', () => {
    expect(classifyKind(0)).toBe('expense');
  });
});
