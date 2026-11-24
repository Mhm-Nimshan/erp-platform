import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  CreateDepartmentDto, CreateDesignationDto, CreateJobGradeDto, CreateTeamDto, ListDepartmentsDto, ListOrgDto, ListTeamsDto,
  UpdateDepartmentDto, UpdateDesignationDto, UpdateJobGradeDto, UpdateTeamDto,
} from './dto/organization.dto';
import { OrganizationService } from './organization.service';

/** Reading the organization structure needs `employees.view`; changing it needs `organization.manage`. */
@ApiTags('organization')
@Controller()
export class OrganizationController {
  constructor(private readonly org: OrganizationService) {}

  // ---- job grades ----
  @Get('job-grades') @RequirePermissions('employees.view')
  jobGrades(@CurrentContext() ctx: RequestContext, @Query() q: ListOrgDto) { return this.org.listJobGrades(ctx, q); }

  @Post('job-grades') @RequirePermissions('organization.manage')
  async createJobGrade(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateJobGradeDto) {
    return new Result(await this.org.createJobGrade(ctx, m, dto), 'Job grade created');
  }

  @Patch('job-grades/:id') @RequirePermissions('organization.manage')
  async updateJobGrade(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateJobGradeDto) {
    return new Result(await this.org.updateJobGrade(ctx, m, id, dto), 'Job grade updated');
  }

  // ---- designations ----
  @Get('designations') @RequirePermissions('employees.view')
  designations(@CurrentContext() ctx: RequestContext, @Query() q: ListOrgDto) { return this.org.listDesignations(ctx, q); }

  @Post('designations') @RequirePermissions('organization.manage')
  async createDesignation(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateDesignationDto) {
    return new Result(await this.org.createDesignation(ctx, m, dto), 'Designation created');
  }

  @Patch('designations/:id') @RequirePermissions('organization.manage')
  async updateDesignation(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDesignationDto) {
    return new Result(await this.org.updateDesignation(ctx, m, id, dto), 'Designation updated');
  }

  // ---- departments ----
  @Get('departments') @RequirePermissions('employees.view')
  departments(@CurrentContext() ctx: RequestContext, @Query() q: ListDepartmentsDto) { return this.org.listDepartments(ctx, q); }

  @Get('departments/tree') @RequirePermissions('employees.view')
  departmentTree(@CurrentContext() ctx: RequestContext) { return this.org.departmentTree(ctx); }

  @Post('departments') @RequirePermissions('organization.manage')
  async createDepartment(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateDepartmentDto) {
    return new Result(await this.org.createDepartment(ctx, m, dto), 'Department created');
  }

  @Patch('departments/:id') @RequirePermissions('organization.manage')
  async updateDepartment(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDepartmentDto) {
    return new Result(await this.org.updateDepartment(ctx, m, id, dto), 'Department updated');
  }

  // ---- teams ----
  @Get('teams') @RequirePermissions('employees.view')
  teams(@CurrentContext() ctx: RequestContext, @Query() q: ListTeamsDto) { return this.org.listTeams(ctx, q); }

  @Post('teams') @RequirePermissions('organization.manage')
  async createTeam(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateTeamDto) {
    return new Result(await this.org.createTeam(ctx, m, dto), 'Team created');
  }

  @Patch('teams/:id') @RequirePermissions('organization.manage')
  async updateTeam(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTeamDto) {
    return new Result(await this.org.updateTeam(ctx, m, id, dto), 'Team updated');
  }
}
