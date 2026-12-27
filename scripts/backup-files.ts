// Scheduled job: daily copy of the files bucket to the copy bucket (pnpm jobs:backup-files). In
// production it runs right after pnpm jobs:purge, in the same cron service.
import "dotenv/config";
import { mirrorFiles } from "../server/jobs/backup-files";
import { backupBuckets } from "../server/storage";

async function main() {
  const buckets = backupBuckets();
  if (!buckets) {
    console.log("No S3_BUCKET and S3_BACKUP_BUCKET: nothing to copy.");
    return;
  }
  const { copied, removed, unchanged } = await mirrorFiles(buckets.source, buckets.target);
  console.log(`File copy: ${copied} copied, ${removed} deleted, ${unchanged} unchanged.`);
}

void main();
