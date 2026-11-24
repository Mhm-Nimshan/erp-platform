import { BadRequestException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Paginated } from './api-response';

/** Base query DTO for every list endpoint (docs/api-standards.md section 4). Extend it to add filters. */
export class PageQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000)
  page: number = 1;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  pageSize: number = 25;

  /** Comma separated fields, `-` prefix for descending: `-createdAt,name`. Only allow-listed fields are accepted. */
  @IsOptional() @IsString() @MaxLength(100)
  sort?: string;

  @IsOptional() @IsString() @MaxLength(100)
  q?: string;
}

export function buildOrderBy(
  sort: string | undefined,
  allowed: readonly string[],
  fallback: string,
): Record<string, 'asc' | 'desc'>[] {
  const fields = (sort ?? fallback).split(',').map((s) => s.trim()).filter(Boolean);
  return fields.map((f) => {
    const desc = f.startsWith('-');
    const name = desc ? f.slice(1) : f;
    if (!allowed.includes(name)) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: [{ field: 'sort', message: `cannot sort by "${name}"; allowed: ${allowed.join(', ')}` }],
      });
    }
    return { [name]: desc ? 'desc' : 'asc' };
  });
}

export const pageArgs = (q: PageQueryDto) => ({ skip: (q.page - 1) * q.pageSize, take: q.pageSize });

export function toPage<T>(items: readonly T[], total: number, q: PageQueryDto): Paginated<T> {
  return new Paginated(items, {
    page: q.page,
    pageSize: q.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
    sort: q.sort,
  });
}
