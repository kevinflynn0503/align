import { verifyRecoveryReceipt } from "./multi-agent-recovery.acceptance.mjs";

const index = process.argv.indexOf("--receipt");
console.log(JSON.stringify(await verifyRecoveryReceipt(process.argv[index + 1])));
