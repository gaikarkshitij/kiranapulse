# KiranaPulse — Product Requirements Document

**Local-first counter billing, udhaar & regular-customer replenishment for Indian kiranas**

| | |
|---|---|
| **Version** | 4.0 (ground-up rewrite; supersedes v2.0 and v3.0) |
| **Date** | 7 December 2026 |
| **Status** | Draft for review. Engineering start is gated on Phase 0 results (§14) |
| **Owner** | Product (TBD) |
| **Working name** | KiranaPulse (alternatives: Digital Munim, GharKhata) |

> [!IMPORTANT]
> This PRD treats the replenishment engine as a **hypothesis to be proven**, not a given. Every commitment downstream of it (pricing premium, marketing claims, Phase 2+ scope) is tied to a measured **incremental lift against a holdout group** (§5, §14).

---

## Table of Contents
1. Summary
2. Problem
3. Market & Competition
4. Target Customers & Personas
5. Goals, Non-Goals & Success Metrics
6. Product Principles
7. Functional Requirements
8. Replenishment Engine Specification
9. Messaging Specification
10. Regulatory & Compliance Requirements
11. Non-Functional Requirements
12. Technical Architecture & Data Model
13. Pricing, Licensing & Go-to-Market
14. Roadmap & Stage Gates
15. Risks & Kill Criteria
16. Open Questions
17. Appendices (TCO, metric simulation, templates, sources, changelog)

---

## 1. Summary

KiranaPulse is a **Windows desktop POS and udhaar system that works fully offline** for medium-sized Indian kiranas. It does three jobs:

1. **Counter billing faster than paper.** Loose and packed goods, weighing-scale capture, barcodes, UPI QR, split payments, udhaar, and GST in all three modes.
2. **Remembering regular households.** Bills are linked to a household, and the system learns each household's rhythm for 15–25 staples (sugar, oil, atta, rice, dal, tea, detergent…).
3. **Turning that memory into revenue.** Each morning it suggests a short list of households whose staples are due and drafts **one** polite WhatsApp message per household that the owner sends from the shop's own number. It also measures, honestly, whether those messages brought in sales the shop would otherwise have lost.

All data stays on the shop's computer, encrypted. The owner buys the software once and **keeps the right to use it, with free GST compliance updates, forever**.

**One-line value proposition (Hindi):** *"Bill jaldi, udhaar saaf, aur regular grahak kabhi doosri dukaan na jaaye — bina mahine ki fees ke, data aapki dukaan mein."*

---

## 2. Problem

### 2.1 What happens today
- Most kiranas run on memory, a notebook bahi-khata, or a phone ledger app. The owner knows his top 30 families well, but not the next 200.
- When a household runs out of sugar or oil, it buys wherever is convenient at that moment: another kirana, a modern-trade store, or a quick-commerce app. Each lost staple purchase also risks the rest of the basket.
- Counter billing for loose goods is slow, and udhaar reconciliation is error-prone.
- Desktop billing tools either cost money every year (Vyapar, myBillBook, e-Kirana), need a yearly fee to stay active (BillAmico AMC), or are too complex and expensive for counter use (Tally).

### 2.2 The specific problem we solve
> **A medium kirana has no system that notices when a regular household is about to need staples, or has quietly stopped buying them, and then helps the owner act before the sale goes elsewhere.**

### 2.3 Why now
- Quick commerce is taking urban staples (\$13–14B GMV in FY26). E-commerce is ~21% of FMCG sales in the top-8 metros and ~25% in southern metros (NielsenIQ, Jun-2026 quarter). Kiranas still hold ~91% of grocery nationally (Redseer).
- DPDP obligations become enforceable on **13 May 2027**. Shops will need a simple, compliant way to hold customer phone numbers, and "data stays in your shop, encrypted" becomes a concrete, explainable benefit.
- Meta's WhatsApp API now charges ~₹1/message for marketing templates. That makes cloud bulk-messaging tools costly for small shops, while manual click-to-send from the shop's own number stays free.

---

## 3. Market & Competition

### 3.1 Market size (verified Dec 2026)
| Metric | Value | Source |
|---|---|---|
| Kirana outlets | ~13M (13–14M) | FICCI / Invest India; Redseer |
| Kirana share of grocery | ~91% (2025) → ~85% (2030) | Redseer |
| Grocery market | ~\$658B | Redseer |
| Quick commerce GMV | \$13–14B (FY26) | Indian Retailer / Redseer |
| Kiranas expected to formally transform | ~1.4M | Invest India (via Chitrangana) |

**Serviceable market (hypothesis, validate in Phase 0):** kiranas with 150–600 regular households that own a Windows 10/11 PC or will buy one through a dealer. The proxy is the ~1.4M "transforming" stores; we assume a few hundred thousand reachable through dealer channels.

### 3.2 Competitive landscape
| Competitor | Model (Nov 2026, excl. GST) | Strength | Gap we exploit |
|---|---|---|---|
| Vyapar | Desktop ₹3,799–4,099/yr; 3-yr ₹8,599–9,099 | Mature GST billing, brand | Recurring; no household replenishment |
| myBillBook | ~₹3,490/yr+ | Mobile/web GST billing | Recurring, cloud |
| BillAmico | ₹6,000 + ₹1,500/yr AMC from year 2 | Cheap offline desktop | AMC keeps the licence active, so not truly perpetual; no retention features |
| BUSY | Basic ₹11,000 perpetual (+renewal for updates) | Accounting depth | Not counter-first; no retention features |
| TallyPrime Silver | ₹22,500 + ~₹4,500/yr TSS | CA standard | Complex, expensive for POS |
| e-Kirana | ₹2,999–5,999/yr | Windows POS + online store + delivery + UPI auto-verify | Annual; cloud sync; no per-household prediction |
| Khatabook / OkCredit / Paytm Business khata | Free / freemium | Udhaar ledger, reminders | No SKU-level household history or POS |
| WhatsApp repeat-order bots (Leads Loom, WhatsPortal…) | SaaS + Meta fees | Per-customer reorder reminders | Cloud/API cost; no POS; data leaves the shop |

**Positioning:** KiranaPulse is the only option that combines **(a)** counter-grade offline POS, **(b)** true perpetual ownership with free statutory updates, and **(c)** household replenishment that measures its own impact. No single element is unique; the **combination** is. We don't claim to have no competition.

### 3.3 Threats we accept
- Payment apps (Paytm/VoxPayment) or Vyapar could add replenishment nudges. Our defences are speed, local-first trust, the dealer/CA channel, and proof of lift.
- Price alone won't beat Vyapar's 3-year plan (Appendix A). The retention value has to justify the price.

