import { Module, OnModuleInit } from '@nestjs/common';
import { DocumentPolicyRegistry } from '../documents/document-policy.registry';
import { OutboxRegistry } from '../outbox/outbox.service';
import { AccountsFiscalController } from './accounts-fiscal.controller';
import { AccountsService } from './accounts.service';
import { BankingController } from './banking.controller';
import { BankingService } from './banking.service';
import { UUID_RE } from './finance.shared';
import { FiscalService } from './fiscal.service';
import { JournalsPostingController } from './journals-posting.controller';
import { JournalsService } from './journals.service';
import { FINANCE_POSTED_EVENT_TYPES, PostingService } from './posting.service';
import { ReportsService } from './reports.service';
import { SubledgerReportsController } from './subledger-reports.controller';
import { SubledgerService } from './subledger.service';
import { TaxBankController } from './tax-bank.controller';
import { TaxBankService } from './tax-bank.service';

@Module({
  controllers: [
    AccountsFiscalController,
    JournalsPostingController,
    TaxBankController,
    BankingController,
    SubledgerReportsController,
  ],
  providers: [
    AccountsService,
    FiscalService,
    JournalsService,
    PostingService,
    TaxBankService,
    BankingService,
    SubledgerService,
    ReportsService,
  ],
  exports: [
    JournalsService,
    PostingService,
    AccountsService,
    SubledgerService,
    TaxBankService,
    BankingService,
  ],
})
export class FinanceModule implements OnModuleInit {
  constructor(
    private readonly posting: PostingService,
    private readonly outbox: OutboxRegistry,
    private readonly documents: DocumentPolicyRegistry,
  ) {}

  onModuleInit(): void {
    // Register outbox consumers for cross-module accounting integration (idempotent).
    for (const eventType of FINANCE_POSTED_EVENT_TYPES) {
      const handlerName = `finance.post.${eventType}`;
      if (!this.outbox.forType(eventType).some((h) => h.name === handlerName)) {
        this.outbox.on(eventType, handlerName, (tx, event) => this.posting.handleOutboxEvent(tx, event));
      }
    }

    // Register document attachment policies for journal vouchers and bank reconciliations.
    if (!this.documents.get('journal_entry')) {
      this.documents.register(
        'journal_entry',
        { view: 'accounting.reports.view', upload: 'accounting.journals.create', delete: 'accounting.journals.create' },
        async (tx, companyId, ownerId) =>
          UUID_RE.test(ownerId) && !!(await tx.journalEntry.findFirst({ where: { id: ownerId, companyId }, select: { id: true } })),
      );
    }

    if (!this.documents.get('bank_reconciliation')) {
      this.documents.register(
        'bank_reconciliation',
        { view: 'accounting.bank.manage', upload: 'accounting.bank.manage', delete: 'accounting.bank.manage' },
        async (tx, companyId, ownerId) =>
          UUID_RE.test(ownerId) && !!(await tx.finReconciliation.findFirst({ where: { id: ownerId, companyId }, select: { id: true } })),
      );
    }
  }
}
