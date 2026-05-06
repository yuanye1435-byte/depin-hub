import { Address } from '@ton/core';

export function normalizeTonAddress(address: string): string {
  const parsed = Address.parse(address.trim());
  return parsed.toString({
    urlSafe: true,
    bounceable: false,
    testOnly: false,
  });
}