---

## 4. Target Customers & Personas

### 4.1 Ideal customer profile (launch)
| | Wedge A: Urban/suburban "super-kirana" | Wedge B: High-udhaar Tier-2/3 kirana |
|---|---|---|
| Regular households | 250–600 | 150–400 |
| Annual turnover | ₹15L–₹1.5Cr | ₹10L–₹80L |
| Hardware | Has a PC or will buy one; thermal printer; often a scanner | Often needs a dealer-supplied PC |
| Main pain | Staples leaking to quick commerce/DMart | Udhaar chaos, renewal fatigue |
| Buying trigger | Keep top families; faster checkout | "Ek baar kharido"; clean udhaar; CA-ready exports |
| Likely buying pattern of customers | Top-up + weekly | **Monthly ration list near salary day** |

**Excluded at launch:** stores without a PC that won't buy one, multi-store chains, pharmacy/restaurant verticals, and Windows 7/8 machines.

### 4.2 Personas
- **Ramesh, owner (42–55).** Spends 5 minutes each morning on the Suggestion Queue and sends 10–15 messages. Watches cash/UPI/udhaar totals and low stock. Wants to feel that "the data is mine" and to pay no renewal.
- **Aman, counter helper (20–30).** Bills during rush hour with the keyboard, scanner and scale. Searches "chini", not "sugar". Speed matters more than anything else to him.
- **Priya, regular household buyer (30–50).** Happy to get one polite, useful message a fortnight from a shop she trusts. Leaves at the first sign of spam.
- **Mehta ji, the shop's CA.** Wants clean GSTR-1/CMP-08/GSTR-4 data and Tally import. If he recommends us, it carries weight.
- **Dealer (POS/computer shop).** Sells PC + printer + scanner bundles and does installs. Wants margin and no renewal complaints.

---

## 5. Goals, Non-Goals & Success Metrics

### 5.1 Goals
- **G1:** Make counter billing at least as fast as paper for a 6-item mixed loose/packed bill.
- **G2:** Make udhaar and the daily cash/UPI close accurate and quick.
- **G3:** Prove and deliver **incremental** staple revenue from regular households, measured against a holdout.
- **G4:** Be trusted: data stays local and encrypted, the shop is never locked out, statutory compliance is always current.

### 5.2 Non-goals (v1)
- No cloud account, cloud sync, or vendor-hosted customer data.
- No automated or bulk WhatsApp sending through unofficial methods (browser automation, scraping).
- No A2P SMS (TRAI DLT registration ~₹5,900 plus template friction).
- No payment gateway or lending.
- No online storefront or marketplace (ONDC etc.).
- No voice billing during rush hour.

### 5.3 North-star metric
**Incremental retained staple revenue per store per month**

$$
\text{IRR} = (\,p_{\text{nudged}} - p_{\text{holdout}}\,) \times N_{\text{due}} \times \overline{B}
$$

where:
- \(p\) = share of due households that bought the due staple *at this store* within 14 days of the predicted date,
- \(N_{\text{due}}\) = due households per month,
- \(\overline{B}\) = average staple basket value.

### 5.4 Metric definitions & targets

Targets marked *H* are hypotheses to be calibrated in Phase 0 before MVP-0 starts.

| ID | Metric | Definition | Target |
|---|---|---|---|
| M1 | **Replenishment lift** | \(p_{\text{nudged}} - p_{\text{holdout}}\) (§8.7) | ≥ +8 pp *H* |
| M2 | Prediction quality vs baseline | Share of next purchases within **±20% of that household's own cycle**, compared with the naive "same as last interval" baseline | Model ≥ baseline + 10 pp; also report MAE (days) |
| M3 | Household link rate | Share of **staple revenue** on bills linked to a household | ≥ 50% by week 8 (kill < 40%) |
| M4 | Opt-out rate | Households opting out ÷ households messaged, per quarter | < 3% |
| M5 | Checkout speed | Median time, 6-item mixed bill, after setup | < 25 s |
| M6 | Owner engagement | Days per week the queue is reviewed and ≥1 message sent | ≥ 4 |
| M7 | Store retention | Stores billing on ≥ 5 days/week at month 6 | ≥ 80% (pilot cohort, by consented export) |
| M8 | Udhaar accuracy | Ledger balance = Σ(udhaar bills) − Σ(receipts) | 100% (invariant, automated test) |

> [!WARNING]
> Raw "conversion" (bought within N days of a message) **must not** be used as a success metric or a marketing claim. In simulation, a message with zero effect still produces ~34% "conversion" for monthly staples (Appendix B).

---

## 6. Product Principles
1. **The counter comes first.** Nothing slows billing. Retention features live in the morning queue, not in the rush.
2. **Measure, don't assume.** Every nudge flow has a holdout, and the app shows the owner the lift honestly, including when it's zero.
3. **One household, one message.** Combine due staples into a single basket message. Never send a message per item.
4. **The owner always presses Send.** No automated sending from the shop's personal or business WhatsApp.
5. **Never lock the shop out.** Billing, data access and statutory compliance never depend on renewal.
6. **Simple before smart.** Ship the median baseline first; add complexity only if it beats the baseline on M2.
7. **Hindi first, plain language.** No jargon. Big targets. Every action has a keyboard shortcut.

---

## 7. Functional Requirements

Priority: **P0** = required for the pilot build (MVP-0) · **P1** = required for general availability (MVP-1) · **P2** = later.

### 7.1 Setup & Onboarding
| ID | Requirement | Pri | Acceptance criteria |
|---|---|---|---|
| FR-ON-1 | Offline installer with a pre-flight check (OS version, 64-bit, WebView2, disk, RAM) | P0 | Clear Hindi error if Win7/8/32-bit; install < 5 min |
| FR-ON-2 | Store profile: name, address, phone, language, tax mode, GSTIN (if any), merchant UPI VPA | P0 | GSTIN validated by checksum; tax mode can be changed later with a warning |
| FR-ON-3 | Seed catalog: top-25 staple groups + common SKUs (loose & packed) with HSN/GST | P0 | Owner can be billing within 30 min using the seed |
| FR-ON-4 | Import customers & opening udhaar balances from CSV/Excel (Vyapar/Khatabook exports) or quick manual entry | P0 | 100 customers imported < 10 min |
| FR-ON-5 | **Encryption recovery key**: generated, printed, and verified by re-entry during onboarding | P0 | Onboarding can't finish until the key is verified |
| FR-ON-6 | Guided tour (billing, udhaar, queue), Hindi voice-over video links | P1 | — |
| FR-ON-7 | Hardware wizard: printer test (raster Hindi), scale port/brand detection, scanner test | P0 (1 scale brand) / P1 (more brands) | Test receipt prints in Hindi; scale reading appears live |

