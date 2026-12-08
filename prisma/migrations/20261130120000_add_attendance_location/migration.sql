-- Attendance location: where the employee was when they checked in and out.
-- Additive only: new nullable columns (and one defaulted column). No existing row is changed.

-- AlterTable
ALTER TABLE "Attendance" ADD COLUMN     "checkInLat" DOUBLE PRECISION,
ADD COLUMN     "checkInLng" DOUBLE PRECISION,
ADD COLUMN     "checkInAccuracy" INTEGER,
ADD COLUMN     "checkInDistance" INTEGER,
ADD COLUMN     "checkInInOffice" BOOLEAN,
ADD COLUMN     "checkOutLat" DOUBLE PRECISION,
ADD COLUMN     "checkOutLng" DOUBLE PRECISION,
ADD COLUMN     "checkOutAccuracy" INTEGER,
ADD COLUMN     "checkOutDistance" INTEGER,
ADD COLUMN     "checkOutInOffice" BOOLEAN;

-- AlterTable
ALTER TABLE "AttendanceSettings" ADD COLUMN     "officeLat" DOUBLE PRECISION,
ADD COLUMN     "officeLng" DOUBLE PRECISION,
ADD COLUMN     "officeRadiusMeters" INTEGER NOT NULL DEFAULT 200;

-- Data integrity: coordinates must be real places, and latitude/longitude are always stored together.
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_checkIn_location_check" CHECK (
    ("checkInLat" IS NULL AND "checkInLng" IS NULL) OR ("checkInLat" BETWEEN -90 AND 90 AND "checkInLng" BETWEEN -180 AND 180)
);
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_checkOut_location_check" CHECK (
    ("checkOutLat" IS NULL AND "checkOutLng" IS NULL) OR ("checkOutLat" BETWEEN -90 AND 90 AND "checkOutLng" BETWEEN -180 AND 180)
);
ALTER TABLE "AttendanceSettings" ADD CONSTRAINT "AttendanceSettings_office_check" CHECK (
    (("officeLat" IS NULL AND "officeLng" IS NULL) OR ("officeLat" BETWEEN -90 AND 90 AND "officeLng" BETWEEN -180 AND 180))
    AND "officeRadiusMeters" BETWEEN 20 AND 5000
);
