// Prints an APP_PASSWORD_HASH for the password read from stdin (keeps it out of argv / shell history).
// Usage (zsh):  read -rs 'PW?Password: ' && printf %s "$PW" | npx tsx scripts/hash-password.ts && unset PW
import { hashPassword } from '../lib/auth';

const chunks: Buffer[] = [];
for await (const c of process.stdin) chunks.push(c as Buffer);
const pw = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
if (pw.length < 8) throw new Error('password must be at least 8 characters');
console.log(await hashPassword(pw));