### 7.2 Counter Billing
| ID | Requirement | Pri | Acceptance criteria |
|---|---|---|---|
| FR-BL-1 | Type-ahead search across name, regional alias, romanized & Devanagari ("chini", "चीनी", "shakkar") | P0 | Top-3 contains the intended SKU for ≥ 95% of a 300-query test set; < 50 ms |
| FR-BL-2 | Barcode scan with scanner-burst detection; repeat scan increments qty with a beep | P0 | No mis-entry into the search box during a scan |
| FR-BL-3 | Loose items by weight, by count, or **by amount** ("₹50 ki chini" → grams at the current rate, with a rounding rule) | P0 | Qty stored in integer base units; rounding rule shown |
| FR-BL-4 | Weighing-scale capture on hotkey (F8) via RS-232/USB-serial, per-brand parser profiles | P0 (1 brand) / P1 (3–4 brands) | Reading lands in qty < 500 ms; stale/unstable reading rejected |
| FR-BL-5 | Bulk-to-loose stock conversion (buy a 50 kg sack, sell grams) | P0 | Stock in base units reconciles |
| FR-BL-6 | Multi-MRP batches; quick-pick when two batches share a barcode | P1 | — |
| FR-BL-7 | Expiry dates for perishables, with an alert window | P2 | — |
| FR-BL-8 | Frequent-items grid and per-household "usual basket" quick-add | P1 | — |
| FR-BL-9 | Hold/park bills (several customers at once) | P0 | ≥ 5 parked bills |
| FR-BL-10 | Returns & exchanges; credit notes for GST mode | P1 | Stock and udhaar adjust correctly |
| FR-BL-11 | Bill-level discount, round-off to the rupee (logged to a round-off account) | P0 | — |
| FR-BL-12 | **Raster thermal printing** (58/80 mm ESC/POS) so Indic scripts print on any printer; auto-cut; cash-drawer kick | P0 | Hindi receipt prints legibly on the 3 most common printer models in pilot stores; < 4 s |
| FR-BL-13 | A4/PDF invoice; share the PDF on WhatsApp by deep link | P1 | — |

### 7.3 Payments & Udhaar
| ID | Requirement | Pri | Acceptance criteria |
|---|---|---|---|
| FR-PY-1 | Dynamic UPI QR for the exact bill amount using the store's **merchant VPA**, on a second screen or printed receipt | P0 | Scans in GPay/VoxPayment/Paytm with the amount pre-filled |
| FR-PY-2 | **One-key payment confirmation** ("UPI mila" / "Cash mila") | P0 | Adds ≤ 1 s to checkout |
| FR-PY-3 | Split payment: cash + UPI + udhaar | P0 | Sum equals bill total |
| FR-PY-4 | Udhaar ledger: per-household balance, aging (0–15 / 16–30 / 30+ days), partial settlements, soft credit limit with owner PIN override | P0 | M8 invariant holds under random-operation testing |
| FR-PY-5 | Udhaar bills **must** be linked to a household | P0 | Can't save an unlinked udhaar bill |
| FR-PY-6 | Udhaar payment reminder: WhatsApp deep-link with balance and the shop's UPI link | P0 | — |
| FR-PY-7 | Daily close: expected vs counted cash, UPI total, udhaar issued/collected | P0 | — |
| FR-PY-8 | Optional **Android companion: UPI notification relay**. Reads the merchant app's payment notification (with permission) and sends it over the paired LAN link to auto-confirm a pending bill | P2 | Opt-in; match by amount + time window; owner can override |

### 7.4 Inventory & Purchases
| ID | Requirement | Pri | Acceptance criteria |
|---|---|---|---|
| FR-IN-1 | Real-time stock decrement; every change written as a stock movement | P0 | Stock = Σ movements (invariant) |
| FR-IN-2 | Purchase entry from suppliers (with GST ITC fields in regular mode) | P0 | — |
| FR-IN-3 | Supplier ledger (payables) | P1 | — |
| FR-IN-4 | Low-stock alerts per item | P0 | — |
| FR-IN-5 | Damage/loss/self-use adjustments with a reason code and audit trail | P0 | — |
| FR-IN-6 | Reorder suggestions that combine current stock with upcoming predicted household demand (next 14 days) | P2 | — |

### 7.5 Households (Customer Profiles)
| ID | Requirement | Pri | Acceptance criteria |
|---|---|---|---|
| FR-HH-1 | Household with a primary phone + extra family phones (all map to one household) | P0 | Lookup by any phone's last 4 digits < 3 s |
| FR-HH-2 | Linking at the counter: last-4-digit search, "Top 20 regulars" tiles, recent-households strip | P0 | Median link time ≤ 3 s |
| FR-HH-3 | Fields: name, phones, family size (optional), language, address note, credit limit, tags, notes | P0 | — |
| FR-HH-4 | **Consent capture**: billing notice acknowledged; **separate** WhatsApp-reminder opt-in; versioned consent log | P0 | Reminders can't be sent without an opt-in record |
| FR-HH-5 | Merge duplicates (history, udhaar, consents combined; audit-logged) | P0 | No data loss; balances equal the pre-merge sum |
| FR-HH-6 | Timeline: purchases, payments, messages sent, predictions | P0 | — |
| FR-HH-7 | Erase/anonymize (see §10.2 rules) | P0 | — |

### 7.6 Replenishment & Suggestion Queue (see §8, §9)
| ID | Requirement | Pri |
|---|---|---|
| FR-RP-1 | Staple-group mapping of SKUs into canonical groups with base units | P0 |
| FR-RP-2 | Next-purchase prediction per household × staple group (baseline + confidence) | P0 |
| FR-RP-3 | Monthly-ration-day detector | P1 |
| FR-RP-4 | Missed-cycle (possible leakage) detection & win-back list | P1 |
| FR-RP-5 | Morning Suggestion Queue with one combined basket per household | P0 |
| FR-RP-6 | Holdout assignment & lift dashboard | P0 |
| FR-RP-7 | "Order from nudge" pending-order queue | P1 |
| FR-RP-8 | Owner controls: pause household/item, change lookahead, manually set a cycle | P0 |
| FR-RP-9 | "Why this suggestion?" explanation (last purchases, cycle used) | P0 |
| FR-RP-10 | Festival calendar adjustments (yearly data file) | P2 |

