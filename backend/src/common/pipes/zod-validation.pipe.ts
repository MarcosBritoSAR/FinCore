import { ArgumentMetadata, BadRequestException, Injectable, PipeTransform, Type } from '@nestjs/common';
import { ZodType } from 'zod';

type ZodDtoType = Type<unknown> & {
  schema?: ZodType;
};

@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly requestSchema?: ZodType) {}

  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    const dtoType = metadata.metatype as ZodDtoType | undefined;
    const schema = this.requestSchema ?? dtoType?.schema;

    if (!schema) {
      return value;
    }

    const result = schema.safeParse(value);

    if (!result.success) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'A requisição contém dados inválidos.',
        details: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          code: issue.code,
          message: issue.message,
        })),
      });
    }

    return result.data;
  }
}
