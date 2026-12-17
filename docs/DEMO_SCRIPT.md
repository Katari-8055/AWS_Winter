# WinterRelief — 3-minute demo script

Written for: whoever records and narrates the submission video.

Every screen below is the real application against the real API. Nothing is
mocked, and no result is faked — if a claim succeeds on camera it is because
the database said so.

## Before you record

| Step | Command / action                                                          | Why                                |
| ---- | ------------------------------------------------------------------------- | ---------------------------------- |
| 1    | `npm run ddb:up && npm run ddb:wait`                                      | DynamoDB Local on port 8000.       |
| 2    | `npm run seed`                                                            | Known-good sample data.            |
| 3    | `npm run dev`                                                             | Backend on 3000, frontend on 5173. |
| 4    | Sign in as Admin → **Demo controls → Reset demo data**                    | Guarantees the numbers below.      |
| 5    | Sign in as Admin → **Proof Lab → Reset lab**                              | 10 blankets, open lab request.     |
| 6    | Open four browser windows, signed in as Admin, Shelter, Volunteer, Centre | No sign-in on camera.              |
| 7    | Second Volunteer window, same account, on the task board                  | For the race at 0:50.              |

Zoom to about 125% on the desktop windows. Use a phone-width window for the
volunteer. Check your network: the map needs OpenStreetMap tiles.

---

## 0:00 — 0:20 · The problem, on the map

**Window: Admin → Overview**

> "Delhi in December. These are donation centres holding winter stock, and
> these are shelters that need it. The problem isn't generosity — it's
> matching. Right now one shelter is critical and nothing has moved."

Point at:

- the map pins, centres in navy and shelters in amber,
- the **Open critical** tile,
- the **Still short** table underneath.

Say the words **sample data** once. The label is on screen; say it anyway.

---

## 0:20 — 0:50 · A shelter asks, and the board explains itself

**Window: Shelter → Ask for items**

> "A shelter manager posts what they actually need tonight."

Fill in: **Blanket**, quantity **30**, **High**, **25 people**, note
"Second intake tonight". Submit, and let the list show it.

**Switch to: Volunteer (phone-width)**

> "Within five seconds it's on the volunteer's board — ranked, not listed."

Tap **Why this match?** on the **top** card, which is the Okhla Night Shelter
blanket request.

> "Urgency 40 of 40, it's critical. Cold, nothing yet. Distance 16 of 25 — the
> centre is 7.5 km away. Waiting 6 of 15. Sixty-two out of a hundred, and the
> volunteer can see exactly why."

Those four numbers are what fresh sample data produces. If yours differ, read
what is on your screen — never the script.

**Switch to: Admin → Demo controls → Force a cold snap**

Set **Okhla** to **1 °C** and press **Apply**.

> "Weather is part of the match. Watch what happens when that area drops to
> one degree."

**Switch back to: Volunteer**, wait for the next poll (about five seconds).

> "Cold alert, plus twenty. The same bundle is now eighty-two out of a hundred
> and sits at the top of the board — because tonight it matters more."

Let the per-factor bars stay on screen for a beat. This is the panel judges
remember.

---

## 0:50 — 1:25 · Two volunteers, one bundle

**Windows: both Volunteer windows side by side, same top card**

> "Here's the hard part. Two volunteers, the same bundle, at the same moment."

Click **Claim** in both windows as close to simultaneously as you can.

> "One of them gets it."

**Left window:** "Claimed: 50 blankets. Collect from North Delhi Donation
Centre."

**Right window:** the lost-race screen.

> "The other doesn't — and this is a designed screen, not an error. 'Someone
> just claimed this bundle. Nothing was double-booked.' And it immediately
> offers the next best match, ready to claim."

Click **Claim this one instead** so the losing volunteer still leaves with work.

---

## 1:25 — 1:55 · Proof Lab

**Window: Admin → Proof Lab**

> "You shouldn't take my word for that. This is a live concurrency test you can
> run yourself."

Point at the **Double-bookings prevented** figure before pressing anything.

Press **Fire 20 simultaneous claims**.

> "Twenty real claims, through the same API, for ten blankets. Not simulated —
> every row here is an HTTP response."

When it settles:

> "One succeeded. Nineteen were refused with a 409 — by the database, in a
> single conditional transaction, not by the browser. Stock left: zero, never
> negative. And the counter moved by exactly nineteen."

Press **Reset lab** to show it is repeatable. (It takes a few seconds — the
burst serialises at the database, which is the point.)

---

## 1:55 — 2:20 · The shelter changes its mind mid-route

**Window: Shelter → the request → Edit need**

> "Real life: the shelter gets a smaller intake than expected. They lower the
> need from 50 to 20 while a volunteer is already on the way."

Save it.

> "Thirty blankets returned to stock, automatically. The volunteer's delivery
> is trimmed, not cancelled, and they're told. One code path handles this and a
> full cancellation, newest claims trimmed first, and nothing already delivered
> is ever touched."

**Switch to: Centre → Ledger**

> "Every movement is an immutable ledger row. There is no stored balance to go
> wrong — the running total is computed from the deltas."

---

## 2:20 — 2:45 · Delivery, proof, and the dashboard moving

**Window: Centre → Pickups** → **Confirm pickup**

**Window: Volunteer → My deliveries**

> "The hold counts down until the centre confirms. Then: start the journey,
> photo at the door, mark delivered."

Press **Start journey**, upload the proof photo, press **Mark delivered**.

**Window: Shelter → the request**

> "The shelter sees the photo and confirms receipt."

Press **Confirm receipt**.

**Window: Admin → Overview**

> "And the dashboard moves: items delivered, people helped. No refresh — it
> polls every five seconds."

---

## 2:45 — 3:00 · Architecture

**Slide, not the app.**

> "Hexagonal: the business rules are pure and know nothing about AWS. Ports for
> database, storage, auth, notifications, scheduling and metrics. Local
> adapters today — DynamoDB Local, disk storage, demo JWT — and AWS adapters
> behind the same contracts: DynamoDB, S3, Cognito, SNS, EventBridge.
> One shared contract-test suite runs against both."

> "Collect, match, claim, deliver, verify — with a proof trail for every
> delivery, and no double-bookings. Thank you."

---

## If something goes wrong on camera

| Symptom                         | Fix                                                                                                  |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Map is blank squares            | No network for tiles. Pins and the caption still render; carry on, or skip to the Still short table. |
| Task board is empty             | Admin → Reset demo data, then reload.                                                                |
| Proof Lab shows 0 successes     | The lab was already spent. Press **Reset lab** first.                                                |
| A claim is refused unexpectedly | Someone else took it. That _is_ the feature — use it.                                                |
| Proof photo will not display    | Use a real JPEG; the seeded fixture is a placeholder that no browser can decode.                     |

## Honest notes for the voiceover

- Say **"event-driven alerts, refreshed every five seconds"**. Never say
  "real-time".
- Say **"twenty claims fired together"**, not "in the same instant" — the
  browser opens a limited number of connections at once. The race is still
  decided by the database.
- Say **"sample data"** at least once. Everything on screen is labelled.
- The **Double-bookings prevented** counter includes Proof Lab runs. That is
  deliberate and the tile says so.
