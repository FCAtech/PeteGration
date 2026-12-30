import { sql } from "./db.js";

export const LICENSE_PER_MAILBOX = 17;
export const EGRESS_PER_GB = 0.087;
const BYTES_PER_GB = 1_000_000_000;

export function savingsFrom(mailboxesMigrated, bytesMigrated) {
  const gb = (Number(bytesMigrated) || 0) / BYTES_PER_GB;
  const licenseTotal = (Number(mailboxesMigrated) || 0) * LICENSE_PER_MAILBOX;
  const egressCost = gb * EGRESS_PER_GB;
  return {
    mailboxesMigrated: Number(mailboxesMigrated) || 0,
    bytesMigrated: Number(bytesMigrated) || 0,
    gbMigrated: gb,
    licenseTotal,
    egressCost,
    savings: licenseTotal - egressCost,
    licenseRate: LICENSE_PER_MAILBOX,
    egressRate: EGRESS_PER_GB,
  };
}

async function statsForProjects(projectIds) {
  if (!projectIds.length) return savingsFrom(0, 0);
  const placeholders = projectIds.map((_, index) => `$${index + 1}`).join(", ");
  const users = await sql(
    `select distinct j.project_id, ju.source_email
     from job_users ju
     join jobs j on j.id = ju.job_id
     where j.project_id in (${placeholders})
       and ju.status = 'done'
       and ju.failed = 0`,
    projectIds,
  );
  const bytes = await sql(
    `select coalesce(sum(bytes_done), 0)::bigint as bytes
     from jobs
     where project_id in (${placeholders})`,
    projectIds,
  );
  return savingsFrom(users.length, Number(bytes[0]?.bytes) || 0);
}

export async function customerStats(customerId) {
  const projects = await sql("select id from projects where customer_id = $1", [customerId]);
  return statsForProjects(projects.map((row) => row.id));
}

export async function projectStats(projectId) {
  return statsForProjects([projectId]);
}
