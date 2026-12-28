import { MAX_FILE_BYTES } from "@/domain/schemas";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { DB } from "@/db";
import * as t from "@/db/schema";
import { AppError, isStaff, requireDeal, type Actor } from "./core";

export type Upload = { filename: string; data: Buffer };

/** Trusts the file's contents, not its name or the browser's claim. */
function detectType(d: Buffer): string | null {
  if (d.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (d.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (d.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (d.subarray(0, 4).toString("latin1") === "RIFF" && d.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export async function storeEvidence(tx: DB, a: Actor, dealId: string, parent: { reportId: string } | { repaymentId: string }, files: Upload[]) {
  for (const f of files) {
    const mime = detectType(f.data);
    if (!mime) throw new AppError(`${f.filename} isn't supported. Upload a PDF, JPG, PNG or WebP.`);
    if (f.data.length > MAX_FILE_BYTES) throw new AppError(`${f.filename} is larger than 3.5 MB.`);
    await tx.insert(t.evidence).values({
      dealId, ...parent, filename: f.filename.replace(/[^\p{L}\p{N}._ ()-]/gu, "_").slice(-120) || "file", mime, size: f.data.length,
      sha256: createHash("sha256").update(f.data).digest("hex"), data: f.data, uploadedBy: a.id,
    });
  }
}

export async function readEvidence(db: DB, a: Actor, id: string) {
  const hidden = new AppError("File not found.", "not_found");
  const [file] = await db.select().from(t.evidence).where(eq(t.evidence.id, id));
  if (!file) throw hidden;
  await requireDeal(db, a, file.dealId).catch(() => { throw hidden; });
  if (isStaff(a)) return file;
  if (file.reportId) {
    const [r] = await db.select().from(t.reports).where(eq(t.reports.id, file.reportId));
    if (r?.status !== "published" && r?.status !== "superseded") throw hidden;
  } else {
    const [r] = await db.select().from(t.repayments).where(eq(t.repayments.id, file.repaymentId!));
    if (r?.status !== "verified") throw hidden;
    // A bank slip can name every investor in a pool, so investors only see it when they are the only one.
    const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(t.stakes).where(eq(t.stakes.dealId, file.dealId));
    if (a.role === "investor" && n!.n > 1) throw hidden;
  }
  return file;
}
