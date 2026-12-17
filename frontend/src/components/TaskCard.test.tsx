/**
 * The claim card, in the four states the brief names: loading, success,
 * lost-race and error.
 *
 * The assertion running through all of them is AGENTS.md rule 1 - the UI never
 * fakes a claim success. So each test checks not only what is shown, but that
 * nothing claims to have happened before the server said it did.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TaskCard, type ClaimServerAnswer } from './TaskCard.jsx';
import { ApiError } from '../api/client.js';
import { makeTask } from '../test/fixtures.js';

/** What POST /claims answers with. */
const answer = (qty: number, replay = false): ClaimServerAnswer => ({ claim: { qty }, replay });

/** A promise this test controls, so the pending state can be inspected. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const conflict = (nextBest: unknown = null) =>
  new ApiError('Someone just claimed this bundle.', 409, 'REQUEST_FULL_OR_CANCELLED', {
    error: 'REQUEST_FULL_OR_CANCELLED',
    message: 'Someone just claimed this bundle.',
    nextBest,
  });

describe('TaskCard', () => {
  it('shows the bundle, the urgency with a label, and the cold note', () => {
    render(<TaskCard task={makeTask()} onClaim={vi.fn()} />);

    expect(screen.getByRole('heading', { name: /50 × Blanket needed/i })).toBeInTheDocument();
    // Icon AND label, never colour alone.
    expect(screen.getByText('Critical')).toBeInTheDocument();
    expect(screen.getByText('Cold area 4C')).toBeInTheDocument();
    expect(screen.getByText(/North Donation Centre/)).toBeInTheDocument();
    expect(screen.getByText(/4\.0 km away/)).toBeInTheDocument();
    expect(screen.getByText(/60 available there/)).toBeInTheDocument();
  });

  it('leaves the cold note out when the area is not cold', () => {
    const task = makeTask({
      breakdown: [{ factor: 'cold', points: 0, max: 20, reason: 'No cold alert, 19C' }],
    });
    render(<TaskCard task={task} onClaim={vi.fn()} />);

    expect(screen.queryByText(/No cold alert/)).not.toBeInTheDocument();
  });

  it('expands the per-factor breakdown the API sent', async () => {
    const user = userEvent.setup();
    render(<TaskCard task={makeTask()} onClaim={vi.fn()} />);

    const toggle = screen.getByRole('button', { name: /Why this match/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // Points and reasons come from the server, not from a client-side formula.
    expect(screen.getByRole('meter', { name: /Urgency: 40 of 40/ })).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: /Distance: 20 of 25/ })).toBeInTheDocument();
    expect(screen.getByText('Waiting 9 hours')).toBeInTheDocument();
  });

  /* ------------------------------------------------------------ loading */

  it('shows a spinner while the claim is in flight and claims nothing yet', async () => {
    const user = userEvent.setup();
    const pending = deferred<ClaimServerAnswer>();
    render(<TaskCard task={makeTask()} onClaim={() => pending.promise} />);

    await user.click(screen.getByRole('button', { name: /Claim 20 blankets/i }));

    const button = screen.getByRole('button', { name: /Claiming/i });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();
    // The crucial one: no success message before the server has answered.
    expect(screen.queryByText(/^Claimed:/)).not.toBeInTheDocument();

    pending.resolve(answer(20));
    await waitFor(() => {
      expect(screen.getByText(/Claimed: 20 blankets/i)).toBeInTheDocument();
    });
  });

  it('cannot be double-clicked into two claims', async () => {
    const user = userEvent.setup();
    const pending = deferred<ClaimServerAnswer>();
    const onClaim = vi.fn().mockReturnValue(pending.promise);
    render(<TaskCard task={makeTask()} onClaim={onClaim} />);

    const button = screen.getByRole('button', { name: /Claim 20 blankets/i });
    await user.click(button);
    await user.click(screen.getByRole('button', { name: /Claiming/i }));

    expect(onClaim).toHaveBeenCalledTimes(1);
    pending.resolve(answer(20));
  });

  /* ------------------------------------------------------------ success */

  it('reports the real result, with the quantity that was actually sent', async () => {
    const user = userEvent.setup();
    const onClaim = vi.fn().mockResolvedValue(answer(19));
    render(
      <TaskCard task={makeTask()} onClaim={onClaim} generateClaimId={() => 'fixed-claim-id'} />,
    );

    await user.click(screen.getByRole('button', { name: /One fewer blanket/i }));
    await user.click(screen.getByRole('button', { name: /Claim 19 blankets/i }));

    await waitFor(() => {
      expect(screen.getByText(/Claimed: 19 blankets/i)).toBeInTheDocument();
    });
    expect(onClaim).toHaveBeenCalledWith({
      claimId: 'fixed-claim-id',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 19,
    });
    expect(screen.getByText(/Collect from North Donation Centre/)).toBeInTheDocument();
  });

  it('shows the quantity the SERVER booked when the claim was a replay', async () => {
    /*
     * Regression for the reload-mid-claim gap. The volunteer asked for 20, but
     * this key had already booked 5, so the server replays that first claim.
     * The card must report 5 - what they actually hold - and say why, rather
     * than echo the 20 it asked for (AGENTS.md rule 1).
     */
    const user = userEvent.setup();
    const onClaim = vi.fn().mockResolvedValue(answer(5, true));
    render(<TaskCard task={makeTask()} onClaim={onClaim} />);

    await user.click(screen.getByRole('button', { name: /Claim 20 blankets/i }));

    await waitFor(() => {
      expect(screen.getByText(/Claimed: 5 blankets/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Claimed: 20 blankets/i)).not.toBeInTheDocument();
    expect(screen.getByText(/nothing was booked twice/i)).toBeInTheDocument();
  });

  it('generates a claimId per card with crypto.randomUUID', async () => {
    const user = userEvent.setup();
    const onClaim = vi.fn().mockResolvedValue(answer(20));
    const randomUUID = vi.spyOn(crypto, 'randomUUID');

    render(<TaskCard task={makeTask()} onClaim={onClaim} />);
    await user.click(screen.getByRole('button', { name: /Claim 20 blankets/i }));

    await waitFor(() => {
      expect(onClaim).toHaveBeenCalled();
    });
    expect(randomUUID).toHaveBeenCalled();
    const sent = onClaim.mock.calls[0]?.[0] as { claimId: string };
    expect(sent.claimId).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('shows the confirmation from the page when the bundle has left the board', async () => {
    /*
     * Regression. Claiming the whole of a request takes it off the next poll,
     * which unmounts the card mid-claim and used to throw away the "Claimed"
     * state with it - the volunteer saw their confirmation turn back into a
     * Claim button. The page now owns the outcome and passes it back in.
     */
    const { rerender } = render(<TaskCard task={makeTask()} onClaim={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Claim 20 blankets/i })).toBeInTheDocument();

    rerender(
      <TaskCard task={makeTask()} onClaim={vi.fn()} settled={{ kind: 'claimed', qty: 20 }} />,
    );

    expect(screen.getByText(/Claimed: 20 blankets/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Claim \d+/i })).not.toBeInTheDocument();
  });

  it('a fresh card for a settled bundle still shows it as claimed', () => {
    // The unmount case: this instance never ran a claim of its own.
    render(<TaskCard task={makeTask()} onClaim={vi.fn()} settled={{ kind: 'claimed', qty: 50 }} />);

    expect(screen.getByText(/Claimed: 50 blankets/i)).toBeInTheDocument();
    expect(screen.getByText(/Collect from North Donation Centre/)).toBeInTheDocument();
  });

  /* ---------------------------------------------------------- lost race */

  it('shows the lost-race screen from the page when the bundle has left the board', () => {
    /*
     * Regression, and the mirror of the claimed case above. Losing a race for
     * the last of a request means the bundle is gone from the next poll too,
     * so the losing card is unmounted and the designed 409 screen - the whole
     * point of AGENTS.md's "not an error page" - was being replaced by a
     * different bundle's Claim button a second later.
     */
    const nextBest = makeTask({
      requestId: 'req-b-blanket',
      centreId: 'centre-south',
      shelterName: 'Seelampur Shelter (sample)',
      suggestedQty: 15,
    });

    render(
      <TaskCard
        task={makeTask()}
        onClaim={vi.fn()}
        onClaimNextBest={vi.fn()}
        settled={{ kind: 'lost', error: conflict(nextBest) }}
      />,
    );

    expect(
      screen.getByRole('heading', { name: /Someone just claimed this bundle/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/15 × Blanket for Seelampur Shelter/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Claim this one instead/i })).toBeInTheDocument();
    // Still not an error page, and still no retry of a claim the server refused.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Try again/i })).not.toBeInTheDocument();
  });

  it('shows the designed lost-race screen with the next best bundle', async () => {
    const user = userEvent.setup();
    const nextBest = makeTask({
      requestId: 'req-b-blanket',
      centreId: 'centre-south',
      shelterName: 'Seelampur Shelter (sample)',
      centreName: 'South Centre (sample)',
      urgency: 'HIGH',
      suggestedQty: 15,
      score: 71,
      distanceKm: 6.5,
    });
    const onClaimNextBest = vi.fn();

    render(
      <TaskCard
        task={makeTask()}
        onClaim={() => Promise.reject(conflict(nextBest))}
        onClaimNextBest={onClaimNextBest}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Claim 20 blankets/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Someone just claimed this bundle/i }),
      ).toBeInTheDocument();
    });
    // It is a designed feature, not an error page: no alert role, and it
    // explains that nothing was double-booked.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText(/Nothing was double-booked/)).toBeInTheDocument();

    expect(screen.getByText('Next best for you')).toBeInTheDocument();
    expect(screen.getByText(/15 × Blanket for Seelampur Shelter/)).toBeInTheDocument();
    expect(screen.getByText(/6\.5 km away/)).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Claim this one instead/i }));
    expect(onClaimNextBest).toHaveBeenCalledWith(nextBest);
  });

  it('says so plainly when a lost race has no alternative', async () => {
    const user = userEvent.setup();
    render(<TaskCard task={makeTask()} onClaim={() => Promise.reject(conflict(null))} />);

    await user.click(screen.getByRole('button', { name: /Claim 20 blankets/i }));

    await waitFor(() => {
      expect(screen.getByText(/Nothing else is open for you right now/)).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('button', { name: /Claim this one instead/i }),
    ).not.toBeInTheDocument();
  });

  it('never offers a retry on a 409, because the answer is definitive', async () => {
    const user = userEvent.setup();
    render(<TaskCard task={makeTask()} onClaim={() => Promise.reject(conflict(null))} />);

    await user.click(screen.getByRole('button', { name: /Claim 20 blankets/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Someone just claimed this bundle/i }),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Try again/i })).not.toBeInTheDocument();
  });

  /* -------------------------------------------------------------- error */

  it('shows the server message and offers a retry on a real failure', async () => {
    const user = userEvent.setup();
    const onClaim = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('The server is having a moment.', 500, 'INTERNAL'))
      .mockResolvedValueOnce(answer(20));

    render(<TaskCard task={makeTask()} onClaim={onClaim} />);
    await user.click(screen.getByRole('button', { name: /Claim 20 blankets/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('The server is having a moment.');
    });
    // Still no success claimed.
    expect(screen.queryByText(/^Claimed:/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Try again/i }));
    await waitFor(() => {
      expect(screen.getByText(/Claimed: 20 blankets/i)).toBeInTheDocument();
    });
  });

  it('reuses the same claimId on a retry, so a retry cannot become a second claim', async () => {
    const user = userEvent.setup();
    const onClaim = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('Network unreachable.', undefined, 'NETWORK'))
      .mockResolvedValueOnce(answer(20, true));

    render(<TaskCard task={makeTask()} onClaim={onClaim} />);
    await user.click(screen.getByRole('button', { name: /Claim 20 blankets/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /Try again/i }));

    await waitFor(() => {
      expect(onClaim).toHaveBeenCalledTimes(2);
    });
    const first = onClaim.mock.calls[0]?.[0] as { claimId: string };
    const second = onClaim.mock.calls[1]?.[0] as { claimId: string };
    // AGENTS.md rule 4: same claimId, same result, never double-applied.
    expect(second.claimId).toBe(first.claimId);
  });

  it("a network error shows the explanation in the reader's language, not a raw TypeError", async () => {
    const user = userEvent.setup();
    render(
      <TaskCard
        task={makeTask()}
        onClaim={() =>
          Promise.reject(
            new ApiError('Could not reach the API at http://api.test.', undefined, 'NETWORK'),
          )
        }
      />,
    );

    await user.click(screen.getByRole('button', { name: /Claim 20 blankets/i }));
    await waitFor(() => {
      /*
       * The wording is the app's own, translated from the NETWORK code, rather
       * than the client's internal English sentence: a Hindi reader must not be
       * answered in English on the screen that tells them something broke.
       */
      expect(screen.getByRole('alert')).toHaveTextContent(/Could not reach the server/);
    });
  });

  /* ----------------------------------------------------------- quantity */

  it('clamps the stepper to what is actually available', async () => {
    const user = userEvent.setup();
    // Only 3 left at the centre, though the request still needs 50.
    const task = makeTask({ availableAtCentre: 3, suggestedQty: 20, remaining: 50 });
    render(<TaskCard task={task} onClaim={vi.fn()} />);

    const input = screen.getByRole('spinbutton', { name: /Take \(1 to 3\)/i });
    expect(input).toHaveValue(3);

    await user.click(screen.getByRole('button', { name: /One more blanket/i }));
    expect(input).toHaveValue(3);
    expect(screen.getByRole('button', { name: /One more blanket/i })).toBeDisabled();
  });
});
