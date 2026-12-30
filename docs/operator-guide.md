# PeteGration operator guide

Copyright (c) 2026 Harold Neel. All rights reserved.

PeteGration is the MSP console for copying mail, contacts, calendar, and, when the source is Microsoft 365, each user’s OneDrive into Microsoft 365.

## Customers

The first screen is the customer list. Search for a customer, or create one with a name. Open that customer before any connection, mailbox list, or run. One customer’s secrets and history stay with that customer. A customer can have more than one project.

## Project

Inside a customer, create a project and choose the source:

- Microsoft 365
- On-premises Exchange
- IMAP

The destination is Microsoft 365. A Microsoft 365 project includes OneDrive by default. Turn OneDrive off on the project when the job should move mail, contacts, and calendar only. On-premises Exchange and IMAP projects do not include OneDrive.

This version copies Microsoft 365 to Microsoft 365. On-premises Exchange and IMAP can be selected. Confirm says those sources are not connected yet.

## Connections

Use a separate app registration in each Microsoft 365 tenant. Save the source registration on the Source tab and the destination registration on the Destination tab. A Global Admin grants admin consent. The client secret is stored for that customer and is not shown again.

Permissions:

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

Source and destination addresses can be edited. They do not have to match. On Map, type the destination address even when it differs from the source. Mapping a destination address adds it to the destination list.

IMAP cannot list mailboxes. Enter each IMAP source address by hand, and enter the destination address separately when it is different. IMAP carries mail only. Contacts and calendar still need a source that holds them. If that source is missing, the user is not marked done.

## Confirm

Confirm checks the source and the destination. Each address gets a green or red mark. A red mark shows what failed and what to do.

Confirm opens the mailbox and checks mail, contacts, and calendar. When OneDrive is included, it also checks the OneDrive.

## Pre-stage and Full

Pre-stage copies items last changed more than 30 days ago into Microsoft 365. Users can keep working on the source.

Full copies what is current: items from the last 30 days, and items that changed since pre-stage. Items already copied and unchanged are skipped.

For contacts and calendar, the date is the last modified time, not the meeting start. A future meeting that has not changed in 30 days is copied in pre-stage.

Microsoft 365 to Microsoft 365 copies contacts and calendar with mailbox import and export, so the copy does not send meeting invitations.

## Done

A user is done when every in-scope item is at the destination or listed as failed with a fix. On a default Microsoft 365 job, that includes mail, contacts, calendar, and OneDrive.

## Logs

The Run tab has two logs.

The transfer log updates about every 15 seconds. It shows bytes transferred. For Microsoft 365, PeteGration reads the source mailbox item sizes, and the OneDrive used size when OneDrive is included, then shows the percentage of that size. Pre-stage can finish below 100 percent because items from the last 30 days wait for Full.

The error log is separate. It records the step, user, Microsoft status, request path, Microsoft response, and the stack. Secrets, tokens, and upload links are removed. Copy the error log and paste it when you ask for help. The same error log is on the Source and Destination tabs after Confirm.

On-premises Exchange is not connected in this version, so its mailbox size is not read yet and those runs have no percentage. IMAP does not report mailbox size, so those runs have no percentage.
