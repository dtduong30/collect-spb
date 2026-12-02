import { describe, expect, it, vi } from 'vitest';
import { isEditableKey, keyPath, pathIsEditable, dialogOpen } from '../lib/keyboard';

type MockTarget = { tagName?: string; className?: string; isContentEditable?: boolean };

describe('pathIsEditable', () => {
  it('returns true when path contains an INPUT', () => {
    expect(pathIsEditable([{ tagName: 'INPUT' }] as unknown as EventTarget[])).toBe(true);
  });

  it('returns true when path contains a TEXTAREA', () => {
    expect(pathIsEditable([{ tagName: 'TEXTAREA' }] as unknown as EventTarget[])).toBe(true);
  });

  it('returns true when path contains contenteditable', () => {
    expect(pathIsEditable([{ tagName: 'DIV', isContentEditable: true }] as unknown as EventTarget[])).toBe(true);
  });

  it('returns true when path contains a SAKUGA-INPUT element', () => {
    expect(pathIsEditable([{ tagName: 'SAKUGA-INPUT' }] as unknown as EventTarget[])).toBe(true);
  });

  it('returns false when path contains only a button', () => {
    expect(pathIsEditable([{ tagName: 'BUTTON' }] as unknown as EventTarget[])).toBe(false);
  });

  it('returns false when path contains only a div', () => {
    expect(pathIsEditable([{ tagName: 'DIV' }] as unknown as EventTarget[])).toBe(false);
  });
});

describe('keyPath', () => {
  it('returns composedPath when available', () => {
    const e = { key: 'a', composedPath: () => [{ tagName: 'INPUT' }, { tagName: 'DIV' }] } as any;
    expect(keyPath(e)).toEqual([{ tagName: 'INPUT' }, { tagName: 'DIV' }]);
  });

  it('walks up from target when composedPath not available', () => {
    const input = { tagName: 'INPUT' };
    const e = { key: 'a', target: input } as any;
    expect(keyPath(e)).toEqual([input]);
  });

  it('returns empty array when no target', () => {
    const e = { key: 'a' } as any;
    expect(keyPath(e)).toEqual([]);
  });
});

describe('isEditableKey', () => {
  it('returns true for input in composedPath', () => {
    const e = { key: 'a', composedPath: () => [{ tagName: 'INPUT' }, { tagName: 'DIV' }] } as any;
    expect(isEditableKey(e)).toBe(true);
  });

  it('returns true for textarea in composedPath', () => {
    const e = { key: 'a', composedPath: () => [{ tagName: 'TEXTAREA' }, { tagName: 'DIV' }] } as any;
    expect(isEditableKey(e)).toBe(true);
  });

  it('returns true for contenteditable in composedPath', () => {
    const e = { key: 'a', composedPath: () => [{ tagName: 'DIV', isContentEditable: true }, { tagName: 'DIV' }] } as any;
    expect(isEditableKey(e)).toBe(true);
  });

  it('returns true for SAKUGA-INPUT in composedPath (shadow DOM)', () => {
    const e = { key: 'a', composedPath: () => [{ tagName: 'SAKUGA-INPUT' }, { tagName: 'DIV' }] } as any;
    expect(isEditableKey(e)).toBe(true);
  });

  it('returns false for button in composedPath', () => {
    const e = { key: '1', composedPath: () => [{ tagName: 'BUTTON' }, { tagName: 'DIV' }] } as any;
    expect(isEditableKey(e)).toBe(false);
  });
});

describe('dialogOpen', () => {
  it('returns false when document is not defined (node env)', () => {
    // In node test env document is undefined; the guard returns false
    expect(dialogOpen()).toBe(false);
  });
});