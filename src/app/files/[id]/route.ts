import { getDb } from "@/db";
import { AppError } from "@/server/core";
import { readEvidence } from "@/server/evidence";
import { currentActor, isId } from "@/server/session";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await currentActor(), { id } = await params;
  if (!actor) return new Response("Sign in to view this file.", { status: 401 });
  if (!isId(id)) return new Response("File not found.", { status: 404 });
  try {
    const f = await readEvidence(await getDb(), actor, id);
    return new Response(new Uint8Array(f.data), { headers: {
      "Content-Type": f.mime, "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
      "Cache-Control": "private, no-store", // Chrome won't display a sandboxed PDF. Its type is fixed and checked on upload, so it can't run as a page.
      ...(f.mime === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" }),
    } });
  } catch (e) {
    if (e instanceof AppError) return new Response("File not found.", { status: 404 });
    throw e;
  }
}
