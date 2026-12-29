import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  (page as unknown as { __errors: string[] }).__errors = errors;
});

test.afterEach(async ({ page }) => {
  expect((page as unknown as { __errors: string[] }).__errors).toEqual([]);
});

test('overview explains itself and shows the fleet score', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /patient data at risk today/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /Fleet score: \d+\.\d out of 100/ })).toBeVisible();
  await page.getByRole('button', { name: 'Got it, hide this' }).click();
  await expect(page.getByRole('heading', { name: /patient data at risk today/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'What is this?' })).toBeVisible();
});

test('fleet grid opens a device and raises a ticket from it', async ({ page }) => {
  await page.goto('/fleet');
  const tiles = page.locator('.heat-tiles .tile');
  await expect(tiles.first()).toBeVisible();
  expect(await tiles.count()).toBeGreaterThan(170);
  await tiles.first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  const host = (await drawer.locator('#drawer-title').textContent()) ?? '';
  await expect(drawer.getByText('Recommended actions')).toBeVisible();
  await drawer.getByRole('button', { name: 'Create remediation ticket' }).click();
  await expect(page.getByRole('status')).toContainText(`for ${host}`);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await page
    .getByRole('link', { name: /Tickets/ })
    .first()
    .click();
  await expect(page.getByRole('button', { name: new RegExp(host) }).first()).toBeVisible();
});

test('filters and bulk ticket creation from the table view', async ({ page }) => {
  await page.goto('/fleet?rule=ENC-01');
  await page.getByRole('button', { name: 'Table' }).click();
  const rows = page.locator('tbody tr');
  const n = await rows.count();
  expect(n).toBeGreaterThan(3);
  await page.getByRole('checkbox', { name: 'Select all shown devices' }).check();
  await page.getByRole('button', { name: /Create remediation tickets for ENC-01/ }).click();
  // One suspended-BitLocker device already has an open ticket from the seed, so it is skipped.
  await expect(page.getByRole('status')).toContainText(`Created ${n - 1} tickets`);
});

test('rule page shows the playbook with real commands and copies them', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/rules/ENC-01');
  await expect(page.getByRole('heading', { name: /ENC-01 · Disk encryption on/i })).toBeVisible();
  await expect(page.getByText('HIPAA 164.312(a)(2)(iv)')).toBeVisible();
  await expect(page.getByText('manage-bde -on C: -RecoveryPassword -SkipHardwareTest')).toBeVisible();
  await page.getByRole('tab', { name: /macOS/ }).click();
  await expect(page.getByText('sudo fdesetup enable')).toBeVisible();
  await page.getByRole('button', { name: 'Copy' }).nth(1).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('sudo fdesetup enable');
});

test('exception policy is enforced before an exception is recorded', async ({ page }) => {
  await page.goto('/rules/FW-01');
  await page.getByRole('button', { name: 'Exception' }).first().click();
  await expect(page.getByRole('heading', { name: 'Request an exception' })).toBeVisible();
  await page
    .getByLabel('Business reason')
    .fill('Vendor imaging tool needs inbound SMB during migration week');
  await page.getByLabel('Compensating control').fill('Isolated bench VLAN for the week');
  await page.getByLabel('Approver').selectOption({ label: 'Dana Whitfield, IT Manager' });
  await page.getByLabel('Requested by').selectOption({ label: 'Dana Whitfield, IT Manager' });
  await page.getByRole('button', { name: 'Record approved exception' }).click();
  await expect(page.getByText(/segregation of duties/)).toBeVisible();
  await page.getByLabel('Requested by').selectOption({ label: 'Lena Park, Desktop Support Technician' });
  await page.getByRole('button', { name: 'Record approved exception' }).click();
  await expect(page.getByRole('status')).toContainText('approved for');
  await expect(page.getByRole('button', { name: /In force 5/ })).toBeVisible();
});

test('CSV import maps, validates, imports and shows drift', async ({ page }) => {
  await page.goto('/import');
  await page.getByRole('button', { name: 'Use the sample export' }).click();
  await expect(page.getByLabel('Hostname')).toHaveValue('0');
  await page.getByRole('button', { name: 'Validate rows' }).click();
  await expect(page.getByRole('button', { name: 'Errors 5' })).toBeVisible();
  await expect(page.getByText('Unknown site "Raleigh NC"', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: /^Import \d+ devices$/ }).click();
  await expect(page.getByText('Import complete')).toBeVisible();
  await page.getByRole('link', { name: 'See what drifted' }).click();
  await expect(page.getByText('CSV import').first()).toBeVisible();
  const newDevices = page.locator('.kpi', { hasText: 'New devices' }).locator('.kpi-value');
  await expect(newDevices).toHaveText('2');
});

test('a file upload with no data rows shows an error state', async ({ page }) => {
  await page.goto('/import');
  await page
    .getByTestId('csv-input')
    .setInputFiles({ name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.from('Device Name,OS\n') });
  await expect(page.getByRole('alert')).toContainText('no data rows');
});

test('baseline edits recompute the score and reset restores the demo', async ({ page }) => {
  await page.goto('/baseline');
  const score = page.locator('.kpi-value').first();
  const before = await score.textContent();
  await page.getByRole('checkbox', { name: /Enable OS-01/ }).uncheck({ force: true });
  await expect(score).not.toHaveText(before ?? '');
  await page.getByRole('button', { name: 'Restore defaults' }).click();
  await expect(score).toHaveText(before ?? '');
  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('button', { name: 'Click again to reset' }).click();
  await expect(page.getByRole('status')).toContainText('Demo data reset');
});

test('report is printable and mobile layout does not scroll sideways', async ({ page }) => {
  await page.goto('/report');
  await expect(page.getByRole('heading', { name: 'Endpoint compliance report' })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ['/', '/fleet', '/rules', '/trend', '/report']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(375);
  }
});

test('the preview server sends the production CSP and the app runs under it', async ({ page }) => {
  const res = await page.goto('/');
  expect(res?.headers()['content-security-policy']).toContain("script-src 'self'");
  expect(res?.headers()['x-frame-options']).toBe('DENY');
  await expect(page.getByRole('img', { name: /Fleet score: / })).toBeVisible();
});

test('built HTML has no inline scripts, so the strict CSP holds', () => {
  const html = readFileSync('dist/index.html', 'utf8');
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)];
  expect(inline).toEqual([]);
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
    headers: { headers: { key: string; value: string }[] }[];
  };
  const csp = vercel.headers[0]?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toContain('unsafe-inline');
  expect(csp).toContain("frame-ancestors 'none'");
});