### 7.7 GST & Accounting (see §10.3)
| ID | Requirement | Pri |
|---|---|---|
| FR-TX-1 | Unregistered mode: cash memo | P0 |
| FR-TX-2 | Composition mode: Bill of Supply; CMP-08 quarterly summary; GSTR-4 annual data | P0 |
| FR-TX-3 | Regular mode: tax invoice with HSN, CGST/SGST/IGST; GSTR-1 JSON/Excel export incl. HSN summary; GSTR-3B summary | P1 |
| FR-TX-4 | Effective-dated GST rates per HSN; bills use the rate valid on the bill date | P0 |
| FR-TX-5 | Invoice series per financial year (unique, ≤ 16 chars) | P0 |
| FR-TX-6 | Tally-compatible XML export of sales, purchases, receipts | P1 |
| FR-TX-7 | Reports: daybook, sales by item/category, P&L (simple), udhaar aging, stock valuation | P0 (basic) / P1 (full) |
| FR-TX-8 | Read-only CA export bundle (one file per period) | P1 |

### 7.8 Data Safety & Admin
| ID | Requirement | Pri |
|---|---|---|
| FR-AD-1 | Users & roles: Owner (all), Helper (billing only; no udhaar edits, deletes or reports), PIN login | P0 |
| FR-AD-2 | Audit log of deletions, edits to past bills, stock/udhaar adjustments, merges, erasures | P0 |
| FR-AD-3 | Automatic local snapshots every 2 h + on close; rolling 14 days | P0 |
| FR-AD-4 | Encrypted backup to USB/external drive; reminder if no backup in 7 days | P0 |
| FR-AD-5 | Encrypted backup to an owner-chosen cloud folder (encrypted before it leaves the PC) | P1 |
| FR-AD-6 | Restore wizard (from snapshot/backup), tested on every release | P0 |
| FR-AD-7 | Signed update packages; offline install from USB (dealer-delivered) | P0 |

### 7.9 Phone Companion & Multi-Counter
| ID | Requirement | Pri |
|---|---|---|
| FR-MC-1 | Android companion app paired by QR (desktop IP + one-time token + certificate fingerprint; certificate pinning). Shows the Suggestion Queue and sends nudges from the owner's phone | P2 |
| FR-MC-2 | Second billing counter as a thin client against the desktop (primary-server model; desktop authoritative) | P2 |
| FR-MC-3 | Offline queue on the thin client if the LAN drops, with conflict prompts on reconnect (no automatic merge of money/stock) | P2 |

---

## 8. Replenishment Engine Specification

### 8.1 What we predict
**The date a household will next buy a staple group at this store.** Households keep safety stock and buy before they run out, so repurchase is what we can actually observe. "Depletion" appears only in customer-facing wording.

### 8.2 Canonical staple groups
- Each SKU optionally maps to a `staple_group` with a base unit (g, ml, count) and `base_qty` per sell unit.
- Seed set (≈25): Atta, Rice (by type), Sugar, Edible oil (mustard / sunflower / groundnut / refined), Toor/Moong/Chana/Urad dal, Besan, Salt, Tea, Coffee, Ghee, Detergent powder/bar, Bath soap, Toothpaste, Milk (if sold), Paneer, Poha, Suji.
- Loose and packed variants of the same staple share a group but may have **different HSN/GST** (e.g. loose vs pre-packaged labelled cereals/pulses).

### 8.3 Pre-processing
1. Merge purchases of the same group by the same household within **2 days** into one purchase (top-ups).
2. Convert quantities to base units.
3. For each consecutive pair, compute **days per base unit**: \(d_i = (t_{i+1} - t_i) / Q_i\).
4. **Gap flags.** If an interval is > 2.5× the household's running median interval, mark it `long_gap` (likely leakage or travel). Exclude it from the rate and count it toward the leakage history.

### 8.4 Baseline predictor (P0)
- \(\hat d\) = median of the last ≤ 5 valid \(d_i\).
- Predicted next purchase: \(\hat t = t_{\text{last}} + Q_{\text{last}} \times \hat d\).
- Implied cycle: \(C = Q_{\text{last}} \times \hat d\) days.

### 8.5 Confidence & cold start
| Valid intervals | Coefficient of variation of intervals | Confidence | Behaviour |
|---|---|---|---|
| 0 (≤ 1 purchase) | — | None | No suggestion unless the owner sets a manual cycle or "monthly ration" |
| 1 (2 purchases) | — | Draft | Shown greyed: "Verify before sending" |
| ≥ 2 | > 0.45 | Low | Shown, not pre-selected |
| ≥ 3 | 0.25–0.45 | Medium | Pre-selected |
| ≥ 4 | ≤ 0.25 | High | Pre-selected |

Optional cold-start helper: a family-size × default-cycle table, shown as an owner-editable suggestion and never auto-sent.

### 8.6 Monthly-ration detector (P1)
If **≥ 3 of the last 4** basket purchases (any staple) fall within ±3 days of the same day-of-month, the household is in **Ration mode**. Its staple predictions then snap to the next occurrence of that window, overriding the rate model. This is expected to cover a large share of Wedge B customers.

### 8.7 Holdout & lift measurement (P0, non-negotiable in pilot)
- Each time a household becomes **due**, assign it to *treatment* or *holdout* by a deterministic hash of `(household_id, due_cycle_id, store_salt)`. Default holdout is **15%**.
- Holdout baskets **do not appear** in the queue. They're logged with their predicted date.
- Outcome: did the household buy any due staple group at this store within **[ŷ − 7, ŷ + 14] days**?
- The lift dashboard shows nudged vs holdout repurchase rates, the difference with a confidence interval, and estimated ₹ retained. With fewer than 100 holdout outcomes it shows "not enough data yet".
- After the pilot, the owner can lower the holdout to 5% but not to 0% in the default build. This keeps measurement honest for marketing claims.

### 8.8 Missed-cycle / leakage detection (P1)
- Flag `possible_leakage` when today > \(\hat t\) + max(7 days, 0.5 × C) and no purchase of the group has happened.
- Win-back list: households with ≥ 2 groups in `possible_leakage`. Uses a separate gentle template ("Bahut din se aapse mulaqat nahi hui…").
- Don't let leakage gaps distort the rate (§8.3, step 4).

### 8.9 Basket consolidation
- A household's basket = all groups with \(\hat t\) inside [today, today + L], where L defaults to 7 days (configurable 5–10).
- Suggested quantity = the household's last quantity for that group (editable).
- Frequency: at most **one replenishment message per 14 days** and **2 per calendar month** per household (hard caps). Win-back messages count toward the cap.

### 8.10 Model governance
- Every night, compute M2 for the model and for the naive baseline over the last 90 days. If the model doesn't beat the baseline, the app falls back to the baseline automatically.
- Any new model (EW-median, IQR filtering, BG/NBD-style "still active" score) ships only if it beats the current model on M2 across pilot data.

