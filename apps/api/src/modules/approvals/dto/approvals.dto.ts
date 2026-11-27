import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsUuid } from '../../../common/validation/is-uuid';

export class WorkflowStepDto {
  @IsIn(['role', 'user'])
  approverType!: 'role' | 'user';

  @IsString()
  @Length(1, 120)
  approverRef!: string; // role key or user uuid

  @IsOptional()
  @IsNumber()
  @Min(0)
  minAmount?: number;
}

export class CreateWorkflowDto {
  @IsString()
  @Length(2, 80)
  key!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => WorkflowStepDto)
  steps!: WorkflowStepDto[];
}

export class CreateApprovalRequestDto {
  @IsString()
  @Length(2, 80)
  workflowKey!: string;

  @IsString()
  @Length(2, 64)
  resourceType!: string;

  @IsUuid()
  resourceId!: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  amount?: number;
}

export class ActDto {
  @IsIn(['approve', 'reject', 'revise'])
  action!: 'approve' | 'reject' | 'revise';

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  comment?: string;
}
