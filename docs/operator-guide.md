# Pete's Migration Tool operator guide

Copyright (c) 2026 Harold Neel. All rights reserved.

Pete's Migration Tool is the MSP console for copying mail, contacts, calendar, and, when the source is Microsoft 365, each user’s OneDrive into Microsoft 365.

## Customers

The first screen is the customer list. Search for a customer, or create one with a name. Open that customer before any connection, mailbox list, or run. One customer’s secrets and history stay with that customer. A customer can have more than one project.

## Project

Inside a customer, create a project and choose the source:

- Microsoft 365
- On-premises Exchange
- IMAP

The destination is Microsoft 365. A Microsoft 365 project includes OneDrive by default. Turn OneDrive off on the project when the job should move mail, contacts, and calendar only. On-premises Exchange and IMAP projects do not include OneDrive.

This version copies Microsoft 365, on-premises Exchange, and IMAP into Microsoft 365.

## Connections

Use a separate app registration in each Microsoft 365 tenant. Save the destination registration on the Destination tab. A Global Admin grants admin consent. The client secret is stored for that customer and is not shown again.

A Microsoft 365 source uses the same tenant ID, client ID, and client secret fields.

An on-premises Exchange source uses the EWS URL, a username, and that account’s password. The password is stored encrypted and is not shown again.

An IMAP source uses the server name, port, and whether the server uses TLS. Each mailbox has its own username and password. Those passwords are stored encrypted and are not shown again.

Permissions for Microsoft 365:

- `User.Read.All`
- `MailboxSettings.Read`
- `MailboxFolder.Read.All`
- `MailboxFolder.ReadWrite.All` on the destination
- `MailboxItem.Read.All`
- `MailboxItem.Export.All` on the source
- `MailboxItem.ImportExport.All` on the destination
- `Files.Read.All` on the source when OneDrive is included
- `Files.ReadWrite.All` on the destination when OneDrive is included

## Mailboxes and addresses

On a Microsoft 365 source, **Find source mailboxes** loads user mailboxes and shared mailboxes. Shared mailboxes are marked in the list.

On an Exchange source, **Find source mailboxes** asks the server for a list when the account is allowed to list mailboxes. If the server does not allow listing, add each source address by hand. The Source tab says why listing failed.

Source and destination addresses can be edited. They do not have to match. On Map, type the destination address even when it differs from the source. Mapping a destination address adds it to the destination list.

IMAP cannot list mailboxes. Enter each IMAP source address by hand, save that mailbox username and password, and enter the destination address separately when it is different. IMAP carries mail only. Contacts and calendar still need a source that holds them. If that source is missing, the user row says so and the user is not marked done.

## Confirm

Confirm checks the source and the destination. Each address gets a green or red mark. A red mark shows what failed and what to do.

Confirm opens the mailbox and checks mail, contacts, and calendar when the source has them. When OneDrive is included, it also checks the OneDrive. IMAP confirm signs in and opens the inbox, then notes that contacts and calendar are not on that source.

## Pre-stage and Full

Pre-stage copies items last changed more than 30 days ago into Microsoft 365. Users can keep working on the source.

Full copies what is current: items from the last 30 days, and items that changed since pre-stage. Items already copied and unchanged are skipped.

For contacts and calendar, the date is the last modified time, not the meeting start. A future meeting that has not changed in 30 days is copied in pre-stage.

Microsoft 365 to Microsoft 365 copies contacts and calendar with mailbox import and export, so the copy does not send meeting invitations. The destination still uses mailbox import. Exchange contacts and calendar are exported from the source and imported on the destination so the copy does not send invitations. IMAP copies mail into the destination mailbox.

## Done

A user is done when every in-scope item is at the destination or listed as failed with a fix. On a default Microsoft 365 job, that includes mail, contacts, calendar, and OneDrive. On Exchange, that includes mail, contacts, and calendar. On IMAP, mail can copy, but the user is not marked done while contacts and calendar are missing from the source.

## Logs

The Run tab has two logs.

The transfer log updates about every 15 seconds. It shows bytes transferred. For Microsoft 365, Pete's Migration Tool reads the source mailbox item sizes, and the OneDrive used size when OneDrive is included, then shows the percentage of that size. For Exchange, it uses the mailbox size the server reports, such as the extended message size, when the connection can read it. Pre-stage can finish below 100 percent because items from the last 30 days wait for Full. IMAP does not report mailbox size, so those runs show bytes transferred and say the percentage is unavailable.

The error log is separate. It records the step, user, status, request path, server response, and the stack. Secrets, tokens, passwords, and upload links are removed. Copy the error log, or download the error log and the transfer log. CSV is the download meant for an AI or a spreadsheet: a header row, then one row per log entry, with time, kind, step or detail, user, side, status, method, path, message, fix, and the Microsoft or server response. A plain-text download of the same log is also available. The same error log is on the Source and Destination tabs after Confirm.

## Savings

On the customer page and the project Run tab, **Show savings** reports how many mailboxes migrated, how much data migrated, and money saved. A mailbox counts when that user finished a copy with no failed items. Data migrated is the bytes actually copied. The license figure is $17 per mailbox. Outbound Microsoft 365 upload is billed as standard internet egress at $0.087 per GB, and the free tier is ignored. Savings = (mailboxes migrated × $17) − (GB migrated × $0.087). The screen shows the license total, the egress cost, and the savings, including a negative number when egress is larger.
