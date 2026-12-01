# SafeHarbour: Build Manual and User Flow (for an AI coding assistant)

Version 2. Read this whole document before writing code. Build exactly what it describes. Where something is ambiguous, use the default in Section 16 instead of inventing features. Only stop to ask if you are genuinely blocked.

---

## 1. What you are building

**SafeHarbour** is a prototype website for a hackathon (FIS Digital Assets Hackathon, Challenge 3: Public Value and Accountability Networks). It sits between a relief charity (for example, one like the British Red Cross) and people affected by serious flooding in England.

The site does this:

1. Shows a **map of England with flood incidents**, styled like the government's live flood map.
2. Lets a **charity reviewer** click an incident, review the area and an approximate number of affected people, and **open a relief response**. This is only allowed for serious floods that carry an official government **Flood Warning or Severe Flood Warning**.
3. Lets **affected people** click an incident where relief is open and **apply for an emergency grant**.
4. Lets a **field officer** (charity staff on site) verify the damage in person.
5. Lets the **reviewer** check the application and approve it.
6. **Pays the grant** into a simulated wallet, blocks repeat claims, and lets the applicant **confirm receipt**.
7. Shows the charity a **dashboard** with a full history of every decision.

One sentence for the pitch: *"ReliefFlow turns an official flood warning into verified, paid, and accountable emergency support, with a clear record of every decision."*

### Hard rules about honesty (important)

- This is a **prototype**. All people, addresses, incident figures, grant amounts, and money are **fictional or simulated**.
- Show a persistent banner: **"DEMO: simulated money and fictional data."**
- The charity is an **intended user, not a partner**. Do not use any real charity logo or claim endorsement. Use the neutral name "Relief Charity (demo)".
- Never collect or store real personal data, bank details, or credentials.
- Estimated affected people are **demo estimates**, not data from the flood feed. Label them as such.

### What this prototype does NOT do

No real bank transfers, no blockchain or cryptocurrency, no real identity or address verification, no real photo or document processing, no email or SMS sending, no proof of how money is spent, and no claim to prevent all fraud.

---

## 2. Judging context (so you prioritise correctly)

Judges score: problem understanding and digital-asset relevance (25%), innovation and impact (20%), commercial viability (20%), technical implementation (20%), storytelling and presentation (15%). Weights may change on Day 1.

The brief requires a working or simulated **rule, decision, automation, or data update** that judges can follow, not just slides. So the following must **really work**:

- The rule that only serious government-warned floods can have relief opened.
- The grant amount is calculated from the form answers.
- Field officer verification changes the application status and can change the amount.
- The duplicate-household block works.
- Payment changes the balances, and a second payment attempt for the same household is refused.
- Every step is written to a visible history.

Everything else can be mock or seeded data.

---

## 3. Recommended technical setup

- **Frontend:** React + TypeScript + Vite.
- **Map:** Leaflet with `react-leaflet` and OpenStreetMap tiles. Include the OpenStreetMap attribution.
- **State and persistence:** A single `services/` layer that holds all business rules and stores data in `localStorage`. The UI must call only this layer. Structure it as an API (functions like `approveApplication(id, actorId)`) so it could later be swapped for a Spring Boot backend without changing the UI.
- **Styling:** Clean, accessible, mobile-friendly. Do not rely on colour alone for status; use text labels and icons too.
- **Reset:** A visible "Reset demo data" button that restores the seed data in Section 12.

Money is stored as **integer pence** and displayed as GBP (for example, 67500 displays as £675.00).

Define one config constant: `OPENABLE_SEVERITY_LEVELS = [1, 2]` (see Section 5.4). Do not hard-code severity checks anywhere else.

---

## 4. Roles and navigation

Use a role switcher in the header (a demo shortcut, not real authentication). Show a small label: "Demo role switching".

| Role | Can do |
|---|---|
| **Applicant** | View the public map, open incidents, apply, track an application, view wallet, confirm receipt |
| **Field Officer** | Charity staff on site. See applications awaiting a site visit, verify or correct facts on the ground. Cannot open responses, approve, or pay. |
| **Reviewer** | Charity reviewer/manager. Uses the charity map, **opens** relief responses, reviews applications, **approves** or rejects, issues payment, views the dashboard |

