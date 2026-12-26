import type { Ruleset } from '@bawang-dalu/core-sim';

export function isV3Ruleset(ruleset: Ruleset | undefined): boolean {
  return ruleset === 'v3-p1' || ruleset === 'v3-p2';
}
