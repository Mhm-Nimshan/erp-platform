import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, Matches, Max, Min } from 'class-validator';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { SequencesService } from './sequences.service';

class ConfigureSequenceDto {
  /** Upper-case letters, digits, "-", "_" or "/", up to 10 characters (may be empty). */
  @Matches(/^[A-Z0-9/_-]{0,10}$/, { message: 'prefix must be up to 10 upper-case letters, digits, "-", "_" or "/"' })
  prefix!: string;

  @IsInt() @Min(1) @Max(12)
  padding!: number;

  @IsIn(['never', 'yearly'])
  resetPeriod!: 'never' | 'yearly';
}

@ApiTags('sequences')
@Controller('sequences')
export class SequencesController {
  constructor(private readonly sequences: SequencesService) {}

  @Get() @RequirePermissions('settings.manage')
  list(@CurrentContext() ctx: RequestContext) {
    return this.sequences.list(ctx);
  }

  /** Changes how FUTURE numbers are formatted; already-issued numbers are never rewritten. */
  @Put(':key') @RequirePermissions('settings.manage')
  async configure(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('key') key: string, @Body() dto: ConfigureSequenceDto) {
    return new Result(await this.sequences.configure(ctx, meta, key, dto), 'Sequence updated');
  }
}