Seed identities: `Applicant: Amira Hassan (demo)`, `Field Officer 01`, `Reviewer 01`.

The three roles have deliberately separate responsibilities:

- The **Reviewer opens** the response.
- The **Field Officer verifies** on site.
- The **Reviewer approves** afterwards.

Enforce role rules in the services layer, not just by hiding buttons. For example, a Field Officer actor calling `approveApplication` or `openReliefResponse` must get a `ROLE_NOT_ALLOWED` error.

---

## 5. Shared map screen (used by charity and applicants)

This is the first screen. It is **one reusable component** with two modes, selected by the current role.

### 5.1 The map

- A Leaflet map of **England**, centred around lat 52.9, long -1.5, zoom about 6. Limit panning to roughly Great Britain.
- A **marker for each incident**, coloured by severity, using the Environment Agency severity names:
  - **Severe Flood Warning** (level 1): severe flooding, danger to life
  - **Flood Warning** (level 2): flooding is expected or occurring
  - **Flood Alert** (level 3): flooding is possible, be prepared
- A soft translucent **circle** around each incident to suggest the affected area (radius from seed data). Real flood polygons are out of scope.
- A **legend** explaining severity colours and the "Relief open" marker.
- A **side list of incidents** next to the map (also for accessibility and keyboard users). Clicking a list item behaves exactly like clicking its marker.
- A badge on incidents where relief is open ("Relief open").
- Footer attribution: *"This uses Environment Agency flood and river level data from the real-time data API (Beta)."* Required when using that data. Also show OpenStreetMap attribution.

### 5.2 The three seed incidents

These are **demo incidents modelled on the style of the live feed**. They are fictional events. Mark them clearly as demo.

| ID | Place | Warning level | River / source | Approx. lat, long | Est. households | Est. people | Relief status (seed) | Can relief be opened? |
|---|---|---|---|---|---|---|---|---|
| INC-W4 | Chiswick, London (W4) | Flood Warning (2) | River Thames | 51.49, -0.26 | 120 | 300 | Not open | **Yes** |
| INC-GL20 | Tewkesbury, Gloucestershire (GL20) | Severe Flood Warning (1) | River Severn | 51.99, -2.16 | 340 | 850 | **Open** (budget £15,000) | Already open |
| INC-YO1 | York, North Yorkshire (YO1) | Flood Alert (3) | River Ouse | 53.96, -1.08 | 90 | 210 | Not open | **No** (alert only) |

Each incident also has: name, county, `lastUpdated` timestamp, a short situation message (one or two sentences), and `postcodePrefix` (`W4`, `GL20`, `YO1`).

### 5.3 Optional live-data layer (P1, build last)

Add a toggle "Show live Environment Agency warnings". When on, fetch `https://environment.data.gov.uk/flood-monitoring/id/floods?min-severity=3` and show results as small grey pins.

- Each returned item has a `severityLevel`, `description`, `message`, and a `floodArea` link. Lat/long are in the flood area record, which you fetch separately from that link.
- The API covers **England only** and is **not guaranteed for safety-critical use**.
- Live pins are **informational only**. They can never be opened for relief or applied to. Only the three seed incidents are interactive.
- If the request fails, keep everything else working and show "Live feed unavailable."

Do not let this layer block or delay anything else.

### 5.4 Which floods can have relief opened (key rule)

Relief can only be opened for incidents with an **official Flood Warning or Severe Flood Warning** (levels 1 and 2). **Flood Alerts (level 3) cannot be opened**, because an alert means flooding is only possible.

- The rule is `OPENABLE_SEVERITY_LEVELS = [1, 2]`.
- Enforce it in `openReliefResponse` in the services layer. If the level is not allowed, throw `INCIDENT_NOT_ELIGIBLE` with the message: *"Relief can only be opened for areas with an official Flood Warning or Severe Flood Warning. Flood Alerts mean flooding is only possible."*
- In the UI, the "Open relief response" button is **disabled** for ineligible incidents, with the same explanation shown next to it.
- If an incident is already open and its warning level later changes, leave it open. Re-assessing open responses is out of scope.

