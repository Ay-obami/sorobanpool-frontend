import { expect, test } from '@playwright/test';

/**
 * Tap-target check (issue #16).
 *
 * Every visible interactive element on the core screens must be at least 48px
 * in both dimensions at a 360px phone width. Elements that are visually hidden
 * (for example a radio input inside a styled label, 1px or smaller) are skipped:
 * the label that wraps them is the tap target. A genuinely inline text link can
 * opt out with `data-tap-exempt`; each use should be justified in the design
 * system doc.
 */

const MIN_TAP_PX = 48;
const SCREENS = ['/', '/explore', '/onboarding', '/supplier'] as const;
const INTERACTIVE_SELECTOR = [
  'a[href]',
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
].join(', ');

test.use({ viewport: { width: 360, height: 800 }, hasTouch: false, isMobile: false });

for (const path of SCREENS) {
  test(`@smoke interactive elements are at least ${MIN_TAP_PX}px at 360px on ${path}`, async ({
    page,
    context,
  }) => {
    await context.addCookies([{ name: 'locale', value: 'en', url: 'http://localhost:3101' }]);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
    await page.goto(path);
    await expect(page.getByRole('main')).toBeVisible();
    await page.waitForLoadState('networkidle');

    const undersized = await page.locator(INTERACTIVE_SELECTOR).evaluateAll((elements, min) => {
      return elements
        .filter((el) => el instanceof HTMLElement && !el.hasAttribute('data-tap-exempt'))
        .map((el) => {
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          const visible = style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
          const visuallyHidden = rect.width <= 1 || rect.height <= 1;
          return {
            tag: el.tagName.toLowerCase(),
            label: (el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 60),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            visible: visible && !visuallyHidden,
            tooSmall: rect.width < min || rect.height < min,
          };
        })
        .filter((item) => item.visible && item.tooSmall);
    }, MIN_TAP_PX);

    expect(undersized, `Tap targets under ${MIN_TAP_PX}px on ${path}`).toEqual([]);
  });
}
