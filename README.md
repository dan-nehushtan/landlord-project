<p align="center"><img src="docs/logo.png" alt="HouseLet" width="360"></p>

<h3 align="center">Which home needs me today, and what is it costing me?</h3>

<p align="center"><a href="https://houselet.nehushtan.workers.dev"><strong>Open the live demo</strong></a></p>

![The HouseLet home page: a zone map of 20 homes beside the Deal with first list](docs/home.png)

HouseLet is a web app for the manager at a small company looking after about 20 rental homes. It puts urgent repairs, expired certificates, empty homes and late rent into one list, in the order they should be dealt with, with the money at stake beside each one.

> **About this demo.** HouseLet was built and deployed in under an hour for a take-home assessment, using Claude Code. Every home and tenant is invented. There are no logins, so everyone shares the same data: change anything you like, then press **Reset demo**. [Known limits](#known-limits) lists what a one-hour build leaves out.

## What it does

HouseLet takes the manager from "what is wrong?" to "it is sorted" in one place:

1. **Shows what needs attention.** The home page ranks every home that needs something and gives the reason, such as "Gas safety certificate expired". The same numbers appear on a map: red means act now, amber means it needs attention and green means nothing to do.
2. **Shows what it is costing.** Each home shows the overdue rent, the rent lost while it is empty and the repairs still to pay for. The totals run along the top.
3. **Opens the whole home.** One page holds the tenant, rent, repairs, safety certificates, documents and past issues.
4. **Moves the job along.** The manager reports a repair, adds a quote, records the owner's approval and marks it fixed. Rent can be marked as paid, an empty home as let and a certificate as renewed.
5. **Updates the list straight away.** Once a job is done, the home moves down the list or turns green, and the totals change.

## Why

Rent sits in a spreadsheet, repairs in a phone and certificates in a drawer. With 20 homes, nobody can see what needs doing first, so small problems get missed until they are expensive.

HouseLet is worth paying for if it does three things:

- **Stops safety problems being missed,** such as a dead smoke alarm or an expired gas certificate
- **Cuts the days a home sits empty,** because that income can never be earned back
- **Catches late rent the day after it was due**

## Features

| Tab | What you can do |
|---|---|
| **Today** | See the ranked list, a map you can drag and zoom, money in and out, rent due soon and move-ins |
| **Properties** | Open any home on its own page to see its tenant, rent, repairs, certificates, documents and past issues |
| **Maintenance** | Report an issue, including ones you name yourself, and move it from reported to quoted, approved and fixed |
| **Rent** | See what is overdue and mark it as paid |
| **Compliance** | Track certificates and which documents each tenant still has to sign |
| **Inventory** | Keep count of spare parts, and see them on the repairs they could fix |
| **Ask** | Get a morning summary, or ask a question about any home |

Almost every action can be undone. Removing something asks you to confirm first. It all works at phone size too.

<p align="center">
  <img src="docs/property.png" alt="One home opened beside the map, with its rent, maintenance, compliance and documents" width="72%">
  <img src="docs/phone.png" alt="The Today page on a phone" width="24%">
</p>

## Try it in two minutes

1. Open the [live demo](https://houselet.nehushtan.workers.dev). The numbers on the map match the **Deal with first** list.
2. Open **41 Tansy Road**, which is empty and ready to let. Enter a made-up name and mark it as let. Its pin turns green and the total falls.
3. Open any green home and report a repair. Quote it at £300, record the owner's approval, then mark it fixed.
4. Press **Ask** and choose "What do I need to know this morning?"

## How homes are ranked

![Each home is asked four questions in order. The first yes decides its level, and four noes make it green](docs/ranking.svg)

Safety always comes before money. Within levels 1 and 2 the oldest problem goes first. Within levels 3 and 4 the most money at stake goes first.

- **Money at stake** = overdue rent + rent lost while empty + quoted repairs not yet fixed.
- **Rent lost while empty** = monthly rent x 12 / 365 x days empty.
- **Ready to let** means empty, clean, repaired, with every certificate in date and no new tenant lined up. It ranks above late rent, because late rent is still owed while an empty day is gone for good.
- **Repairs over £250** wait for the owner's approval, unless they are urgent.

## How the code works

HouseLet is one Cloudflare Worker, one D1 database and plain JavaScript, with no framework.

![How the files fit together: the browser calls worker.js, which uses actions.js or ask.js, then database.js and rules.js](docs/files.svg)

To stay readable, the diagram shows the main path only. `checks.js` is left out, and `actions.js` also asks `rules.js` whether a step is allowed.

| File in `src` | Its one job |
|---|---|
| `worker.js` | The front door: finds the right action and replies with the recalculated dashboard |
| `actions.js` | One small function for each thing the manager can do |
| `checks.js` | Checks what people type and explains what is wrong |
| `database.js` | Reads and writes the database |
| `rules.js` | Every business rule, with no database or browser code |
| `ask.js` | The assistant and the morning summary |
| `seed.js` | The sample data and the demo reset |

The pages, map and styles are in `client`, the database tables in `migrations` and the tests in `test`.

### What happens when you press a button

![A button press is checked twice, saved, then the whole dashboard is recalculated. A refused step saves nothing](docs/action.svg)

Three decisions shape the code:

- **Only facts are stored.** Pin colours, the list order and the totals are always worked out from the records, so they cannot disagree or go out of date.
- **The server guards every step.** Double clicks and old browser tabs cannot skip an approval or pay rent twice.
- **AI explains, it does not decide.** Code does the ranking and the sums. It also writes the morning summary, because an early AI version got the rent dates wrong. The AI model answers other questions from those finished facts, with a daily limit to cap the cost.

## Run it yourself

You need Node 24 and a Cloudflare account.

```sh
npm install
npx cf auth login
npm run db:local     # create the local tables
npm run dev          # then press Reset demo to load the sample data
npm test             # test the rules
npm run test:flow    # test the workflow and undo against the local copy
```

To deploy your own copy, run `npx cf d1 create --name houselet`. Put the new database ID in `cloudflare.config.ts` and `package.json`, then run `npm run db:live` and `npm run deploy`.

## Known limits

- Anyone with the link can change the demo data, because there are no logins.
- Homes cannot be added, edited or removed, and a tenant moving out cannot be recorded. The 20 sample homes are fixed.
- The manager marks a repair as fixed. The tenant is not yet asked to confirm it.
- There are no email or text reminders, so the manager has to open the app.
- Monthly rent charges are not created automatically. The sample data includes the next one for each tenant.
- Documents record what has been signed. The files themselves are not stored.
- The phone layout was checked at phone size in a browser, not on a real phone.
- AI answers can be wrong, and the app says so.
- The privacy policy and terms describe this demo. A real service would need them checked by a solicitor.

## What I'd build next

1. A tenant confirmation step: a repair closes only when the tenant agrees it is fixed, and they can report anything still wrong
2. Logins, with a separate space for each company
3. Automatic monthly rent charges, and bank feeds to mark rent as paid
4. File storage and e-signing for contracts and certificates
5. Tenants reporting issues themselves, and owners approving quotes by email
6. Tenants giving notice, so a home can be advertised before it is empty
7. Full accounting, beyond rent in and repairs out
