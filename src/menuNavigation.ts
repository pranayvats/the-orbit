import type { MenuNavigationInput } from './game/types';

const selector = 'button:not(:disabled):not([data-native-only]), select:not(:disabled), [data-menu-item]';

export function navigateMenu(
  scope: HTMLElement,
  nav: MenuNavigationInput,
  changeVolume: (amount: number) => void,
) {
  if (!Object.values(nav).some(Boolean)) return false;
  if (nav.back) {
    scope.querySelector<HTMLButtonElement>('[data-menu-back]')?.click();
    return true;
  }

  const items = [...scope.querySelectorAll<HTMLElement>(selector)].filter((item) => item.getClientRects().length);
  const active = items.findIndex((item) => item === document.activeElement);
  if (active < 0) {
    (scope.querySelector<HTMLElement>('[data-menu-default]') ?? items[0])?.focus();
    return true;
  }
  const current = items[active];
  if (nav.confirm) {
    if (current instanceof HTMLSelectElement) {
      cycleSelect(current, 1);
    } else {
      current.click();
      if (!current.isConnected || current.matches(':disabled')) {
        if (scope.isConnected) scope.querySelector<HTMLElement>('[data-menu-default]')?.focus();
      }
    }
    return true;
  }

  const horizontal = Number(nav.right) - Number(nav.left);
  if (horizontal && current.hasAttribute('data-menu-volume')) {
    changeVolume(horizontal * 5);
    return true;
  }
  if (horizontal && current instanceof HTMLSelectElement) {
    cycleSelect(current, horizontal);
    return true;
  }

  const vertical = Number(nav.down || nav.nextTab) - Number(nav.up || nav.previousTab);
  const currentBox = current.getBoundingClientRect();
  let target: HTMLElement | undefined;
  let best = Infinity;
  for (const item of items) {
    const box = item.getBoundingClientRect();
    const x = (box.left + box.right - currentBox.left - currentBox.right) / 2;
    const y = (box.top + box.bottom - currentBox.top - currentBox.bottom) / 2;
    const forward = horizontal ? x * horizontal : y * vertical;
    const lateral = Math.abs(horizontal ? y : x);
    if (forward < 4) continue;
    const distance = forward + lateral * 2.5;
    if (distance < best) {
      best = distance;
      target = item;
    }
  }
  (target ?? items[(active + (horizontal || vertical) + items.length) % items.length])?.focus();
  return true;
}

function cycleSelect(select: HTMLSelectElement, direction: number) {
  const count = select.options.length;
  let index = select.selectedIndex;
  for (let step = 0; step < count; step++) {
    index = (index + direction + count) % count;
    if (!select.options[index].disabled) break;
  }
  select.selectedIndex = index;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}
