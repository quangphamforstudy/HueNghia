-- CreateTable
CREATE TABLE "role_code_series" (
    "prefix" TEXT NOT NULL,
    "last_seq" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "role_code_series_pkey" PRIMARY KEY ("prefix")
);
