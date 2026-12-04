import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';

export class CreateActivityDto {
  @IsString()
  @Length(1, 200)
  name!: string;

  @IsOptional()
  @IsString()
  @Length(1, 40)
  wbsCode?: string;

  @IsOptional()
  @IsUUID()
  parentId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  durationDays?: number;

  @IsOptional()
  @IsBoolean()
  isMilestone?: boolean;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class UpdateActivityDto {
  @IsOptional()
  @IsString()
  @Length(1, 200)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 40)
  wbsCode?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  durationDays?: number;

  @IsOptional()
  @IsBoolean()
  isMilestone?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  percentComplete?: number;

  @IsOptional()
  @IsIn(['not_started', 'in_progress', 'completed'])
  status?: 'not_started' | 'in_progress' | 'completed';

  @IsOptional()
  @IsString()
  @Length(10, 10)
  actualStart?: string; // YYYY-MM-DD

  @IsOptional()
  @IsString()
  @Length(10, 10)
  actualFinish?: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class CreateDependencyDto {
  @IsUUID()
  predecessorId!: string;

  @IsUUID()
  successorId!: string;

  @IsOptional()
  @IsIn(['FS', 'SS', 'FF', 'SF'])
  type?: 'FS' | 'SS' | 'FF' | 'SF';

  @IsOptional()
  @IsInt()
  @Min(-3650)
  @Max(3650)
  lagDays?: number;
}

export class CreateResourceDto {
  @IsIn(['labor', 'equipment', 'material', 'subcontractor'])
  resourceType!: 'labor' | 'equipment' | 'material' | 'subcontractor';

  @IsString()
  @Length(1, 200)
  name!: string;

  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsUUID()
  vendorId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  units?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  rate?: number;
}

export class UpdateResourceDto {
  @IsOptional()
  @IsIn(['labor', 'equipment', 'material', 'subcontractor'])
  resourceType?: 'labor' | 'equipment' | 'material' | 'subcontractor';

  @IsOptional()
  @IsString()
  @Length(1, 200)
  name?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  units?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  rate?: number;
}

export class BaselineDto {
  // The schedule data date: day 0 of the CPM calendar mapping. ISO YYYY-MM-DD.
  @IsString()
  @Length(10, 10)
  startDate!: string;
}
