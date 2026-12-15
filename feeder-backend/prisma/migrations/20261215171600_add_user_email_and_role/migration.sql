ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "email" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "role" TEXT NOT NULL DEFAULT 'user';
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");
UPDATE "User" SET "role" = 'admin' WHERE LOWER("email") = 'kiraiot6@gmail.com';