### 5.5 Reviewer mode (role: Reviewer)

Click an incident (marker or list) to open a **side panel**:

```text
Chiswick, London (W4)            [Flood Warning]
River Thames | Updated 25 Nov, 14:10

Estimated affected (demo estimate)
  ~120 households, ~300 people

Situation: Flooding is expected near the river. Properties along
the riverside are at risk.

Applications so far: 0
Relief status: NOT OPEN

[ Open relief response for this area ]
```

For York (Flood Alert), the same panel shows the button disabled with the eligibility message.

Clicking **Open relief response for this area** opens a confirm dialog:

- Budget field (default £10,000, min £1,000, max £100,000, in whole pounds).
- A read-only preview of the grant policy (Section 9).
- A checkbox: "I confirm this response is approved to open."
- Buttons: Cancel / Open response.

On confirm, the service:

1. Checks the actor is a Reviewer and the incident's severity level is eligible.
2. Sets the incident `reliefStatus = OPEN`.
3. Creates a programme wallet with the budget.
4. Adds an audit event ("Relief response opened by Reviewer 01, budget £10,000").
5. The panel then shows "Relief OPEN" with buttons **View dashboard** and **Close applications**.

If an incident is already open, show its application count and a link to its dashboard instead of the open button.

### 5.6 Applicant mode (role: Applicant)

Use the **same map and markers**.

- A banner: "Choose a flood area where support is open."
- **Open incidents** are highlighted and clickable. Their panel shows the situation message and a button **Apply for support**.
- **Not-open incidents** are greyed. Clicking one shows: "Support is not open for this area yet." with no apply button.
- Do not show estimated affected people or charity budgets to applicants.
- A link "Track my application" (reference + surname).

Clicking **Apply for support** starts the application wizard with that incident pre-selected.

---

## 6. Applicant journey

### 6.1 Application wizard (6 steps)

A progress bar at the top. Save progress between steps. Validation messages must be clear and in plain language.

**Step 1: Check your address**
- Postcode and address line 1 (required).
- Rule: the postcode must start with the incident's `postcodePrefix` (for example `W4`). If not: "This address is outside the area we're currently supporting." Block progress.
- This prefix check is a demo simplification of checking against flood-area boundaries.

**Step 2: What happened?** (tick all that apply; at least one required)
- Flood water entered my home
- I had to leave my home (displaced)
- My essential electrics, heating or appliances were damaged
- I cannot safely use my home

Plus: "Are you currently displaced?" (Yes/No). If Yes, ask "Where are you staying now?" (free text, for example "Temporary shelter" or "With relatives").

**Step 3: Your household**
- Number of adults (1 to 10).
- Number of dependent children (0 to 10).

**Step 4: Your link to the address**
- "Do you normally live at this address?" Yes / No.
- If No, require a short explanation and show: "A field officer will need to confirm your link to this address."

**Step 5: Your details**
- Full name, contact email (synthetic; send nothing).
- Optional notes (max 500 characters).
- Required declarations (checkboxes): "The information is true to the best of my knowledge" and "I understand a field officer may visit and check my details."
- Do **not** collect bank details. Show: "If approved, your grant goes to a simulated wallet in this demo."

**Step 6: Review and submit**
- Summary of all answers, an Edit link for each section, and Submit.

### 6.2 On submit (service logic)

1. Build `householdKey` = normalise(address line 1 + postcode): lowercase, strip spaces and punctuation.
2. **Duplicate check** (Section 10).
3. Calculate the **estimate** (Section 9).
4. Create the application with status `AWAITING_VISIT` and a reference like `APP-1042`.
5. Add an audit event.
6. Show a confirmation page:

```text
Application received. Reference: APP-1042

Estimated support: up to £675 (not final)
  Base household support        £200
  Three dependent children      £225
  Temporarily displaced         £250
  Maximum for this programme    £750

A field officer will visit to confirm details.
Progress:  Submitted > Site visit > Review > Payment
```

### 6.3 Track my application

