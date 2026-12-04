import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

/**
 * A batch of client-side operation ids to reconcile. The mobile app assigns a
 * stable `client_op_id` (a UUID) to every mutation it queues offline; on
 * reconnect it asks the server which ones already landed so it can drain its
 * local queue and remap optimistic temp ids to the server-assigned ids.
 */
export class ReconcileDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @Length(1, 200, { each: true })
  clientOpIds!: string[];
}

/** Filters for the caller's own sync-operation history (a debugging surface). */
export class ListSyncOperationsDto {
  @IsOptional()
  @IsString()
  @Length(1, 60)
  resourceType?: string;

  @IsOptional()
  @IsIn(['pending', 'applied', 'rejected', 'conflict'])
  status?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}