### 8.11 Performance
- Full nightly recompute for 1,000 households × 25 groups × 3 years of bills: < 5 s on a reference PC (4 GB, dual-core).
- Queue opens in < 1 s.

---

## 9. Messaging Specification

### 9.1 Channels
| Channel | Phase | Cost | Notes |
|---|---|---|---|
| WhatsApp click-to-send (`whatsapp://send` → WhatsApp Desktop; `wa.me` fallback) from the shop's own number | MVP | ₹0 | The owner reviews and presses Send. No automation |
| WhatsApp from the owner's phone via the companion app | P2 | ₹0 | Same caps |
| WhatsApp Business Cloud API connector | P2+ (opt-in add-on) | Marketing ≈ ₹0.86 + 18% GST per delivered message (Meta list rate, Oct 2026) + BSP fee | Replenishment templates are classified as **Marketing**. Show the cost before every batch |
| SMS | Not planned | — | DLT friction; revisit only on demand |

### 9.2 Suggestion Queue UX (morning flow)
1. Open the queue. It shows N households due (High/Medium confidence pre-selected), each with a combined basket.
2. Each row shows name, basket (e.g. "Cheeni 2 kg · Sarson tel 1 L · Atta 10 kg"), confidence, last visit, and udhaar balance.
3. Press Enter on a row to open WhatsApp with the pre-filled message. The owner presses Send, the row is marked "sent", and the next row is focused.
4. Target: **≤ 10 s per household** including the WhatsApp hand-off.
5. Rows can be skipped, snoozed (3/7 days) or paused (household/item).

### 9.3 Templates (Hindi default; owner-editable; per-language variants)
Delivery wording appears **only if** the store has enabled home delivery in settings.

- **Replenishment (with delivery):**
  > Namaste {name} ji 🙏 {store} se. Hisaab se aapke ghar ka {basket} jaldi khatam ho sakta hai. Kal bhijwa dein? "Haan" likh dijiye. Messages band karne ke liye "STOP" likhein.
- **Replenishment (no delivery):**
  > Namaste {name} ji 🙏 {store} se. Aapka {basket} jaldi khatam hone wala hoga — dukaan par taiyaar rakha hai. Messages band karne ke liye "STOP" likhein.
- **Win-back:**
  > Namaste {name} ji, {store} se. Kaafi din se aapse mulaqat nahi hui — sab theek? Kuch chahiye ho to bata dijiye. ("STOP" = messages band)
- **Udhaar reminder** (separate category, not counted toward replenishment caps; max 1 per 7 days):
  > Namaste {name} ji, {store} mein aapka baaki ₹{balance} hai. UPI se bhej sakte hain: {upi_link}. Dhanyavaad 🙏

### 9.4 Guardrails
- Only households with a WhatsApp opt-in record can receive replenishment or win-back messages.
- Hard caps (§8.9); quiet hours **21:00–09:00** (sending locked).
- **STOP handling:** the owner marks "Opted out" with one key from the household row or the queue. This is enforced immediately and logged.
- **Non-responder suppression:** after 3 consecutive unanswered nudges with no purchase, pause the household for 60 days. This reduces exposure to WhatsApp's caps on unanswered messages.
- Show a weekly "messages sent this week" counter with a soft warning above 150, because WhatsApp's own limits aren't published.

### 9.5 Replies & orders (P1)
- Replies arrive in WhatsApp, not in KiranaPulse. The queue row offers **"Order aaya"**, which turns the basket into a **pending order** (draft bill + optional delivery slot).
- Pending-order list: *new → packed → delivered/collected → billed*. The bill links back to the nudge for attribution.

---

## 10. Regulatory & Compliance Requirements

### 10.1 DPDP Act 2023 & Rules 2025 (substantive duties from 13 May 2027)
**Roles:** the **shop is the Data Fiduciary**. KiranaPulse (vendor) is **not** a processor by default because it never receives data. It **becomes a processor** whenever its staff access a shop's data (remote support, migration, setup).

| ID | Requirement | Pri |
|---|---|---|
| CR-DP-1 | Plain-language notice (Hindi + regional) at household creation and as a printable counter poster: what is stored, why, the shop's grievance contact, how to withdraw | P0 |
| CR-DP-2 | Separate, versioned consent records for (a) billing/udhaar notice and (b) WhatsApp reminders | P0 |
| CR-DP-3 | Withdrawal as easy as giving consent (one key; immediate effect) | P0 |
| CR-DP-4 | Access/correction: print or share a household's own data summary | P1 |
| CR-DP-5 | Erasure per §10.2 | P0 |
| CR-DP-6 | Security: SQLCipher (AES-256) at rest, PIN roles, audit log, encrypted backups | P0 |
| CR-DP-7 | **Breach workflow:** a "PC lost / stolen / virus" guided checklist that records the incident, explains when to notify the Data Protection Board and affected households, and generates draft notices | P1 |
| CR-DP-8 | Vendor support policy: remote sessions only with in-app owner approval; session logged; no data export by staff; data processing agreement (DPA) included in the licence terms | P0 |
| CR-DP-9 | No telemetry containing personal or business data. Any opt-in usage ping carries only an anonymous install ID, version and feature counters | P0 |

The term "DPDP-Lite" is **not** to be used anywhere; it implies a legal tier that doesn't exist.

### 10.2 Erasure vs statutory retention
| Data | On erasure request |
|---|---|
| Name, phones, address, notes, predictions, message log, consents (after recording the withdrawal) | Deleted, or anonymized to `HH-xxxx` |
| B2C invoices (unregistered buyer, < ₹50,000) | Kept for tax, with household identity removed (no name required on these invoices) |
| B2B invoices (buyer GSTIN) | **Retained as is** for 72 months from the due date of that year's annual return (CGST s.36; DPDP s.8(7) allows retention required by law) |
| Outstanding udhaar | **Erasure deferred** until settled or written off (legitimate use). Owner sees the reason |

### 10.3 GST
- Three modes (FR-TX-1..3). Composition covers Bill of Supply + CMP-08 + GSTR-4 data.
- **Statutory updates are free for the life of the licence.** That covers GST rate tables, HSN changes, return/export schema changes and invoice-rule changes, delivered as signed data packs online or by USB through the dealer. They're never part of a paid pass.
- Rates are effective-dated (GST 2.0 changes from 22 Sep 2025 are pre-loaded).
- Records are kept for at least 72 months; the app warns before deleting any statutory data.
- E-invoicing (₹5 Cr AATO threshold) is out of scope for the ICP; revisit if larger stores adopt.