A page with a progress tracker (statuses in Section 11), the latest message, any reason for "more information needed", and, once paid, the wallet card and **Confirm receipt** buttons.

### 6.4 Wallet and confirm receipt

After payment, the applicant sees a wallet card:

```text
Simulated wallet (DEMO)         Balance: £600.00
Payment PAY-2001 | Emergency Household Support
Did you receive this support?
[ Yes, I received it ]   [ There is a problem ]
```

- **Yes** sets receipt to `CONFIRMED` and adds an audit event. It does **not** move any money.
- **Problem** opens a short text box, sets receipt to `PROBLEM_REPORTED`, and adds the application to the reviewer's "needs attention" list.
- Repeated clicks must not create duplicate records.

---

## 7. Field officer journey

Role: Field Officer 01. Field officers verify on the ground. They never approve or pay.

1. A list of applications with status `AWAITING_VISIT`, filterable by incident, oldest first. Show reference, shortened address, household size, estimated amount, and date submitted.
2. Open an application. Two columns: **What the applicant said** (read-only) and **What I found on site** (editable).
3. Site checklist:
   - Damage confirmed? (None / Partial / Severe)
   - Applicant's link to the address confirmed? (Yes / No / Unable to confirm)
   - Adults and dependent children (numbers, editable)
   - Temporarily displaced confirmed? (Yes / No)
   - Field notes (optional)
4. As they edit, show a **live recalculation** of the amount and its difference from the estimate ("£675 estimate, £600 verified").
5. Buttons:
   - **Mark verified:** allowed only if damage is Partial or Severe **and** the address link is "Yes". Sets `SITE_VERIFIED`, stores the verified facts and the verifier's ID.
   - **Mark not verified:** requires a note. Sets `NOT_VERIFIED`.
   - **Needs more information:** requires a note. Sets `NEEDS_INFO`.
6. Add an audit event with the actor and a snapshot of the verified facts.

The verified facts become the source of truth for the grant calculation. The applicant's original answers are kept for the record.

---

## 8. Reviewer journey (after the field officer)

Role: Reviewer 01.

### 8.1 Review screen

Tabs: **Ready for review** (`SITE_VERIFIED`), **Flagged**, **Needs attention** (receipt problems), **All**. Open an application:

```text
APP-1042 | Chiswick, London (W4)
Applicant: Amira Hassan (demo) | Household: 1 adult, 3 children
Site visit by: Field Officer 01

Checks
  Incident has an official warning, relief open ... PASS
  Address inside the incident area ................ PASS
  Field officer verified the damage ............... PASS
  Applicant linked to the address ................. PASS
  No other claim for this household ............... PASS
  Application details complete .................... PASS
  Within the programme maximum .................... PASS

Verified amount: £600
  Base £200 | Children (2) £150 | Displaced £250

[ Approve and pay ]   [ Request more info ]   [ Reject ]
```

- Show original answers next to the verified facts, and highlight differences.
- **Approve and pay** is disabled, with an explanation, if any check fails or the application is flagged and unresolved.
- **Request more info** and **Reject** both require a written reason, which the applicant can see.
- A flagged application shows the flag reason and a **Resolve flag** control with three options (Distinct households / Duplicate, link to original / More information needed) plus a required note. Resolving does not bypass the payment-uniqueness rule.

### 8.2 Approve and pay

1. Confirm dialog: "Pay £600.00 to Amira Hassan's simulated wallet from the W4 programme (balance £10,000)?"
2. On confirm, the service performs the payment (Section 11.2).
3. Show the result:

```text
Payment issued: PAY-2001
Programme balance:  £10,000 > £9,400
Applicant wallet:        £0 > £600
```

### 8.3 Repeat payment attempt

If payment is attempted again for the same application or household, show: *"This household has already received support for this incident. No additional payment was made. Existing payment: PAY-2001."* No balances change.

---

## 9. Grant policy (fictional demo policy `DEMO-GRANT-v1`)

Show this table in the "Open relief response" dialog and on the applicant confirmation. State clearly that it is a demo policy, not real charity policy.

