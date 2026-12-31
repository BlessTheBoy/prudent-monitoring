# Prudent Monitoring: technical document

Live app: https://prudent-monitoring-faruq.vercel.app · Code: https://github.com/BlessTheBoy/prudent-monitoring

Prudent Monitoring lets Prudent record and check financed trade deals, and lets the investors and investees on each deal see only the verified result. All businesses, people and transactions are fictional.

## 1. Technology and structure

| Part | Choice | Why |
|---|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript | Pages and server logic in one codebase, one deployment |
| Database | PostgreSQL through Drizzle | Money and permissions need transactions and constraints |
| Local database | PGlite (Postgres that runs inside Node) | `npm install`, seed and run, with no database to set up |
| Validation | Zod | One set of rules, checked in the browser and again on the server |
| Forms | React Hook Form for short forms, TanStack Form for the three with changing rows | |
| Interface | Tailwind CSS 4 and shadcn/ui | Accessible parts that live in the codebase |
| Hosting | Vercel and Neon Postgres, both in Frankfurt | Little to operate, with a private daily job for prices and checks |

Four layers, each depending only on the ones above it:

- `src/domain`: calculations, sector starter lists, price sources and validation. No database access.
- `src/db`: the database structure.
- `src/server`: permissions, workflows, alerts and reads. **Every rule is enforced here**, not in the screens.
- `src/app` and `src/components`: pages, server actions and interface.

### Who can see and do what

- One function (`visibleDeals`) decides which deals a person can see, and every deal read uses it. Someone else's deal returns "not found", so its existence isn't revealed.
- **Agents** set up deals, write reports and record payments. **Managers** verify, publish, make deals live, add investors and change live terms.
- On a shared deal, an investor sees their own share and the deal's totals, never the other investors' names or amounts.
- An investor's access can't be ended while principal is owed, whoever asks. Investees have no control that removes it.

### How the main rules work

- **Draft and verified are separate.** Figures and alerts are calculated only from published reports and verified payments.
- **Published records aren't overwritten.** A correction makes a new version with a reason, and the old one stays. An activity log records who did what and when.
- **Money is stored in whole kobo.** Totals are added up from verified payments each time and never typed in. Only principal reduces what is owed; profit is separate.
- **Alerts are recalculated from the facts.** The same check runs after publishing, verifying, editing terms and each morning. It opens, updates and closes alerts without repeating them.

## 2. External data

| Source | Used for | Shown as | Can raise an alert |
|---|---|---|---|
| Yahoo Finance: Chicago soybean futures | Soybeans | Latest futures price | Yes |
| World Bank commodity prices | Soybeans, backup | Monthly average | No |
| UN Comtrade: Nigerian exports | Sesame | Yearly average export value | No |
| Yahoo Finance: lithium hydroxide futures | Lithium | Latest futures price | No |
| ExchangeRate-API | Dollar to naira | | |

- Each price shows its source, date, unit and currency. Old prices are marked "Outdated" and can't raise alerts.
- If a source fails, the last saved price stays, and the failure shows on the staff Activity page.
- I found no free live price for sesame or lithium ore, so the app says what each figure really is instead of presenting it as a live price. No prices are simulated.
- Prices refresh every morning, and at most every six hours when someone uses the app.

Browser push services (Google, Apple, Mozilla, Microsoft) deliver notifications. The message says only "You have a new update", because a locked phone may be read by anyone.

## 3. Use of AI

I used Claude Code (Anthropic) throughout. It wrote most of the code and the first draft of this document under my direction, ran the tests and checked the screens in a browser.

I made the product decisions, including:

- the scope: repayable trade deals first, with startups and public shares as later extensions
- one way of measuring progress for every sector
- judging a target on its due date
- separate agent and manager roles, with agents never verifying
- how shared deals and investor privacy work

I reviewed each portal screen by screen and sent back changes, such as cutting text-heavy pages and limiting live deals to managers.

## 4. Working hours

About **4 hours** of my own active time: designing, giving direction, reviewing and giving feedback, setting up the repository and hosting, and preparing the submission.

Claude Code also worked on its own between my reviews. That time isn't in the figure.

## 5. Main decisions and trade-offs

| Decision | Gain | Cost |
|---|---|---|
| Evidence files stored in the database | Files follow the same access rules as their records, with nothing extra to run | 3.5 MB per upload; large volumes should move to file storage |
| Own email and password sign-in | No outside account needed to test | No password reset or two-step sign-in yet |
| Alerts judged on the due date | No false alarms while work is under way | A slow start isn't flagged early |
| Managers may verify their own reports | Works for a small team, and the record says so | Weaker than always needing two people |
| Database runs inside Node locally | Quick to start | Not the same program as hosted Postgres, so I also ran the main workflow against a Postgres server |

## 6. Testing

51 automated tests cover the brief's 8-step workflow, access rules, repayments and splits, alerts, prices, form rules and notifications. On the live site, I also ran the full workflow in Chrome, signed in as every demo user, and checked that nobody can open another person's deals or files. Run them with `npm test`.

## 7. Known limitations

- Targets, milestones and stakes can't be edited after a deal is created. Drafts can't be deleted.
- Investees can read a recommendation but can't reply to it in the app.
- No password reset, and no screen for managing Prudent staff logins.
- Yahoo's price feed is unofficial and could change or block requests.
- Notifications on iPhone need the app added to the Home Screen first.
- Not tested with screen readers, in Safari or Firefox, or with many people at once.

## 8. Before real use

1. Password reset, two-step sign-in and staff account management.
2. File storage with virus scanning, in place of the database.
3. A licensed commodity price feed, with local Nigerian prices.
4. Backups that have been restored in practice, error monitoring and uptime alerts.
5. Limits on repeated requests, an independent security review and a data protection review.
6. Email or SMS for people who don't turn on notifications.
7. Automated browser tests and a staging copy.

## Run it locally

Needs Node.js 22. The demo logins are in `src/server/sample-data.ts`.

    npm install
    npm run db:seed
    npm run dev
