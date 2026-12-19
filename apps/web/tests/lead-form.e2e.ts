import { test, expect, type Page } from '@playwright/test';
import { createChallenge, verifySolution } from 'altcha-lib/v1';

const SELLF = 'https://sellf.techskills.academy';
const HMAC = 'test-hmac-key';
const NONCE = 'a'.repeat(64);
const EMAIL = 'someone@example.com';

// Shape of GET /api/products/captions-basic-styles/playerstack on the live store.
const consent = {
  pl: { required: false, version: 'takeos-1:pl', text: 'Chcę dostawać maile o TakeOS.' },
  en: { required: false, version: 'takeos-1:en', text: 'Send me emails about TakeOS.' },
};

async function openForm(page: Page, path: string, submitStatus = 200) {
  const sent: Record<string, unknown>[] = [];
  await page.route(`${SELLF}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/products/captions-basic-styles/playerstack') {
      return route.fulfill({ json: { marketingConsent: consent } });
    }
    if (url.pathname === '/api/leads/challenge') {
      const altcha = await createChallenge({ hmacKey: HMAC, maxNumber: 500 });
      return route.fulfill({ json: { altcha, nonce: NONCE } });
    }
    if (url.pathname === '/api/leads/submit') {
      sent.push({ ...route.request().postDataJSON(), locale: url.searchParams.get('locale') });
      return route.fulfill({ status: submitStatus, json: { status: 'check_email' } });
    }
    return route.abort();
  });
  await page.goto(path);
  await page.setInputFiles('#file-input', 'public/test/tiny.mp4');
  await page.click('#lead-open-btn');
  await expect(page.locator('#lead-dialog')).toBeVisible();
  await expect(page.locator('#lead-consent')).toBeVisible();
  return sent;
}

async function submit(page: Page) {
  await page.fill('#lead-email', EMAIL);
  await page.click('#lead-submit');
}

for (const [path, locale, success] of [
  ['/', 'en', 'Check your email'],
  ['/pl', 'pl', 'Sprawdź pocztę'],
] as const) {
  test(`${locale}: consent starts unchecked and the request goes out without it`, async ({ page }) => {
    const sent = await openForm(page, path);
    await expect(page.locator('#lead-consent')).not.toBeChecked();
    await expect(page.getByLabel(consent[locale].text)).toBeVisible();
    await submit(page);
    await expect(page.locator('#lead-status')).toContainText(success);

    expect(sent).toHaveLength(1);
    const { altcha, ...body } = sent[0];
    expect(body).toEqual({
      email: EMAIL,
      src: expect.stringContaining(path),
      product: 'captions-basic-styles',
      nonce: NONCE,
      marketingConsent: false,
      locale,
    });
    expect(await verifySolution(altcha as string, HMAC)).toBe(true);
  });

  test(`${locale}: ticked consent carries the version and wording from the store`, async ({ page }) => {
    const sent = await openForm(page, path);
    await page.check('#lead-consent');
    await submit(page);
    await expect(page.locator('#lead-status')).toContainText(success);
    expect(sent[0]).toMatchObject({
      marketingConsent: true,
      consentVersion: `takeos-1:${locale}`,
      consentText: consent[locale].text,
    });
  });
}

for (const [status, message] of [
  [429, 'Too many attempts'],
  [400, 'Something went wrong'],
] as const) {
  test(`a ${status} response shows a message and allows another try`, async ({ page }) => {
    await openForm(page, '/', status);
    await submit(page);
    await expect(page.locator('#lead-status')).toContainText(message);
    await expect(page.locator('#lead-submit')).toBeEnabled();
  });
}

test('an invalid address is not sent', async ({ page }) => {
  const sent = await openForm(page, '/');
  await page.fill('#lead-email', 'nope');
  await page.click('#lead-submit');
  await expect(page.locator('#lead-email:invalid')).toBeVisible();
  expect(sent).toHaveLength(0);
});