| Item | Amount |
|---|---|
| Base household support (eligible household) | £200 |
| Each dependent child | £75 |
| Temporarily displaced (verified) | £250 |
| **Maximum per household** | **£750** |

Formula, in pence:

`award = min(20000 + 7500 * children + (displaced ? 25000 : 0), 75000)`

Rules:
- A household is eligible for the base amount only if at least one "what happened" option applies (applicant) or damage is Partial or Severe (field officer).
- The **estimate** uses the applicant's answers. The **verified amount** uses the field officer's verified facts.
- Worked examples (include these as unit tests):
  - 1 adult, 3 children, displaced: 200 + 225 + 250 = **£675**.
  - 1 adult, 2 children, displaced: 200 + 150 + 250 = **£600**.
  - 2 adults, 1 child, not displaced: 200 + 75 = **£275**.
  - 2 adults, 6 children, displaced: 200 + 450 + 250 = 900, capped at **£750**.
- No manual amount overrides in the prototype.

---

## 10. Eligibility and fraud-safeguard rules

These are simple, explicit rules, and each must produce a visible reason. They reduce basic errors and duplicate claims. They do **not** prove an application is genuine.

| ID | Rule | Result if broken |
|---|---|---|
| R0 | Relief can only be opened for incidents with an official Flood Warning or Severe Flood Warning (levels 1 and 2). Flood Alerts are not eligible | Cannot open relief |
| R1 | Relief is OPEN for the incident | Applicant cannot apply |
| R2 | Postcode starts with the incident's prefix | Applicant cannot apply (outside area) |
| R3 | Applicant ticked at least one "what happened" option | Cannot continue |
| R4 | **One claim per household per incident.** The exact same `householdKey` already has an application that is not Rejected | **Block submission.** Show the existing reference |
| R5 | Possible overlap: same postcode and same house number, but a different `householdKey` or different name | Submission allowed, but application is **FLAGGED** for review |
| R6 | Field officer verified damage (Partial or Severe) | Reviewer cannot approve until verified |
| R7 | Applicant's link to the address confirmed on site | Reviewer cannot approve until confirmed |
| R8 | Incident budget has enough funds | Payment refused: "Insufficient programme funds" |
| R9 | Amount within the £750 maximum | Capped automatically |
| R10 | Only an APPROVED, unpaid application can be paid | Refuse payment |
| R11 | **One successful payment per application and per household per incident** | Return existing payment; no balance change |
| R12 | The field officer who verified and the reviewer who approves must be different actors | Approval blocked with a message |

Important wording: a flag means "a person should look", never "fraud". Never label anyone as a fraudster in the interface.

---

## 11. State model and payment rules

### 11.1 Application statuses

```text
SUBMITTED (momentary) > AWAITING_VISIT > SITE_VERIFIED > APPROVED > PAID > RECEIPT_CONFIRMED
                              |               |
                              v               v
                         NEEDS_INFO       FLAGGED > (resolved) > SITE_VERIFIED
                         NOT_VERIFIED
                         REJECTED (final, with reason)
```

- Keep **status** (workflow), **payment** (none or issued), and **receipt** (awaiting, confirmed, problem) as separate fields, so the dashboard can distinguish approved, paid and confirmed.
- Applications can only move through allowed transitions. Reject illegal transitions with a clear error.
- If verified facts are edited after approval but before payment, the approval is **invalidated** and the application returns to `SITE_VERIFIED`.
- After payment, facts become read-only.

### 11.2 Payment rules (the most important logic)

When "Approve and pay" is confirmed, the service must, as one atomic step (all or nothing):

1. Check the actor is a Reviewer and is not the verifying field officer (R12).
2. If a payment already exists for this application, or this household and incident, **return it** and change nothing (R11).
3. Check the application is approved and has no unresolved flag (R10).
4. Recalculate the amount from the verified facts. Never trust an amount sent from the browser.
5. Check programme balance >= amount (R8).
6. Create a `Payment`, a debit `LedgerEntry` on the programme wallet, and a credit `LedgerEntry` on the applicant wallet. Debit must equal credit.
7. Update wallet balances.
8. Set status to `PAID`, receipt to `AWAITING`.
9. Write an audit event.

