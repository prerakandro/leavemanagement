-- Removes the attendance location feature. Drops only the columns and constraints added by
-- 20261130120000_add_attendance_location; attendance records themselves are kept.

ALTER TABLE "Attendance" DROP CONSTRAINT IF EXISTS "Attendance_checkIn_location_check";
ALTER TABLE "Attendance" DROP CONSTRAINT IF EXISTS "Attendance_checkOut_location_check";
ALTER TABLE "AttendanceSettings" DROP CONSTRAINT IF EXISTS "AttendanceSettings_office_check";

-- AlterTable
ALTER TABLE "Attendance" DROP COLUMN "checkInAccuracy",
DROP COLUMN "checkInDistance",
DROP COLUMN "checkInInOffice",
DROP COLUMN "checkInLat",
DROP COLUMN "checkInLng",
DROP COLUMN "checkOutAccuracy",
DROP COLUMN "checkOutDistance",
DROP COLUMN "checkOutInOffice",
DROP COLUMN "checkOutLat",
DROP COLUMN "checkOutLng";

-- AlterTable
ALTER TABLE "AttendanceSettings" DROP COLUMN "officeLat",
DROP COLUMN "officeLng",
DROP COLUMN "officeRadiusMeters";
