-- AlterTable
ALTER TABLE "workflow_actions" ADD COLUMN     "seq" SERIAL NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "workflow_actions_seq_key" ON "workflow_actions"("seq");

