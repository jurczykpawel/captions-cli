/**
 * Free basic styles: our own lead form on top of the store's lead API. The store
 * mails a confirmation link and then the license token. Marketing consent is
 * optional, and its wording and version always come from the store.
 */
import { solveChallenge } from 'altcha-lib/v1';
import type { Dict, Locale } from '../i18n';

const API = 'https://sellf.techskills.academy/api';
const PRODUCT = 'captions-basic-styles';

interface Consent {
  version: string;
  text: string;
}

export function initLeadForm(locale: Locale, t: Dict['email']) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const dialog = $<HTMLDialogElement>('lead-dialog');
  const form = $<HTMLFormElement>('lead-form');
  const email = $<HTMLInputElement>('lead-email');
  const checkbox = $<HTMLInputElement>('lead-consent');
  const button = $<HTMLButtonElement>('lead-submit');
  const status = $('lead-status');
  let consent: Consent | null = null;

  async function loadConsent() {
    if (consent) return;
    try {
      const res = await fetch(`${API}/products/${PRODUCT}/playerstack?locale=${locale}`);
      if (!res.ok) return;
      consent = ((await res.json()) as { marketingConsent: Record<Locale, Consent> }).marketingConsent[locale];
      $('lead-consent-text').textContent = consent.text;
      $('lead-consent-row').hidden = false;
    } catch {
      /* no wording, no checkbox: the styles can still be requested */
    }
  }

  /** Each attempt needs a fresh challenge: the store accepts a nonce once. */
  async function send(): Promise<number> {
    const challengeRes = await fetch(`${API}/leads/challenge?product=${PRODUCT}`);
    if (!challengeRes.ok) return challengeRes.status;
    const { altcha, nonce } = await challengeRes.json();
    const { algorithm, challenge, salt, signature, maxnumber } = altcha;
    const solution = await solveChallenge(challenge, salt, algorithm, maxnumber).promise;
    if (!solution) return 400;
    const agreed = checkbox.checked && consent;
    const res = await fetch(`${API}/leads/submit?product=${PRODUCT}&locale=${locale}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email.value.trim(),
        src: location.origin + location.pathname,
        product: PRODUCT,
        nonce,
        altcha: btoa(JSON.stringify({ algorithm, challenge, number: solution.number, salt, signature })),
        marketingConsent: Boolean(agreed),
        ...(agreed ? { consentVersion: agreed.version, consentText: agreed.text } : {}),
      }),
    });
    return res.status;
  }

  $('lead-open-btn').addEventListener('click', () => {
    form.hidden = false;
    status.textContent = '';
    dialog.showModal();
    void loadConsent();
  });
  $('lead-close').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    button.disabled = true;
    status.textContent = t.submitting;
    const code = await send().catch(() => 0);
    button.disabled = false;
    form.hidden = code === 200;
    status.textContent = code === 200 ? t.success : code === 429 ? t.rateLimit : t.error;
  });
}
