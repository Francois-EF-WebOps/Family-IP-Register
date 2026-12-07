# Production Control Centre — v0.1

A phone-first, local-first internal decision register and action queue. This is an initial working slice built inside the existing Family-IP-Register repository. It is not a new project or a replacement for the Operations Runtime, Generation Engine, or existing applications.

## Run

Open `index.html` through a local static server or GitHub Pages. From the repository root:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000/production-control/`. No build step, package manager, backend, account, API key, subscription, or third-party runtime is required.

## What works

- Seeded decision register containing choices already explicitly agreed, plus clearly marked proposals requiring confirmation.
- Add and edit decision records.
- Confirm, reject, and reopen decisions.
- View alternatives, rationale, next action, owner, and status history.
- Create a task from a decision's next action and mark it complete.
- Filter decisions by status.
- Export and import a JSON backup.
- Browser-local persistence using a versioned localStorage key.

## Data model

Each decision records an ID, title, workstream, preferred choice, alternatives, rationale/evidence, next action, owner, status, and created/updated dates. Status transitions are recorded in a lightweight history array.

## Boundaries

- No agent execution, repository writes, Drive/Flow integration, publishing, cloud sync, authentication, or multi-user collaboration.
- Browser localStorage is not encrypted, is not a backup, and should not contain credentials, personal family records, client-confidential material, or sensitive evidence.
- Export backups and store them in an appropriate private location.
- Seed decisions are a starting point. Review their wording and status before treating them as a complete formal decision record.
- Confirming a decision here records an internal choice only. It does not merge code, authorize external actions, or change another system.

## Next acceptance checks

1. Test add/edit/confirm/reject/reopen on Android Chrome.
2. Export, clear browser data, then import and verify restoration.
3. Review seed decisions and correct any inaccurate wording.
4. Add schema validation and automated tests before connecting any external systems.
5. Connect task packets to the existing Operations Runtime only after the Phone-First Kit and unmerged PR work have been reconciled.
