import { expect, test } from 'bun:test';
import { dailyOwnCap } from '../../brain/budget';

test('only an absent daily token limit is uncapped', () => {
  expect(dailyOwnCap(undefined)).toBeNull();
  for (const n of [0, 1, 2000000, Number.MAX_SAFE_INTEGER]) expect(dailyOwnCap(String(n))).toBe(n);
  for (const bad of ['', ' ', '-1', '1.5', 'Infinity', 'NaN', '1e9', '0x10', 'oops', '9007199254740992']) {
    expect(() => dailyOwnCap(bad)).toThrow('TENERAL_OWN_TOKENS_DAY');
  }
});
