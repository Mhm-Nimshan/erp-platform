export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  sort?: string;
}

/** Return from a controller to get a paginated envelope. */
export class Paginated<T> {
  constructor(
    public readonly items: readonly T[],
    public readonly meta: PageMeta,
  ) {}
}

/** Cursor pagination for large append-only lists (audit, ledgers). */
export class CursorPage<T> {
  constructor(
    public readonly items: readonly T[],
    public readonly nextCursor: string | null,
    public readonly limit: number,
  ) {}
}

/** Return from a controller to set a specific success message. */
export class Result<T> {
  constructor(
    public readonly data: T,
    public readonly message: string,
  ) {}
}

export interface SuccessEnvelope<T = unknown> {
  success: true;
  message: string;
  data: T;
  meta: PageMeta | null;
}
