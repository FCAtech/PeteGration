# PeteGration

Copyright (c) 2026 Harold Neel. All rights reserved.

PeteGration is the MSP console for copying mail, contacts, calendar, and, for a Microsoft 365 source, each user’s OneDrive into Microsoft 365.

The operator guide is [docs/operator-guide.md](docs/operator-guide.md).

## What this version does

- Starts on the customer list. Create a customer or open one. Each customer’s connections and runs stay with that customer.
- A Microsoft 365 project includes OneDrive by default. OneDrive can be turned off for that project.
- Source and destination addresses can be edited, and they can differ.
- **Find source mailboxes** loads user mailboxes and shared mailboxes from a Microsoft 365 source. IMAP cannot list mailboxes, so those addresses are entered by hand.
- Confirm marks each address green or red. A red mark shows the failure and the fix.
- Pre-stage copies items last changed more than 30 days ago. Full copies the current set and skips unchanged items.
- Every mailbox copy includes mail, contacts, and calendar.
- The Run tab has a transfer log and a separate error log. Both can be copied. For Microsoft 365, the transfer log shows the percentage of the source mailbox size, and of OneDrive when OneDrive is included.

This version copies Microsoft 365 to Microsoft 365. On-premises Exchange and IMAP can be selected, and confirm says those sources are not connected yet.

## Run locally

```bash
npm install
env -u DATABASE_URL npm run dev
```

Local development uses a simulated signed-in viewer. Do not treat that viewer as a real person.
