import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { EMPLOYEE_ID_PREFIX, nextEmployeeId } from "@/lib/shared/validation";
import { MANAGER_CANDIDATE_ROLES } from "@/lib/shared/approval";

/** Fields returned for an employee in list and detail views. Never includes passwordHash. */
export const employeeSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  employeeId: true,
  phone: true,
  designation: true,
  joiningDate: true,
  departmentId: true,
  department: { select: { id: true, name: true } },
  managerId: true,
  manager: { select: { id: true, name: true, isActive: true } },
  _count: { select: { reports: true } },
  createdAt: true,
  updatedAt: true,
  passwordTokens: { where: { type: "INVITE", usedAt: null }, select: { id: true }, take: 1 },
} satisfies Prisma.UserSelect;

type EmployeeRow = Prisma.UserGetPayload<{ select: typeof employeeSelect }>;

export function serializeEmployee(user: EmployeeRow) {
  const { passwordTokens, joiningDate, _count, ...rest } = user;
  return {
    ...rest,
    reportCount: _count.reports,
    joiningDate: joiningDate ? joiningDate.toISOString().slice(0, 10) : null,
    invitationPending: passwordTokens.length > 0,
  };
}

/** "YYYY-MM-DD" → Date at UTC midnight (stored in a DATE column); null clears; undefined leaves unchanged. */
export function toDateColumn(value: string | null | undefined) {
  if (value === undefined) return undefined;
  return value === null ? null : new Date(`${value}T00:00:00.000Z`);
}

/** Returns a user-facing conflict message if the email or employee ID is already used by another record. */
export async function findDuplicate({ email, employeeId, excludeId }: { email?: string; employeeId?: string | null; excludeId?: string }) {
  const notSelf = excludeId ? { NOT: { id: excludeId } } : {};
  if (email) {
    const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" }, ...notSelf }, select: { id: true } });
    if (existing) return { field: "email", error: "An employee with this email already exists" };
  }
  if (employeeId) {
    const existing = await prisma.user.findFirst({ where: { employeeId: { equals: employeeId, mode: "insensitive" }, ...notSelf }, select: { id: true } });
    if (existing) return { field: "employeeId", error: "This employee ID is already assigned to another employee" };
  }
  return null;
}

export async function departmentExists(departmentId: string | null | undefined) {
  if (!departmentId) return true;
  return Boolean(await prisma.department.findUnique({ where: { id: departmentId }, select: { id: true } }));
}

/**
 * Validates a reporting-manager assignment. The manager must be an active Manager, HR or Admin,
 * cannot be the employee themselves, and the assignment must not create a reporting loop.
 */
export async function managerProblem(managerId: string | null | undefined, employeeId?: string) {
  if (!managerId) return null;
  if (managerId === employeeId) return "An employee cannot report to themselves";
  const manager = await prisma.user.findUnique({ where: { id: managerId }, select: { isActive: true, role: true } });
  if (!manager) return "Selected manager no longer exists";
  if (!manager.isActive) return "Selected manager is inactive";
  if (!MANAGER_CANDIDATE_ROLES.includes(manager.role)) return "Only users with the Manager, HR or Admin role can be reporting managers";
  if (employeeId) {
    // Walk up the chain from the proposed manager; reaching the employee means a loop.
    let cursor: string | null = managerId;
    for (let depth = 0; cursor && depth < 50; depth++) {
      if (cursor === employeeId) return "This would create a reporting loop (the selected manager reports to this employee)";
      const next: { managerId: string | null } | null = await prisma.user.findUnique({ where: { id: cursor }, select: { managerId: true } });
      cursor = next?.managerId ?? null;
    }
  }
  return null;
}

export async function generateEmployeeId() {
  const rows = await prisma.user.findMany({ where: { employeeId: { startsWith: EMPLOYEE_ID_PREFIX } }, select: { employeeId: true } });
  return nextEmployeeId(rows.map((row) => row.employeeId));
}

/** Maps a Prisma unique-constraint error to a field-specific conflict message. */
export function uniqueConflict(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return null;
  const target = JSON.stringify(error.meta?.target ?? "");
  if (target.includes("employeeId")) return { field: "employeeId", error: "This employee ID is already assigned to another employee" };
  if (target.includes("email")) return { field: "email", error: "An employee with this email already exists" };
  if (target.includes("name")) return { field: "name", error: "A department with this name already exists" };
  return { field: "form", error: "This record conflicts with an existing one" };
}
