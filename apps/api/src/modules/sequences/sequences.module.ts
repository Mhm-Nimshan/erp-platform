import { Global, Module } from '@nestjs/common';
import { SequencesController } from './sequences.controller';
import { SequencesService } from './sequences.service';

@Global()
@Module({ controllers: [SequencesController], providers: [SequencesService], exports: [SequencesService] })
export class SequencesModule {}
