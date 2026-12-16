import { prisma } from "@/lib/db";
import { json, unauthorized } from "@/lib/auth";
import { findPlace } from "@/lib/places";
import { canManage } from "@/lib/privacy";
export const dynamic = "force-dynamic";

/**
 * Retire a device: it is off the place (a soil probe removed, a node replaced). Its readings stay and the history
 * charts keep showing them; from now on the node's status and its notes leave it out, and the oracle refuses its
 * token. POST retires it (again: no change), DELETE puts it back in use. A managing key, or the place's owner signed in.
 */
async function guard(req: Request, ctx: { params: Promise<{ id: string; deviceId: string }> }) {
  const { id, deviceId } = await ctx.params;
  const place = await findPlace(id);
  if (!place) return json({ error: "not found" }, 404);
  const who = await canManage(place, req);
  if (!who) return unauthorized();
  const device = await prisma.device.findFirst({ where: { id: deviceId, placeId: place.id }, select: { id: true, kind: true, depthCm: true, retiredAt: true } });
  if (!device) return json({ error: "device not found" }, 404);
  return { device, by: who.by };
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string; deviceId: string }> }) {
  const g = await guard(req, ctx);
  if (g instanceof Response) return g;
  if (g.device.retiredAt) return json({ device: g.device.id, retiredAt: g.device.retiredAt, note: "already retired" });
  const d = await prisma.device.update({ where: { id: g.device.id }, data: { retiredAt: new Date() }, select: { id: true, retiredAt: true } });
  return json({ device: d.id, retiredAt: d.retiredAt, by: g.by });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string; deviceId: string }> }) {
  const g = await guard(req, ctx);
  if (g instanceof Response) return g;
  await prisma.device.update({ where: { id: g.device.id }, data: { retiredAt: null } });
  return json({ device: g.device.id, retiredAt: null, by: g.by });
}