### 10.4 Other
- **WhatsApp Business policy:** opt-in required, no automation of consumer WhatsApp clients, honour opt-outs.
- **UPI:** use a merchant VPA (zero MDR for UPI P2M). No collect requests.
- **Legal Metrology:** the scale integration reads verified scales and never alters a weight; manual weight overrides are logged.

---

## 11. Non-Functional Requirements

| Area | Requirement |
|---|---|
| **Supported OS** | Windows 10 22H2 64-bit and Windows 11. WebView2 receives updates on Win10 until at least Oct 2028; plan the Win10 sunset for 2028. **Not supported:** Win7/8, 32-bit |
| **Reference hardware** | 4 GB RAM, dual-core, SSD recommended, 10 GB free. Total memory (Rust core + WebView2) < 300 MB in normal use |
| **Start-up** | Cold start to billing screen < 4 s on reference hardware |
| **Billing latency** | Search < 50 ms; add line < 100 ms; save + print start < 1 s |
| **Scale** | 50k SKUs, 5k households, 1M bill lines with no visible slowdown |
| **Offline** | All features except optional cloud-folder backup, updates and the WhatsApp API work with no internet, indefinitely |
| **Durability** | SQLite WAL with `synchronous=FULL` on bill commit; no committed bill lost on power cut (tested with 500 forced power-off cycles in CI hardware tests) |
| **Money** | Integer paise everywhere; quantities in integer base units; documented rounding |
| **Security** | SQLCipher AES-256; key derived from the owner passphrase + recovery key; PIN roles; signed updates (Ed25519); no listening ports unless the companion/multi-counter feature is enabled |
| **Localization** | MVP-0: Hindi + English. MVP-1: + 1 regional (Telugu or Marathi, decided by pilot geography). P2: Tamil, Kannada, Gujarati, Bengali, Malayalam, Punjabi |
| **Accessibility** | Scalable fonts, high contrast, full keyboard operation, touch targets ≥ 44 px |
| **Installer size** | < 40 MB (excluding optional language/voice packs) |
| **Updates** | On-demand check; offline USB install; rollback to previous version; data migrations reversible from snapshot |

---

## 12. Technical Architecture & Data Model

### 12.1 Architecture
```mermaid
flowchart LR
    subgraph PC["Shop PC (Windows)"]
        UI["UI: WebView2 + Svelte/React"] <--> CORE["Rust core (Tauri v2)"]
        CORE <--> DB[("SQLite WAL + SQLCipher")]
        CORE --> PRN["Printer (ESC/POS raster)"]
        CORE <--> SCL["Scale (RS-232/USB-serial)"]
        CORE --> WA["WhatsApp Desktop (deep link)"]
        CORE --> BK["Snapshots / USB backup"]
    end
    subgraph LAN["Shop Wi-Fi (P2, opt-in)"]
        PH["Android companion (QR-paired, cert-pinned)"]
        C2["2nd counter thin client"]
    end
    CORE <-. "TLS (pinned self-signed)" .-> PH
    CORE <-. "TLS (pinned self-signed)" .-> C2
```

**Key decisions**
- **Tauri v2 + Rust core.** Small footprint and native serial/printer access. The UI is a web front-end in WebView2.
- **Raster printing** for every receipt, so Indic scripts work on firmware without Indic fonts.
- **Search:** trigram index over SKU names + an alias table (romanized/Devanagari/regional), plus a transliteration layer. The alias table grows from pilot search logs.
- **Phone access: no `.local`/browser PWA.** A small Android app pairs via QR and pins the desktop's self-signed certificate.
- **Multi-counter: primary-server, not CRDT.** The desktop is authoritative for money and stock.
- **Licensing:** Ed25519-signed offline licence file bound to a tolerant hardware fingerprint. 2 self-service transfers + a 14-day grace period on hardware change. **Licence checks never block billing or data export.**

### 12.2 Data model (core tables)
Money is in `*_paise` (INT64). Quantities are in `*_bu` (integer base units).

| Table | Key columns |
|---|---|
| `store` | id, name, address, gstin, tax_mode, upi_vpa, lang, grievance_contact |
| `users` | id, name, role [owner/helper], pin_hash |
| `households` | id, name, family_size, lang, address_note, credit_limit_paise, tags, delivery_ok, status [active/opted_out/anonymized], created_at |
| `household_phones` | phone **UNIQUE**, household_id, is_primary |
| `consents` | id, household_id, purpose [billing_notice/wa_reminders], action [grant/withdraw], notice_version, at, by_user |
| `staple_groups` | id, name, base_unit [g/ml/count], default_cycle_days |
| `products` | id, name, aliases, barcode, staple_group_id, base_qty_bu, sell_unit, is_loose, hsn, active |
| `tax_rates` | hsn, rate_bp, cess_bp, effective_from, effective_to |
| `batches` | id, product_id, mrp_paise, price_paise, expiry_date |
| `stock_movements` | id, product_id, batch_id, qty_bu (±), reason [sale/purchase/adjust/return/convert], ref_id, at, by_user |
| `suppliers` | id, name, gstin, phone |
| `purchases`, `purchase_lines` | supplier, invoice no/date, lines with qty, cost, tax |
| `invoice_series` | id, fy, prefix, next_no |
| `bills` | id, series_id, bill_no, household_id, tax_mode, subtotal/tax/roundoff/total_paise, status, created_at, by_user |
| `bill_lines` | bill_id, product_id, batch_id, qty_bu, price_paise, tax_rate_bp, line_total_paise |
| `payments` | id, bill_id (nullable), household_id, mode [cash/upi/udhaar_settle], amount_paise, at |
| `udhaar_ledger` | id, household_id, bill_id/payment_id, debit_paise, credit_paise, at |
| `returns`, `credit_notes` | linked to original bill |
| `predictions` | household_id, staple_group_id, method [baseline/ration/manual], predicted_date, cycle_days, confidence, status [ok/due/possible_leakage/paused], computed_at |
| `due_events` | id, household_id, due_cycle_id, groups_json, predicted_date, arm [treatment/holdout], outcome [bought/not], outcome_bill_id |
| `nudges` | id, due_event_id, household_id, template_id, channel, sent_at, by_user |
| `orders` | id, nudge_id, household_id, status [new/packed/delivered/billed], bill_id |
| `audit_log` | id, entity, entity_id, action, before_json, after_json, at, by_user |
| `snapshots` | id, path, at, checksum |
| `licence` | key_id, fingerprint, issued_to, transfers_used |

---

## 13. Pricing, Licensing & Go-to-Market

