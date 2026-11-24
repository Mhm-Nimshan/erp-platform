import { HttpException } from '@nestjs/common';

/** A violated business rule (HTTP 422 by default) with a stable machine code, e.g. PERIOD_CLOSED. */
export class BusinessRuleException extends HttpException {
  constructor(
    public readonly code: string,
    message: string,
    status = 422,
  ) {
    super({ code, message }, status);
  }
}
