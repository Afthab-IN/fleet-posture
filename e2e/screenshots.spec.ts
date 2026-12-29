import { test } from '@playwright/test';

// Writes the README screenshots. Run with `pnpm screenshots`.
const out = (name: string) => `docs/screenshots/${name}.png`;

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('overview', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('img', { name: /Fleet score: / }).waitFor();
  await page.screenshot({ path: out('overview') });
});

test('fleet grid with device drawer', async ({ page }) => {
  await page.goto('/fleet');
  await page.locator('.heat-tiles .tile').first().click();
  await page.getByRole('dialog').getByText('Recommended actions').waitFor();
  await page.screenshot({ path: out('fleet-drawer') });
});

test('rule failures and playbook', async ({ page }) => {
  await page.goto('/rules/ENC-01');
  await page.getByText('manage-bde -on C: -RecoveryPassword -SkipHardwareTest').waitFor();
  await page.getByRole('heading', { name: 'Remediation playbook' }).evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70);
  });
  await page.screenshot({ path: out('rule-playbook') });
});

test('trend and drift', async ({ page }) => {
  await page.goto('/trend');
  await page.getByText('Compare snapshots').waitFor();
  await page.getByRole('button', { name: '4 weeks' }).click();
  await page.screenshot({ path: out('trend-drift') });
});
