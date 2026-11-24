import { Global, Module } from '@nestjs/common';
import { DocumentPolicyRegistry } from './document-policy.registry';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { objectStorageProvider } from './object-storage';

@Global()
@Module({
  controllers: [DocumentsController],
  providers: [DocumentsService, DocumentPolicyRegistry, objectStorageProvider],
  exports: [DocumentsService, DocumentPolicyRegistry],
})
export class DocumentsModule {}
