import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { EMPLOYEE_ID_PREFIX, nextEmployeeId } from "@/lib/shared/validation";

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
  createdAt: true,
  updatedAt: true,
  passwordTokens: { where: { type: "INVITE", usedAt: null }, select: { id: true }, take: 1 },
} satisfies Prisma.UserSelect;

type EmployeeRow = Prisma.UserGetPayload<{ select: typeof employeeSelect }>;

export function serializeEmployee(user: EmployeeRow) {
  const { passwordTokens, joiningDate, ...rest } = user;
  return {
    ...rest,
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
