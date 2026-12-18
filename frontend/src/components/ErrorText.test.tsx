/**
 * Error wording is translated by CODE, not by trusting the server's English.
 *
 * The API answers with `{ error: 'INSUFFICIENT_STOCK', message: 'Another
 * volunteer claimed those items first.' }`. The code is the stable part; the
 * message is English prose. A Hindi reader must see Hindi here.
 */

import { describe, expect, it, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ErrorText, errorMessageOf } from './ErrorText.jsx';
import { ApiError } from '../api/client.js';
import i18n from '../i18n/index.js';

describe('ErrorText', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('uses the translation for a known error code', () => {
    const err = new ApiError(
      'Another volunteer claimed those items first.',
      409,
      'INSUFFICIENT_STOCK',
    );
    expect(errorMessageOf(err)).toBe('Another volunteer claimed those items first.');
  });

  it('answers in Hindi when the language is Hindi', async () => {
    await i18n.changeLanguage('hi');
    const err = new ApiError(
      'Another volunteer claimed those items first.',
      409,
      'INSUFFICIENT_STOCK',
    );

    expect(errorMessageOf(err)).toBe('वे सामान किसी और स्वयंसेवक ने पहले ले लिए।');
  });

  it('falls back to the server message for a code it does not know', () => {
    const err = new ApiError('The flux capacitor is flat.', 500, 'FLUX_CAPACITOR');
    expect(errorMessageOf(err)).toBe('The flux capacitor is flat.');
  });

  it('names the network when there was no response at all', () => {
    const err = new ApiError('Could not reach the API at http://api.test. Is the backend running?');
    expect(errorMessageOf(err)).toContain('Could not reach the server');
  });

  it('offers a retry for a server fault but never for a lost race', () => {
    const { rerender } = render(
      <ErrorText error={new ApiError('Boom', 500, 'INTERNAL')} onRetry={() => {}} />,
    );
    expect(screen.getByRole('button', { name: /Try again/i })).toBeInTheDocument();

    rerender(
      <ErrorText error={new ApiError('Taken', 409, 'INSUFFICIENT_STOCK')} onRetry={() => {}} />,
    );
    // A 409 is a definitive answer: retrying it would be a lie.
    expect(screen.queryByRole('button', { name: /Try again/i })).not.toBeInTheDocument();
  });

  it('offers no retry for any 4xx, because the same request cannot succeed', () => {
    // The two a judge actually hit: an admin on a volunteer-only route, and a
    // request the server could not read an org from.
    for (const err of [
      new ApiError('This account cannot do that.', 403, 'FORBIDDEN'),
      new ApiError('centreId is required for this account.', 400, 'INVALID_INPUT'),
      new ApiError('No such request.', 404, 'REQUEST_NOT_FOUND'),
    ]) {
      const { unmount } = render(<ErrorText error={err} onRetry={() => {}} />);
      expect(screen.queryByRole('button', { name: /Try again/i })).not.toBeInTheDocument();
      unmount();
    }
  });

  it('offers a retry when the server was never reached', () => {
    render(<ErrorText error={new ApiError('Could not reach the API.')} onRetry={() => {}} />);
    expect(screen.getByRole('button', { name: /Try again/i })).toBeInTheDocument();
  });
});