### 13.1 Pricing (working hypothesis; test in Phase 0)
| Item | Price (excl. GST) | Includes |
|---|---|---|
| **KiranaPulse licence** | **₹8,999 one-time** (test ₹6,999 / ₹8,999 / ₹11,999) | Perpetual use of the installed version; **lifetime security patches and statutory GST/compliance packs**; 2 years of feature updates; 2 hardware transfers |
| **Plus pass** (optional, from year 3) | ₹1,499/yr | New features, priority phone/WhatsApp support, new language packs. Declining it **never** affects billing, data, predictions or compliance |
| Setup & migration (by dealer or us) | ₹1,999 | Install, hardware wizard, top-500 SKU setup, khata/customer import (under a DPA) |
| Hardware bundle (dealer) | ₹13,999–15,999 | Licence + thermal printer + scanner (+ PC separately) |
| WhatsApp API connector (P2+) | ₹999/yr + Meta pass-through | Opt-in; cost preview per batch |

**Commercial guardrails**
- Don't claim "cheaper than SaaS over 3 years" (Vyapar's 3-year plan costs about the same). Claim: **"No renewal needed to keep billing, filing GST, and using your data — ever."**
- Retention claims in marketing must quote measured pilot lift (M1), with the method stated.

### 13.2 Unit economics (illustrative, to validate)
- Net per licence after a 20–25% dealer commission: ~₹6,750–7,200.
- Revenue levers: licences, setup fees, hardware margin, Plus-pass attach rate (model at 30% / 50%), API connector.
- Cost drivers: vernacular phone support, catalog maintenance, statutory pack maintenance (an ongoing obligation we're committing to).

### 13.3 Go-to-market
1. **POS & computer dealers (primary).** 20–25% commission, bundle SKUs, a dealer portal for licence issue/transfer, and USB update kits for statutory packs.
2. **CAs & GST practitioners.** Free CA export reader; referral fee; CA-facing demo of GSTR/CMP-08/Tally exports.
3. **Vernacular content.** YouTube/WhatsApp demos built around the morning queue and the **lift dashboard** ("is mahine 23 parivaar wapas aaye jo shayad kahin aur chale jaate").
4. **Pilot cohort:** 25–30 stores — 15 Wedge A (e.g. Hyderabad/Pune/Jaipur suburbs) and 15 Wedge B. Free licence in exchange for consented metric exports and interviews.

---

## 14. Roadmap & Stage Gates

```mermaid
flowchart LR
    P0["Phase 0: Validation (6 weeks, no code)"] -->|"Gate A"| M0["MVP-0: Pilot build (~4 months)"]
    M0 -->|"Gate B"| M1["MVP-1: General availability (~3 months)"]
    M1 -->|"Gate C"| P2["Phase 2: Companion & intelligence"]
    P2 --> P3["Phase 3: Multi-counter & ecosystem"]
```

**Team assumption:** 1 PM, 1 designer, 4 engineers (2 Rust/core, 1 front-end, 1 hardware/printing/QA-automation), 1 QA, 2 vernacular support/onboarding staff from MVP-0. Timelines scale with team size; re-plan if smaller.

### Phase 0: Validation (6 weeks, no code)
- 20–25 owner interviews: willingness to pay at three price points, Plus-pass intent, how customers buy (ration vs top-up), WhatsApp habits, hardware census.
- **Concierge pilot (5–10 stores):** take existing bill/khata exports, compute baseline predictions in a spreadsheet, have owners send `wa.me` nudges, **hold out 20%**, and measure repurchase, replies, opt-outs and owner time.
- Linking test: share of staple revenue attributable to a phone number in 3 stores.
- **Gate A (all required):** measured lift ≥ +5 pp (directional); linking ≥ 40%; opt-outs < 3%; ≥ 60% of owners would pay ≥ ₹6,999.

### MVP-0: Pilot build (~4 months) — all P0 requirements
Billing (raster print, 1 scale brand, scanner), udhaar, UPI QR + manual confirm, inventory & purchases, households + consent, unregistered & composition GST, baseline predictor, Suggestion Queue, holdout & lift dashboard, snapshots/USB backup, SQLCipher + recovery key, Hindi + English.
- **Gate B (after 8–10 weeks of pilot use):** M1 ≥ +8 pp (or the Gate-A-calibrated target) with a confidence interval excluding 0 across the pooled cohort; M3 ≥ 50%; M5 < 25 s; M6 ≥ 4 days/week; no data-loss incidents.

### MVP-1: General availability (~3 months) — all P1 requirements
Regular GST + GSTR-1 + Tally XML, returns/credit notes, 3–4 scale brands, ration-day detector, leakage/win-back, order-from-nudge queue, cloud-folder backup, 1 regional language, breach workflow, dealer portal.
- **Gate C (6 months post-GA):** M7 ≥ 80%; Plus-pass intent ≥ 30%; support cost per store within budget.

### Phase 2: Companion & intelligence
Android companion (queue + nudges + UPI notification relay), festival calendar, demand-linked reorder drafts, 6 more languages, model upgrades (only if they beat the baseline), WhatsApp API connector.

### Phase 3: Multi-counter & ecosystem
Primary-server multi-counter, complementary-item suggestions, offline voice search for quiet-hour queries (Vosk; ~50 MB models, ~300 MB RAM), optional e-invoicing.

**Explicitly deferred until proven necessary:** CRDT sync, rush-hour voice billing, SMS, online storefront.

---

## 15. Risks & Kill Criteria

| # | Risk | L | I | Mitigation | Kill / pivot trigger |
|---|---|---|---|---|---|
| R1 | Nudges show no incremental lift | M | **Critical** | Holdout from day 1; ration detector; better templates; target top-value households | Gate B lift CI includes 0 → reposition as an "offline POS + udhaar" product without the premium |
| R2 | Low household linking for cash customers | H | H | Mandatory on udhaar; last-4 lookup; regular tiles; usual-basket quick-add | Linking < 40% at week 8 |
| R3 | WhatsApp limits on unanswered messages hit shop numbers | M | H | Hard caps, non-responder suppression, weekly counter, combined baskets, no automation | Any pilot number restricted → cut caps and review templates |
| R4 | Owner abandons the morning queue | M | H | ≤ 10 s per household; ≤ 15 rows default; queue preview on the billing screen | M6 < 3 days/week for 4 weeks |
| R5 | Competitors (Vyapar, payment apps) copy the feature | M | H | Speed, local trust, dealer/CA channel, published lift evidence | — |
| R6 | Piracy | H | M | Ed25519 licences; dealer-delivered setup/support; statutory packs via a licensed channel | — |
| R7 | Forgotten passphrase → data loss | M | H | Verified recovery key at onboarding; dealer recovery-key reminder | — |
| R8 | Power cut / disk failure | M | H | WAL + FULL sync, 2-hourly snapshots, USB backup nags, tested restore | — |
| R9 | Vendor support becomes a DPDP processor liability | M | M | DPA, owner-approved logged sessions, no export | — |
| R10 | Statutory pack maintenance cost grows | M | M | Price it into the licence; automate schema tests against the GST offline tool | — |
| R11 | Old/pirated/malware-infected shop PCs | H | M | Pre-flight check; dealer-installed PCs; clear minimum spec | — |
| R12 | Indic printing too slow on cheap printers | L | M | Raster caching of static header; benchmark in pilot | — |

---

## 16. Open Questions
1. Final price point and Plus-pass attach assumptions (Phase 0).
2. Pilot regional language: Telugu (Hyderabad) or Marathi (Pune)?
3. Which scale brand first, and which 3 printer models? (Phase 0 hardware census.)
4. Catalog seed source and licensing (GS1 DataKart vs distributor lists vs crowd-sourced from pilots).
5. Should home delivery be in MVP-1 or left to the store's existing process?
6. Minimum holdout after the pilot: 5% or 10%?
7. Do we offer a free "Lite" (billing-only) tier to compete with free khata apps, or stay paid-only?

---

## 17. Appendices

### Appendix A: Cumulative cost of ownership (excl. GST, Nov 2026 list/offer prices)
| Product | Year 1 | Year 3 | Year 5 |
|---|---|---|---|
| KiranaPulse (no pass) | ₹8,999 | ₹8,999 | ₹8,999 |
| KiranaPulse (Plus pass from yr 3) | ₹8,999 | ₹10,498 | ₹13,496 |
| Vyapar Desktop Silver | ₹3,799 | ₹8,599 (3-yr plan) | ~₹16,197 |
| BillAmico Combo | ₹6,000 | ₹9,000 | ₹12,000 |
| BUSY Basic | ₹11,000 | ₹11,000+ | ₹11,000+ |
| TallyPrime Silver | ₹22,500 | ~₹31,500 | ~₹40,500 |

### Appendix B: Why raw conversion and ±7-day accuracy were dropped
I simulated 4,000 households per cycle length. Assumptions: household-specific cycles, interval coefficient of variation 0.25, 15% of cycles "leak" elsewhere, 7 purchases of history, and **a nudge with zero causal effect**.

| Cycle | Accuracy ±7 d (v3 EW-median+IQR) | Plain median | "Conversion" with zero effect |
|---|---|---|---|
| 7 d | 91% | 93% | 78% |
| 15 d | 71% | 74% | 57% |
| 30 d | 46% | 47% | 34% |
| 60 d | 26% | 26% | 19% |

Conclusions: raw conversion measures baseline repurchase, not value. ±7 days is too lenient for short cycles and too strict for long ones. EW-median + IQR doesn't beat a plain median on short histories. Hence M1 (holdout lift), M2 (relative accuracy vs baseline) and the baseline-first engine (§8).

### Appendix C: Customer-facing counter notice (Hindi draft)
> **Aapki jaankari, aapki dukaan mein.** Hum aapka naam aur mobile number sirf billing, udhaar hisaab, aur (aapki marzi ho to) WhatsApp par samaan ki yaad dilane ke liye is dukaan ke computer mein surakshit (encrypted) rakhte hain. Yeh kisi company ya internet server par nahi jaata. Reminder band karwane ya apni jaankari hatwane ke liye dukaan par bataayein ya WhatsApp par "STOP" likhein. Sampark: {owner_name}, {phone}.

### Appendix D: Sources
- Redseer: *Why India's Mass Grocery still leans on Kirana Stores* (Jan 2026); *Value Grocery Commerce* (Jun 2026)
- Chitrangana, *India's Kirana Retail Must Transform by 2030* (FICCI / Invest India data)
- Indian Retailer (Oct 2026) on quick-commerce GMV; NielsenIQ via TradingView/Rediff (Sep 2026) on channel shares
- Meta WhatsApp India rates as reported by theautomate.ai / ConvoBox / AiSensy (Oct–Nov 2026); Meta template categorisation docs; TechCrunch (Oct 2025) on unanswered-message caps
- Vyapar (scalesaathi.in, 18 Nov 2026), TallyPrime (tallysolutions.com, IncorpX), BillAmico pricing & ToS, BUSY (Turia/Stack18), e-Kirana (savekiranashop.com)
- PIB: DPDP Rules 2025 (Nov 2025); Legal 500/TCSA on the 13 May 2027 deadline; CBIC CGST s.36; GST Council 56th meeting (GST 2.0, 22 Sep 2025)
- Microsoft Edge/WebView2 lifecycle; Android DNS resolver (mDNS); Alpha Cephei Vosk; Karobari (ESC/POS Indic printing); TRAI DLT fee guides (~₹5,900)

### Appendix E: Changelog vs v3.0
| Area | v3.0 | v4.0 |
|---|---|---|
| Success metrics | Raw conversion ≥ 35%; ±7 d accuracy ≥ 65% | Holdout lift (north star), relative accuracy vs baseline, link-rate kill threshold |
| Prediction | EW-median + IQR from day 1 | Median baseline first; ration-day detector; upgrades only if they beat the baseline |
| Statutory updates | Frozen without the paid pass | **Free for the life of the licence** |
| UPI | "Auto reconciliation / payer-name matching" | Manual one-key confirm; optional companion notification relay (P2) |
| WhatsApp replies/orders | Implied auto-detection | Manual "Order aaya" → pending-order queue |
| Phone access | `https://kiranapulse.local` web UI | QR-paired, cert-pinned Android companion |
| Multi-counter | CRDT P2P sync | Primary-server thin clients |
| Printing | ESC/POS text | Raster printing for Indic scripts |
| DPDP | "DPDP-Lite", timestamp consent | Versioned consent log, withdrawal, erasure rules incl. B2B/udhaar, breach workflow, vendor DPA |
| Composition GST | CMP-08 | CMP-08 + GSTR-4 |
| Data model | 8 tables | Full ledger, stock movements, consents, holdout events, audit, series |
| OS support | Unstated | Win10 22H2/11 64-bit only; Win7/8 excluded |
| Roadmap | 4-month MVP with full scope | Phase 0 validation + gated MVP-0 / MVP-1 with an explicit team assumption |
| Competition | "Uncontested wedge" | Corrected prices; added BUSY, e-Kirana, WhatsApp bots; positioning on the combination |

*End of KiranaPulse PRD v4.0*
