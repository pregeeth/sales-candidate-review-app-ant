# StoryBridge sales candidate review

Candidates create an account, answer seven questions and upload a PDF resume. The app rates each application against a [written rubric](docs/RUBRIC.md) and sorts it into **Top A tier**, **B tier** or **Not recommended**. The admin reviews everything and makes the final decision.

## Try it with made-up candidates

Needs Node 22.18 or later. No API key required.

```bash
npm install
npm run demo
```

Open http://localhost:3000 and log in as `demo-admin` / `demo-password`. Ratings in the demo are canned, not produced by AI.

## Run it for real

```bash
npm install
cp .env.example .env    # then fill it in
npm start
```

| Setting | What it does |
| --- | --- |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Your login, created on first start. To change the password later, edit it and run `npm run admin:password` |
| `ANTHROPIC_API_KEY` | Turns on scoring. Create a key at https://platform.claude.com. Applications that arrive without it wait, and are scored once it is set |
| `CONTACT_EMAIL` | Shown to candidates for accommodations, corrections and reconsideration |
| `PAY_RANGE` | Shown on the job page |
| `SECURE_COOKIES`, `TRUST_PROXY` | Set to `true` and `1` when hosted behind HTTPS |

To host it, use the `Dockerfile` on any service that offers a persistent disk, and mount the disk at `/data`. Run one copy only: the database is a SQLite file and scoring runs inside the app. Back up `/data`; it holds every application and resume.

## How scoring works

1. The name, email, phone, links, street address and zip code are removed from the answers and resume text. State and work authorization are never sent.
2. Claude (`claude-opus-5-6`) reads the application twice, separately, and rates seven criteria from 0 to 4 with quotes.
3. Code checks that each quote really appears in the application. A 3 or 4 without a real quote becomes a 2.
4. Code averages the two reads, applies the weights and assigns the tier. Rules and research sources are in [docs/RUBRIC.md](docs/RUBRIC.md).

To change the rubric, edit `src/rubric.ts`, change `RUBRIC_VERSION`, and run `npm run rubric:doc`. Existing scores keep the version they were made with.

Removing identifiers is best effort. A resume can still hint at who someone is, so the model is also told to ignore such hints. The model requires Anthropic's 30-day data retention. If it declines a request, a fallback Claude model answers, and the candidate page shows which model was used.

## Before you open this to real candidates

This is background, not legal advice. Check these with an employment lawyer.

- **State AI hiring laws.** Illinois requires telling applicants that AI is used ([since January 1, 2026](https://www.insideprivacy.com/state-privacy/admt-law-round-up-what-employers-need-to-know-about-recent-admt-laws/)). Colorado and California add rules on January 1, 2027, including notice before use; Colorado also requires an explanation within 30 days of an adverse outcome, a way to request human review, and keeping records for three years. The app has a notice on the application form, a human-review-only option, a reason in every decline message, and stores the rubric version and model for each score. Whether that is enough is a legal question.
- **New York City.** A job tied to an NYC office needs an [independent bias audit](https://www.nyc.gov/assets/dca/downloads/pdf/about/DCWP-AEDT-FAQ.pdf) before a scoring tool is used, plus 10 business days' notice to NYC residents. The app does neither.
- **Records.** Federal rules require keeping applications for [at least one year](https://www.law.cornell.edu/cfr/text/29/1602.14). The app never deletes anything, so decide on a retention period.

## Adding OAuth later

Logins live in the `identities` table, separate from `users`. An OAuth callback would add a row with its own `provider` and `subject`, then call `startSession` in `src/auth.ts`. Nothing else needs to change.

## Known limits

- No email is sent. Candidates log in to see updates. If one forgets their password, issue a temporary one under **Reset a password** and email it to them.
- Scanned resumes are refused, because their text cannot be read.
- Login limits are held in memory and reset when the app restarts.

## Development

```bash
npm run dev         # restarts on changes
npm test
npm run typecheck
```
