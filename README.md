# HouseLet

**Which home needs me today, and what is it costing me?**

HouseLet is for the manager at a small company looking after about 20 rental homes. Rent, repairs, empty homes and certificates usually live in different places, so small problems get missed until they are expensive. HouseLet puts them in one list, in the order they should be dealt with.

**Live demo:** https://houselet.nehushtan.workers.dev (invented homes and tenants, shared by everyone, with a Reset demo button)

## Try it in two minutes

1. Open the demo. The numbers on the map match the **Deal with first** list.
2. Open **41 Tansy Road**, which is empty and ready to let. Enter a made-up name and mark it as let. Its pin turns green and the total falls.
3. Open any green home and report a repair. Quote it at £300, record the owner's approval, then mark it fixed.
4. Made a mistake? Everything has an undo.
5. Press **Ask** and choose "What do I need to know this morning?"

## How homes are ranked

| Level | What puts a home there | Order within the level |
|---|---|---|
| 1. Cannot wait | Smoke or CO alarm not working, an expired certificate | Oldest first |
| 2. Major repair | No heating or hot water, serious leak, no power, outside door won't lock | Oldest first |
| 3. Ready to let | Empty, clean, repaired, in date, and nobody lined up | Most money lost first |
| 4. Everything else | Late rent, everyday repairs, homes not ready to let | Most money at stake first |

- **Money at stake** = overdue rent + rent lost while empty + quoted repairs not yet fixed.
- **Rent lost while empty** = monthly rent x 12 / 365 x days empty.
- **Ready to let ranks above late rent** because an empty day can never be earned back, while late rent is still owed.
- **Rent** is overdue, and red, from the day after it was due.
- **Repairs over £250** wait for the owner's approval, unless they are urgent.
- **Red pin:** levels 1 to 3, or overdue rent. **Amber:** any other open repair or empty home. **Green:** nothing to do.

## How it is built

One Cloudflare Worker, one D1 database and plain JavaScript, with no framework.

| File | What it does |
|---|---|
| `src/rules.js` | Every business rule, as plain functions with no database or browser code |
| `src/worker.js` | The API: one small function for each action |
| `src/ask.js` | The assistant |
| `src/seed.js` | The sample data and the demo reset |
| `client/` | Screens, map and styles |
| `migrations/` | The database tables |

Three decisions matter most:

- **Only facts are stored.** Pin colours, the list order and the totals are always calculated from the records, so they cannot disagree with each other or go out of date.
- **The server guards every step.** An action only works from the right starting point, so double clicks and old browser tabs cannot skip approval or pay rent twice.
- **AI explains, it does not decide.** Ranking and money are worked out in code. The morning summary is also written by code, because it has to be right. The AI model only answers other questions from those finished facts, and there is a daily limit to cap its cost.

## Run it

You need Node 24 and a Cloudflare account.

```sh
npm install
npx cf auth login
npm run db:local     # create the local tables
npm run dev          # then press Reset demo to load the sample data
npm test             # the rules
npm run test:flow    # every action and its undo, against the local copy
```

To deploy your own copy, create a D1 database with `npx cf d1 create --name houselet`. Put its ID in `cloudflare.config.ts` and `package.json`, then run `npm run db:live` and `npm run deploy`.

## Known limits

- There are no logins, so anyone with the link can change the demo data.
- Monthly rent charges are not created automatically. The sample data includes the next one for each tenant.
- Documents are a record of what has been signed. The files themselves are not stored.
- AI answers can be wrong, and the app says so.
- The privacy policy and terms describe this demo. A real service would need them checked by a solicitor.

## What I'd build next

1. Logins, with a separate space for each company
2. Automatic monthly rent charges, and bank feeds to mark rent as paid
3. File storage and e-signing for contracts and certificates
4. Tenants reporting issues themselves, and owners approving quotes by email
5. Tenants giving notice, so a home can be advertised before it is empty
6. Full accounting, beyond rent in and repairs out