If any step fails, **no** balances or records may change. If the button is clicked twice quickly, only one payment may exist.

Receipt confirmation never changes any balance.

---

## 12. Data model

All money in integer pence.

| Entity | Fields |
|---|---|
| `Actor` | id, name, role (APPLICANT, FIELD_OFFICER, REVIEWER) |
| `Incident` | id, name, county, riverOrSource, severityLevel, severityLabel, lat, long, radiusMeters, postcodePrefix, message, estHouseholds, estPeople, lastUpdated, reliefStatus (NOT_OPEN, OPEN, CLOSED), programmeId |
| `Programme` | id, incidentId, name, policyVersion, budgetPence, walletId, openedBy, openedAt |
| `Wallet` | id, ownerType (PROGRAMME, APPLICANT), ownerId, balancePence |
| `Application` | id, reference, incidentId, applicantId, householdKey, addressLine1, postcode, situationFlags, displacedDeclared, currentLocation, adultsDeclared, childrenDeclared, livesAtAddress, linkNote, notes, estimatePence, status, flagReason, rejectionReason, createdAt |
| `SiteVerification` | id, applicationId, verifiedBy, damageLevel, linkConfirmed, adultsVerified, childrenVerified, displacedVerified, notes, verifiedAmountPence, verifiedAt |
| `Payment` | id, applicationId, incidentId, householdKey, amountPence, sourceWalletId, destinationWalletId, issuedBy, issuedAt |
| `LedgerEntry` | id, paymentId, walletId, direction (DEBIT, CREDIT), amountPence |
| `Receipt` | id, paymentId, status (AWAITING, CONFIRMED, PROBLEM_REPORTED), note, recordedAt |
| `AuditEvent` | id, incidentId, applicationId (optional), actorId, type, details, createdAt |

Constraints: one non-rejected application per `householdKey` per incident; one payment per application; equal debit and credit per payment; balances never negative; audit events are append-only in the UI.

### Seed data

- The three incidents in Section 5.2. Tewkesbury is already OPEN with a £15,000 programme.
- Seed actors: `Amira Hassan (demo)`, `Field Officer 01`, `Reviewer 01`.
- In Tewkesbury, one pre-seeded **paid** application for "Daniel Reed (demo), 14 Mill Lane, GL20 5ZZ" (fictional). This demonstrates that a second claim for the same house is blocked.
- A second seeded Tewkesbury application, "Priya Shah (demo), 14 Mill Lane Flat 2, GL20 5ZZ", status `FLAGGED` with reason "Possible overlap: same postcode and house number as APP-1000." This demonstrates R5.
- All names and addresses are fictional. Do not use real people or real addresses.

---

## 13. Charity dashboard

Per incident, shown after "View dashboard":

```text
Incident: Chiswick, London (W4)       Budget: £10,000 (simulated)
Applications:            12
Awaiting site visit:      4
Site verified:            3
Flagged:                  1
Approved/paid:            3   (£1,800)
Receipt confirmed:        2   (£1,125)
Remaining budget:        £8,200
```

- Keep **issued** and **confirmed** as separate figures. Confirmed value is a subset of issued value; do not add them.
- A table of applications with status, amount and flags. Click one to see its **timeline**:

```text
10:02  Application submitted (Amira Hassan)
10:02  Estimate calculated: £675
11:30  Site visit completed: verified (Field Officer 01)
11:45  Approved and paid £600 (Reviewer 01)
12:10  Receipt confirmed by applicant
```

- Totals must be derived from stored records, not typed in.

---

## 14. Main demo script (the app must run this end to end)

