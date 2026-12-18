import type { UserRole } from "@prisma/client";
export type Actor = {
  id: number;
  companyId: number;
  role: UserRole;
  active: boolean;
};
export const canPlan = (actor: Actor) =>
  actor.active && ["MANAGER", "ADMIN", "OWNER"].includes(actor.role);
export const canPublish = (actor: Actor) =>
  actor.active && ["ADMIN", "OWNER"].includes(actor.role);
export const canOwn = (actor: Actor, userId: number, companyId: number) =>
  actor.active && actor.id === userId && actor.companyId === companyId;
export const sameCompany = (actor: Actor, companyId: number) =>
  actor.active && actor.companyId === companyId;
export const validId = (id: number) => Number.isSafeInteger(id) && id > 0;
