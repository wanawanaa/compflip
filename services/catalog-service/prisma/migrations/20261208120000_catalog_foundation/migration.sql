-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "DeviceKind" AS ENUM ('GPU', 'CPU');

-- CreateEnum
CREATE TYPE "PublicationStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateTable
CREATE TABLE "Device" (
    "id" UUID NOT NULL,
    "kind" "DeviceKind" NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "manufacturer" TEXT NOT NULL,
    "status" "PublicationStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Source" (
    "id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "retrievedAt" TIMESTAMP(3) NOT NULL,
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'PENDING',

    CONSTRAINT "Source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceSource" (
    "deviceId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,

    CONSTRAINT "DeviceSource_pkey" PRIMARY KEY ("deviceId","sourceId")
);

-- CreateIndex
CREATE INDEX "Device_kind_status_name_idx" ON "Device"("kind", "status", "name");

-- CreateIndex
CREATE INDEX "Device_manufacturer_idx" ON "Device"("manufacturer");

-- CreateIndex
CREATE UNIQUE INDEX "Device_kind_slug_key" ON "Device"("kind", "slug");

-- CreateIndex
CREATE INDEX "Source_verificationStatus_idx" ON "Source"("verificationStatus");

-- CreateIndex
CREATE INDEX "DeviceSource_sourceId_idx" ON "DeviceSource"("sourceId");

-- AddForeignKey
ALTER TABLE "DeviceSource" ADD CONSTRAINT "DeviceSource_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceSource" ADD CONSTRAINT "DeviceSource_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE CASCADE ON UPDATE CASCADE;