1. **Reviewer, map:** England map with three incidents. Click York: the open button is disabled because it is only a Flood Alert. Click W4 Chiswick: show the estimates (~120 households, ~300 people). Click **Open relief response for this area**, confirm £10,000. The marker now shows "Relief open".
2. **Switch to Applicant, map:** W4 is now clickable; York stays greyed. Click W4, then **Apply for support**.
3. Fill the wizard as Amira Hassan: address in W4, water entered home, displaced, 1 adult, 3 children, lives there. Submit. See the £675 estimate and reference.
4. **Switch to Field Officer:** open the application, confirm Severe damage and the address link, correct children to 2. The amount recalculates to £600. Mark verified.
5. **Switch to Reviewer:** open the application, show all checks pass and the £600 verified amount. Approve and pay. Balances change (programme £10,000 to £9,400; wallet £0 to £600).
6. **Repeat payment:** attempt payment again. See "already paid", with no balance change.
7. **Applicant:** open Track my application, see the wallet, click **Yes, I received it**.
8. **Reviewer dashboard:** show updated totals and the timeline.
9. **Exception (Tewkesbury):** as Applicant, try to apply for 14 Mill Lane GL20 5ZZ and see the one-claim-per-household block. As Reviewer, show Priya Shah's flagged case.

Keep the story to about five minutes. Do not add screens that are not in this script.

---

## 15. Build order and acceptance checklist

### Build order (do in this order; do not skip ahead)

1. Seed data, types, `services/` layer with the grant calculation, plus unit tests for the four worked examples.
2. Payment logic with atomic transaction, idempotency, and tests for double payment and insufficient funds.
3. Role switcher and shared map screen (reviewer mode, then applicant mode), including Open relief response and the severity rule.
4. Application wizard and confirmation.
5. Field officer verification screen with live recalculation.
6. Reviewer screen, approve and pay, flag resolution.
7. Wallet, confirm receipt, track application.
8. Dashboard and timeline.
9. Demo reset, polish, accessibility, demo banner and attribution.
10. Optional: live Environment Agency layer.

### Acceptance checklist

- [ ] Map shows three England incidents with severity colours, legend and a side list.
- [ ] Reviewer can open relief for a Flood Warning (W4) and a Severe Flood Warning, but **not** for a Flood Alert (York); the reason is shown.
- [ ] The severity rule is also enforced in the services layer, not just the UI.
- [ ] Field Officer cannot open responses, approve or pay.
- [ ] Applicant can only apply on Open incidents; greyed incidents explain why.
- [ ] Wrong-area postcode is blocked with a clear message.
- [ ] Estimate for 1 adult, 3 children, displaced = £675; the cap works at £750.
- [ ] Field officer correction changes the verified amount.
- [ ] Cannot approve before verification, or as the same actor who verified.
- [ ] Payment moves exact funds; debit equals credit; balances correct.
- [ ] A second payment returns the existing payment with no balance change.
- [ ] Same-household second application is blocked; possible overlap is flagged for review.
- [ ] Receipt confirmation changes status but not balances; repeated clicks do not duplicate.
- [ ] Dashboard totals reconcile with the records, and the timeline is complete.
- [ ] Demo banner, "estimated (demo)" labels and data attribution are visible.
- [ ] Reset restores seed data.

---

## 16. Defaults and assumptions (use these; do not ask)

- Scope is **flooding in England only**. No other disaster types.
- Only floods with an official **Flood Warning or Severe Flood Warning** can have relief opened. Flood Alerts cannot.
- Demo incidents are fictional; live feed data is optional and informational only.
- Estimated affected people are fixed demo numbers.
- Address-in-area uses a **postcode prefix**, not polygons.
- One applicant per demo role; no registration or login.
- No emails, SMS, file uploads or photos in the prototype.
- Wallet means a simulated balance. No real banking, crypto or blockchain.
- Grant policy is fictional and fixed (`DEMO-GRANT-v1`).
- The Reviewer opens responses and approves payments; the Field Officer only verifies on site.
- Single browser, single user at a time, data in `localStorage`.
- UK English, GBP, plain-language copy.

If you must make a decision not covered here, choose the simplest option that keeps the demo script in Section 14 working, and record it in a short `DECISIONS.md` file.

---

## 17. Things the AI must not do

- Do not add features beyond this document.
- Do not call any real payment, bank or identity service.
- Do not store or display real personal data.
- Do not call a flagged application "fraud".
- Do not claim the app proves how money is spent, or that fraud is eliminated.
- Do not hide or remove the "DEMO" banner or the attribution.
- Do not let the UI compute money or bypass the services layer rules.
