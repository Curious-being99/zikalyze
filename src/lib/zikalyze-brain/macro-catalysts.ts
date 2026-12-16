import { MacroCatalyst } from './types';

/**
 * No economic-calendar provider is configured. Never manufacture FOMC/CPI
 * dates or consensus expectations. Empty means unavailable, not "no events".
 */
export function getUpcomingMacroCatalysts(): MacroCatalyst[] {
  return [];
}

export function getQuickMacroFlag(): string {
  return '';
}
