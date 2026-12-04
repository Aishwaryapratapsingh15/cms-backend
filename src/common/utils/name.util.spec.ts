import { normalizeTagName } from './name.util';

describe('normalizeTagName', () => {
  it.each([
    ['AI Agents,', 'AI Agents'],
    ['  ,AI  Agents ; ', 'AI Agents'],
    ['Document Search,,', 'Document Search'],
    ['CI/CD', 'CI/CD'],
    [',', ''],
  ])('%j -> %j', (input, expected) => {
    expect(normalizeTagName(input)).toBe(expected);
  });
});
