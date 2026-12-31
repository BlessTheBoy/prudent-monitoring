# Prudent Monitoring

Independent monitoring of financed trade deals, with separate views for Prudent, investors and investees.

© 2026 Faruq Bakare. All rights reserved. This code is shared for review only. It is not licensed for use, copying or distribution.
All businesses, people and transactions in it are fictional.

## Run it locally

Needs Node.js 22. There is no database to install: without `DATABASE_URL`, the app uses an embedded Postgres stored in `.data/`.

    npm install
    npm run db:seed
    npm run dev

Open http://localhost:3000. The demo logins are in `src/server/sample-data.ts`.
Stop the app before seeding: the embedded database allows one process at a time. To start again, delete `.data/` and seed.

## Check it

    npm test
    npm run typecheck
    npm run build

## Host it

Built for Vercel, with any Postgres database. Set `DATABASE_URL`, then run `npm run db:migrate` and `npm run db:seed` once.
`vercel.json` runs the app in Frankfurt, so keep the database there too. It also runs `src/app/api/refresh` every morning at about 6:00 Lagos time, to update prices and check for targets that have come due.
After people have tested the demo, `npm run db:reset -- --yes` puts it back to its starting point.
On Vercel that job is private. On any other host, block outside access to `/api/refresh` and trigger it yourself.

## Where things are

| Folder | What it holds |
|---|---|
| `src/domain` | Calculations, sector starter lists, price sources and validation rules (`schemas.ts`). No database access |
| `src/server` | Permissions, workflows, alerts and reads. Every rule is enforced here |
| `src/db` | Database structure |
| `src/app` | Pages and server actions |
| `src/components` | The app shell, forms and shared parts. `ui/` holds the shadcn/ui components, themed in `src/app/globals.css` |
| `tests` | The 8-step workflow, access rules, closing a deal, money, price handling, form submission and phone notifications |

For the decisions, data sources and known limitations, see [the technical document](docs/technical-document.md).

## Forms

Each form's rules are written once with Zod in `src/domain/schemas.ts`. The browser checks them as people type, and the server checks them again before saving.
React Hook Form runs the short forms and dialogs. TanStack Form runs the three with changing rows or live totals: new deal, monitoring report and payment.
