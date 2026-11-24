import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';
import type { Response } from 'express';
import { Authenticated, CurrentContext } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { PageQueryDto } from '../../common/http/pagination';
import { DocumentsService } from './documents.service';

class UploadDto {
  @IsString() @MinLength(1) @MaxLength(50)
  ownerType!: string;

  @IsString() @MinLength(1) @MaxLength(100)
  ownerId!: string;
}

class ListDocumentsDto extends PageQueryDto {
  @IsString() @MinLength(1) @MaxLength(50)
  ownerType!: string;

  @IsString() @MinLength(1) @MaxLength(100)
  ownerId!: string;
}

/**
 * Authorization depends on the document's owner type (see DocumentPolicyRegistry), so these routes only require a
 * session; the service enforces the owner-specific permission on every call.
 */
@ApiTags('documents')
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  // 1 file per request. Memory storage is fine at the configured size cap (default 10 MB); the cap is enforced by
  // multer while streaming, so oversize uploads are rejected with 413 without buffering them fully.
  @Post() @Authenticated()
  @UseInterceptors(FileInterceptor('file', { limits: { files: 1, fields: 5, fileSize: 25 * 1024 * 1024 } }))
  async upload(
    @CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata,
    @Body() dto: UploadDto, @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return new Result(await this.documents.upload(ctx, meta, dto.ownerType, dto.ownerId, file), 'Document uploaded');
  }

  @Get() @Authenticated()
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListDocumentsDto) {
    return this.documents.list(ctx, q);
  }

  @Get(':id') @Authenticated()
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.get(ctx, id);
  }

  /** Always served as a download, never rendered inline, with sniffing disabled and no caching. */
  @Get(':id/download') @Authenticated()
  async download(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { doc, data } = await this.documents.download(ctx, meta, id);
    res.set({
      'Content-Type': doc.mime,
      'Content-Length': String(data.length),
      'Content-Disposition': `attachment; filename="${doc.filename.replace(/[^A-Za-z0-9._ -]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(doc.filename)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "sandbox; default-src 'none'",
    });
    res.send(data);
  }

  @Delete(':id') @HttpCode(200) @Authenticated()
  async remove(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    await this.documents.remove(ctx, meta, id);
    return new Result(null, 'Document deleted');
  }
}
